"""Tests for Ollama backend routing and offline resilience in gateway/router.py."""

from __future__ import annotations

import json
import socket
import sys
import threading
import unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

import gateway.router as gr  # noqa: E402
from gateway.health import HealthRegistry  # noqa: E402


def _free_closed_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def _start_mock_openai(models: list[str], fail_status: int | None = None):
    received: list[dict] = []

    class MockHandler(BaseHTTPRequestHandler):
        def log_message(self, fmt, *args):
            pass

        def do_GET(self):
            if self.path.endswith("/models"):
                body = json.dumps({"object": "list", "data": [{"id": m} for m in models]}).encode("utf-8")
                self.send_response(200)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)
                return
            self.send_response(404)
            self.end_headers()

        def do_POST(self):
            length = int(self.headers.get("Content-Length", 0))
            payload = json.loads(self.rfile.read(length).decode("utf-8"))
            received.append(payload)
            if fail_status is not None:
                err = json.dumps({"error": "upstream unavailable"}).encode("utf-8")
                self.send_response(fail_status)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(err)))
                self.end_headers()
                self.wfile.write(err)
                return
            resp = {
                "id": "chatcmpl-test",
                "object": "chat.completion",
                "model": payload.get("model"),
                "choices": [
                    {
                        "index": 0,
                        "message": {"role": "assistant", "content": f"ok:{payload.get('model')}"},
                        "finish_reason": "stop",
                    }
                ],
                "usage": {"prompt_tokens": 5, "completion_tokens": 2},
            }
            raw = json.dumps(resp).encode("utf-8")
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(raw)))
            self.end_headers()
            self.wfile.write(raw)

    srv = ThreadingHTTPServer(("127.0.0.1", 0), MockHandler)
    t = threading.Thread(target=srv.serve_forever, daemon=True)
    t.start()
    return srv, srv.server_address[1], received


class TestGatewayRouterOllama(unittest.TestCase):
    def test_order_and_fallback_include_ollama(self) -> None:
        self.assertIn("ollama", gr.ORDER)
        self.assertIn("ollama", gr.FALLBACK_MODEL)

    def test_router_routes_explicit_ollama_model_and_fails_over_to_ollama(self) -> None:
        gemini_srv, gemini_port, gemini_seen = _start_mock_openai(["mega-flash"], fail_status=503)
        ollama_srv, ollama_port, ollama_seen = _start_mock_openai(["qwen3.5:0.8b", "phi4-mini:latest"])
        try:
            backends = {
                "gemini": gr.Backend("gemini", f"http://127.0.0.1:{gemini_port}/v1", "openai", timeout=5),
                "ollama": gr.Backend("ollama", f"http://127.0.0.1:{ollama_port}/v1", "openai", timeout=5),
            }
            reg = HealthRegistry()
            for name, b in backends.items():
                reg.register(name, b.base_url, probe_headers=b.probe_headers)
            catalogs = gr.Catalogs(backends)
            catalogs.refresh()
            router = gr.Router(backends, reg, catalogs)

            # 1) Explicit local Ollama model routes directly to ollama backend
            resp1, b1, m1, _ = router.route({"model": "phi4-mini:latest", "messages": [{"role": "user", "content": "hi"}]})
            body1 = json.loads(resp1.read().decode("utf-8"))
            self.assertEqual(b1, "ollama")
            self.assertEqual(m1, "phi4-mini:latest")
            self.assertEqual(body1["choices"][0]["message"]["content"], "ok:phi4-mini:latest")

            # 2) Failed primary gemini model fails over to fallback Ollama model
            resp2, b2, m2, _ = router.route({"model": "mega-flash", "messages": [{"role": "user", "content": "hi"}]})
            body2 = json.loads(resp2.read().decode("utf-8"))
            self.assertEqual(len(gemini_seen), 1)
            self.assertEqual(b2, "ollama")
            self.assertEqual(m2, gr.FALLBACK_MODEL["ollama"])
            self.assertEqual(body2["choices"][0]["message"]["content"], f"ok:{gr.FALLBACK_MODEL['ollama']}")
            self.assertEqual(len(ollama_seen), 2)
        finally:
            gemini_srv.shutdown()
            ollama_srv.shutdown()
            gemini_srv.server_close()
            ollama_srv.server_close()

    def test_router_handles_offline_ollama_and_failover(self) -> None:
        gemini_srv, gemini_port, _ = _start_mock_openai(["mega-flash"])
        dead_port = _free_closed_port()
        try:
            backends = {
                "gemini": gr.Backend("gemini", f"http://127.0.0.1:{gemini_port}/v1", "openai", timeout=5),
                "ollama": gr.Backend("ollama", f"http://127.0.0.1:{dead_port}/v1", "openai", timeout=2),
            }
            reg = HealthRegistry()
            for name, b in backends.items():
                reg.register(name, b.base_url, probe_headers=b.probe_headers)
            catalogs = gr.Catalogs(backends)
            catalogs.refresh()
            self.assertEqual(catalogs.sets["ollama"], set())
            self.assertIn("mega-flash", catalogs.sets["gemini"])

            router = gr.Router(backends, reg, catalogs)
            resp, bname, mid, _ = router.route({"model": "mega-flash", "messages": [{"role": "user", "content": "hi"}]})
            body = json.loads(resp.read().decode("utf-8"))
            self.assertEqual(bname, "gemini")
            self.assertEqual(mid, "mega-flash")
            self.assertEqual(body["choices"][0]["message"]["content"], "ok:mega-flash")
        finally:
            gemini_srv.shutdown()
            gemini_srv.server_close()


class TestFailoverPolicySingleSource(unittest.TestCase):
    def test_rank_backends_and_tiered_route_respect_ram_and_cooldown(self) -> None:
        from gateway.failover_policy import rank_backends_adaptively, select_tiered_route

        ranked = rank_backends_adaptively(
            ["gemini", "kilo", "ollama"],
            {
                "gemini": {"state": "CLOSED", "ema_latency_ms": 800, "cooldown_remaining_s": 45, "consecutive_failures": 0},
                "kilo": {"state": "CLOSED", "ema_latency_ms": 120, "cooldown_remaining_s": 0, "consecutive_failures": 0},
                "ollama": {"state": "CLOSED", "ema_latency_ms": 180, "cooldown_remaining_s": 0, "consecutive_failures": 0},
            },
            free_ram_gb=1.2,
        )
        self.assertEqual(ranked[0]["backend"], "kilo")
        self.assertTrue(ranked[0]["eligible"])
        ollama = next(r for r in ranked if r["backend"] == "ollama")
        self.assertFalse(ollama["eligible"])
        self.assertIn("2.0 GB", ollama["reason"])

        tiered = select_tiered_route(
            complexity="mechanical",
            free_ram_gb=1.2,
            catalogs={"kilo": ["nvidia/nemotron-3.5-lightning:free"], "ollama": ["qwen3.5:0.8b"]},
            enabled=["kilo", "ollama"],
        )
        self.assertTrue(tiered["ollamaGatedByRam"])
        self.assertEqual(tiered["selectedBackend"], "kilo")


class TestPrefixCacheLockAndMx130Policy(unittest.TestCase):
    def test_canonicalize_prefix_sorts_tools_for_byte_identical_kv_cache_key(self) -> None:
        p1 = {
            "model": "qwen3.5:0.8b",
            "messages": [{"role": "system", "content": "Sprout-OS local router"}, {"role": "user", "content": "hi"}],
            "tools": [
                {"type": "function", "function": {"name": "sprout_search_tools", "parameters": {"type": "object"}}},
                {"type": "function", "function": {"name": "ctx_search", "parameters": {"type": "object"}}},
            ],
        }
        p2 = {
            "model": "qwen3.5:0.8b",
            "messages": [{"role": "system", "content": "Sprout-OS local router"}, {"role": "user", "content": "next turn"}],
            "tools": list(reversed(p1["tools"])),
        }
        c1, k1 = gr.canonicalize_prefix_for_kv_cache(p1)
        c2, k2 = gr.canonicalize_prefix_for_kv_cache(p2)
        self.assertEqual(k1, k2)
        self.assertEqual(c1["tools"][0]["function"]["name"], "ctx_search")
        self.assertEqual(c2["tools"][0]["function"]["name"], "ctx_search")

    def test_mx130_kv_hardware_policy_disables_separate_draft_model(self) -> None:
        pol = gr.mx130_kv_hardware_policy()
        self.assertFalse(pol["separate_draft_model_allowed"])
        self.assertTrue(pol["prefix_cache_lock_enabled"])
        self.assertIn(pol["kv_cache_quantization"], ("q8_0", "q4_0", "f16"))
        self.assertLessEqual(pol["max_local_context"], 16384)


class TestContextualBanditTracker(unittest.TestCase):
    def test_bandit_composite_reward_promotes_fast_low_ram_backend(self):
        tracker = gr.ContextualBanditTracker()
        r_fast = tracker.compute_reward(True, latency_ms=150, peak_ram_mb=40, tokens_used=300)
        r_heavy = tracker.compute_reward(False, latency_ms=2900, peak_ram_mb=240, tokens_used=3800)
        self.assertGreater(r_fast, 0.8)
        self.assertLess(r_heavy, 0.0)

        tracker.record("code_gen", "gemini", True, latency_ms=160, peak_ram_mb=45, tokens_used=350)
        tracker.record("code_gen", "gemini", True, latency_ms=180, peak_ram_mb=45, tokens_used=320)
        tracker.record("code_gen", "ollama", False, latency_ms=2800, peak_ram_mb=230, tokens_used=3200)

        ranked = tracker.rank("code_gen")
        self.assertEqual(len(ranked), 2)
        self.assertEqual(ranked[0]["backend"], "gemini")
        self.assertGreater(ranked[0]["posterior_mean"], ranked[1]["posterior_mean"])


if __name__ == "__main__":
    unittest.main()


