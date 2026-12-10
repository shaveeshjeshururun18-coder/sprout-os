"""Regression tests for Sprout-OS source-code audit fixes in gateway/health.py and gateway/router.py."""

from __future__ import annotations

import http.client
import json
import socket
import sys
import threading
import time
import unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

import gateway.router as gr  # noqa: E402
from gateway.health import CLOSED, HALF_OPEN, OPEN, BackendHealth, HealthRegistry  # noqa: E402


def _start_fast_mock_backend(delay_s: float = 0.0):
    class MockHandler(BaseHTTPRequestHandler):
        def log_message(self, fmt, *args):
            pass

        def do_GET(self):
            if self.path.endswith("/models"):
                raw = json.dumps({"object": "list", "data": [{"id": "mega-flash"}]}).encode("utf-8")
                self.send_response(200)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(raw)))
                self.end_headers()
                self.wfile.write(raw)
                return
            self.send_response(404)
            self.end_headers()

        def do_POST(self):
            length = int(self.headers.get("Content-Length", 0))
            _ = self.rfile.read(length)
            if delay_s > 0:
                time.sleep(delay_s)
            resp = {
                "id": "chatcmpl-audit",
                "object": "chat.completion",
                "model": "mega-flash",
                "choices": [{"index": 0, "message": {"role": "assistant", "content": "ok"}, "finish_reason": "stop"}],
            }
            raw = json.dumps(resp).encode("utf-8")
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(raw)))
            self.end_headers()
            self.wfile.write(raw)

    srv = ThreadingHTTPServer(("127.0.0.1", 0), MockHandler)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv, srv.server_address[1]


class TestHalfOpenCircuitBreaker(unittest.TestCase):
    def _open_and_expire(self, bh: BackendHealth) -> None:
        for _ in range(bh.failures_to_open):
            bh.record_failure()
        self.assertEqual(bh.state, OPEN)
        # Force retry window to be elapsed
        bh.next_retry_at = time.monotonic() - 0.01

    def test_concurrent_half_open_admits_strictly_one_trial_request(self) -> None:
        bh = BackendHealth("test", "http://127.0.0.1:9999", failures_to_open=2, breaker_base=0.05)
        self._open_and_expire(bh)

        n_threads = 16
        barrier = threading.Barrier(n_threads)
        results: list[bool] = []
        lock = threading.Lock()

        def worker():
            barrier.wait()
            allowed = bh.allow_request()
            with lock:
                results.append(allowed)

        threads = [threading.Thread(target=worker) for _ in range(n_threads)]
        for t in threads:
            t.start()
        for t in threads:
            t.join(timeout=5)

        self.assertEqual(len(results), n_threads)
        self.assertEqual(sum(1 for r in results if r), 1, f"expected exactly 1 HALF_OPEN trial admitted, got {results}")
        self.assertEqual(bh.state, HALF_OPEN)
        self.assertTrue(bh.snapshot()["half_open_probe_in_flight"])

        # Subsequent caller while probe is still in-flight is rejected
        self.assertFalse(bh.allow_request())

    def test_half_open_success_failure_cancellation_and_timeout_paths(self) -> None:
        bh = BackendHealth(
            "test",
            "http://127.0.0.1:9999",
            failures_to_open=1,
            breaker_base=1.0,
            half_open_probe_timeout=0.08,
        )

        # 1) Success path: HALF_OPEN -> CLOSED and releases trial lock
        self._open_and_expire(bh)
        self.assertTrue(bh.allow_request())
        self.assertFalse(bh.allow_request())
        bh.record_success(42.0)
        self.assertEqual(bh.state, CLOSED)
        self.assertFalse(bh.snapshot()["half_open_probe_in_flight"])
        self.assertTrue(bh.allow_request())
        self.assertTrue(bh.allow_request())

        # 2) Failure path: HALF_OPEN -> OPEN with backoff and releases trial lock
        self._open_and_expire(bh)
        self.assertTrue(bh.allow_request())
        self.assertFalse(bh.allow_request())
        bh.record_failure()
        self.assertEqual(bh.state, OPEN)
        self.assertFalse(bh.snapshot()["half_open_probe_in_flight"])
        self.assertFalse(bh.allow_request())

        # 3) Cancellation path: release_probe() frees slot in HALF_OPEN so next single caller is admitted
        bh.next_retry_at = time.monotonic() - 0.01
        self.assertTrue(bh.allow_request())
        self.assertFalse(bh.allow_request())
        bh.release_probe()
        self.assertEqual(bh.state, HALF_OPEN)
        self.assertFalse(bh.snapshot()["half_open_probe_in_flight"])
        self.assertTrue(bh.allow_request())
        self.assertFalse(bh.allow_request())

        # 4) Timeout lease expiry: abandoned trial releases after half_open_probe_timeout
        time.sleep(0.10)
        self.assertTrue(bh.allow_request())
        self.assertFalse(bh.allow_request())


class TestGatewayBodyLimitsAndConcurrency(unittest.TestCase):
    def setUp(self) -> None:
        self.mock_srv, self.mock_port = _start_fast_mock_backend()
        backends = {
            "gemini": gr.Backend("gemini", f"http://127.0.0.1:{self.mock_port}/v1", "openai", timeout=5),
        }
        reg = HealthRegistry()
        reg.register("gemini", backends["gemini"].base_url)
        catalogs = gr.Catalogs(backends)
        catalogs.refresh()
        self._prev_router = gr.ROUTER
        gr.ROUTER = gr.Router(backends, reg, catalogs)

        self.router_srv = gr.BoundedRouterServer(
            ("127.0.0.1", 0),
            gr.Handler,
            max_body_bytes=1024,
            request_timeout_s=0.30,
            max_concurrent_requests=2,
        )
        self.port = self.router_srv.server_address[1]
        threading.Thread(target=self.router_srv.serve_forever, daemon=True).start()

    def tearDown(self) -> None:
        self.router_srv.shutdown()
        self.router_srv.server_close()
        self.mock_srv.shutdown()
        self.mock_srv.server_close()
        gr.ROUTER = self._prev_router

    def _raw_http_exchange(self, raw_request: bytes, timeout_s: float = 2.0) -> tuple[int, str]:
        with socket.create_connection(("127.0.0.1", self.port), timeout=timeout_s) as sock:
            sock.settimeout(timeout_s)
            sock.sendall(raw_request)
            chunks = []
            while True:
                try:
                    data = sock.recv(4096)
                except socket.timeout:
                    break
                if not data:
                    break
                chunks.append(data)
            resp = b"".join(chunks).decode("utf-8", errors="replace")
            first_line = resp.splitlines()[0] if resp else ""
            code = int(first_line.split()[1]) if len(first_line.split()) >= 2 else 0
            return code, resp

    def test_oversized_declared_content_length_rejected_before_reading_body(self) -> None:
        # Claim 50 MB without sending body bytes; router must reject immediately with 413
        req = (
            b"POST /v1/chat/completions HTTP/1.1\r\n"
            b"Host: 127.0.0.1\r\n"
            b"Content-Type: application/json\r\n"
            b"Content-Length: 52428800\r\n"
            b"\r\n"
        )
        code, body = self._raw_http_exchange(req)
        self.assertEqual(code, 413, body)
        self.assertIn("exceeds maximum allowed size", body)

    def test_malformed_negative_and_missing_content_length_rejected(self) -> None:
        malformed = (
            b"POST /v1/chat/completions HTTP/1.1\r\n"
            b"Host: 127.0.0.1\r\n"
            b"Content-Length: not-a-number\r\n"
            b"\r\n{}"
        )
        code_bad, _ = self._raw_http_exchange(malformed)
        self.assertEqual(code_bad, 400)

        negative = (
            b"POST /v1/chat/completions HTTP/1.1\r\n"
            b"Host: 127.0.0.1\r\n"
            b"Content-Length: -10\r\n"
            b"\r\n"
        )
        code_neg, _ = self._raw_http_exchange(negative)
        self.assertEqual(code_neg, 400)

        missing = (
            b"POST /v1/chat/completions HTTP/1.1\r\n"
            b"Host: 127.0.0.1\r\n"
            b"Content-Type: application/json\r\n"
            b"\r\n"
        )
        code_missing, _ = self._raw_http_exchange(missing)
        self.assertEqual(code_missing, 411)

    def test_chunked_body_enforces_streaming_size_limit_and_allows_small_valid_body(self) -> None:
        # 1) Small valid chunked request succeeds
        payload = json.dumps({"model": "mega-flash", "messages": [{"role": "user", "content": "hi"}]}).encode("utf-8")
        small_chunked = (
            b"POST /v1/chat/completions HTTP/1.1\r\n"
            b"Host: 127.0.0.1\r\n"
            b"Content-Type: application/json\r\n"
            b"Transfer-Encoding: chunked\r\n"
            b"Connection: close\r\n\r\n"
            + f"{len(payload):x}\r\n".encode("ascii")
            + payload
            + b"\r\n0\r\n\r\n"
        )
        code_ok, body_ok = self._raw_http_exchange(small_chunked)
        self.assertEqual(code_ok, 200, body_ok)

        # 2) Oversized chunked request (> 1024 bytes) is rejected immediately with 413
        big_chunk = b"a" * 600
        oversized_chunked = (
            b"POST /v1/chat/completions HTTP/1.1\r\n"
            b"Host: 127.0.0.1\r\n"
            b"Content-Type: application/json\r\n"
            b"Transfer-Encoding: chunked\r\n"
            b"\r\n"
            + f"{len(big_chunk):x}\r\n".encode("ascii")
            + big_chunk
            + b"\r\n"
            + f"{len(big_chunk):x}\r\n".encode("ascii")
        )
        code_413, body_413 = self._raw_http_exchange(oversized_chunked)
        self.assertEqual(code_413, 413, body_413)

    def test_slow_upload_times_out_with_408(self) -> None:
        # Declare 200 bytes, send only 10 bytes and stall beyond request_timeout_s (0.30s)
        slow_req = (
            b"POST /v1/chat/completions HTTP/1.1\r\n"
            b"Host: 127.0.0.1\r\n"
            b"Content-Type: application/json\r\n"
            b"Content-Length: 200\r\n"
            b"\r\n"
            b'{"model":"'
        )
        code, body = self._raw_http_exchange(slow_req, timeout_s=2.0)
        self.assertEqual(code, 408, body)

    def test_bounded_concurrency_rejects_excess_with_503(self) -> None:
        slow_mock, slow_port = _start_fast_mock_backend(delay_s=0.35)
        try:
            backends = {"gemini": gr.Backend("gemini", f"http://127.0.0.1:{slow_port}/v1", "openai", timeout=5)}
            reg = HealthRegistry()
            reg.register("gemini", backends["gemini"].base_url)
            catalogs = gr.Catalogs(backends)
            catalogs.refresh()
            gr.ROUTER = gr.Router(backends, reg, catalogs)

            tight_srv = gr.BoundedRouterServer(
                ("127.0.0.1", 0),
                gr.Handler,
                max_body_bytes=1024,
                request_timeout_s=2.0,
                max_concurrent_requests=1,
            )
            tight_port = tight_srv.server_address[1]
            threading.Thread(target=tight_srv.serve_forever, daemon=True).start()
            try:
                body = json.dumps({"model": "mega-flash", "messages": [{"role": "user", "content": "hi"}]})
                codes: list[int] = []
                lock = threading.Lock()
                barrier = threading.Barrier(2)

                def fire():
                    conn = http.client.HTTPConnection("127.0.0.1", tight_port, timeout=3)
                    barrier.wait()
                    conn.request("POST", "/v1/chat/completions", body=body, headers={"Content-Type": "application/json"})
                    resp = conn.getresponse()
                    resp.read()
                    with lock:
                        codes.append(resp.status)
                    conn.close()

                t1 = threading.Thread(target=fire)
                t2 = threading.Thread(target=fire)
                t1.start()
                t2.start()
                t1.join(timeout=5)
                t2.join(timeout=5)
                self.assertIn(200, codes)
                self.assertIn(503, codes)
            finally:
                tight_srv.shutdown()
                tight_srv.server_close()
        finally:
            slow_mock.shutdown()
            slow_mock.server_close()


if __name__ == "__main__":
    unittest.main()
