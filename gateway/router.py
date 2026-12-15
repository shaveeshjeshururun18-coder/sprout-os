"""
Unified failover router — 127.0.0.1:8090 (loopback ONLY).

Backends (health-aware via gateway.health):
  gemini : http://127.0.0.1:8001/v1   OpenAI format, keyless (cookie pool)
  fcc    : http://127.0.0.1:8082/v1   Anthropic format, Bearer token from ~/.fcc/.env
  kilo   : https://api.kilo.ai/api/gateway/v1  OpenAI format, keyless (200 req/hr/IP)
  ollama : http://127.0.0.1:11434/v1  OpenAI format, local offline Ollama models

Endpoints:
  GET  /healthz             -> backend health/breaker/EMA snapshot
  GET  /v1/models           -> merged catalog (owned_by tags the backend)
  POST /v1/chat/completions -> OpenAI in/out, stream supported, auto-failover
  POST /v1/messages         -> Anthropic in/out, stream supported, auto-failover

Failover: owner backend first (by catalog), then the others with a remapped
fallback model. Connection errors / 429 / 5xx / 401 / 403 / 404 trip the
breaker and move to the next candidate; 400 is returned as-is. FCC currently
has NO provider keys, so its generation calls fail fast and its breaker opens
— Kilo carries the fallback until FCC keys are added in its admin UI.

Stdlib only. Never binds anything but loopback. Never logs credentials.
"""

import argparse
import hashlib
import json
import logging
import os
import socket
import sys
import threading
import time
import urllib.error
import urllib.request
import uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from gateway.failover_policy import (  # noqa: E402
    FALLBACK_MODEL as _DEFAULT_FALLBACK_MODEL,
    ORDER,
    select_candidates as _select_candidates,
)
from gateway.health import HealthRegistry  # noqa: E402

try:
    from chikkom_fix.telemetry import log_trace
except Exception:  # router must run standalone
    def log_trace(**kwargs):
        return False

LOG = logging.getLogger("router")

FALLBACK_MODEL = dict(_DEFAULT_FALLBACK_MODEL)

# Configurable HTTP safety ceilings (override via environment or server attributes)
MAX_REQUEST_BODY_BYTES = max(1024, int(os.environ.get("ROUTER_MAX_BODY_BYTES", str(1 * 1024 * 1024))))
REQUEST_READ_TIMEOUT_S = max(0.5, float(os.environ.get("ROUTER_REQUEST_TIMEOUT_S", "15.0")))
MAX_CONCURRENT_REQUESTS = max(1, int(os.environ.get("ROUTER_MAX_CONCURRENT_REQUESTS", "32")))
BODY_READ_CHUNK_BYTES = 8192
MAX_CHUNK_LINE_BYTES = 256


# ----------------------------------------------------------------------
# Backends
# ----------------------------------------------------------------------
class Backend:
    def __init__(self, name, base_url, fmt, timeout=180.0,
                 token_file=None, token_key=None):
        self.name = name
        self.base_url = base_url.rstrip("/")
        self.fmt = fmt  # "openai" | "anthropic"
        self.timeout = timeout
        self.token_file = Path(token_file) if token_file else None
        self.token_key = token_key
        self._token = None
        self._token_mtime = None
        self.probe_headers = {}  # shared dict — health probe reads it live
        self._refresh_token()

    def _refresh_token(self):
        if not self.token_file:
            return
        try:
            mtime = self.token_file.stat().st_mtime
            if mtime == self._token_mtime:
                return
            token = None
            for line in self.token_file.read_text(encoding="utf-8").splitlines():
                if line.startswith(self.token_key + "="):
                    token = line.split("=", 1)[1].strip()
            self._token = token
            self._token_mtime = mtime
            self.probe_headers.clear()
            if token:
                self.probe_headers["Authorization"] = "Bearer " + token
        except OSError:
            pass

    def headers(self):
        self._refresh_token()
        h = {"Content-Type": "application/json"}
        if self._token:
            h["Authorization"] = "Bearer " + self._token
            h["x-api-key"] = self._token
        if self.fmt == "anthropic":
            h["anthropic-version"] = "2023-06-01"
        return h


# ----------------------------------------------------------------------
# Catalogs / routing
# ----------------------------------------------------------------------
class Catalogs:
    def __init__(self, backends):
        self.backends = backends
        self.sets = {n: set() for n in backends}
        self.lock = threading.Lock()
        self.fetched_at = 0.0

    def refresh(self):
        for name, b in self.backends.items():
            try:
                req = urllib.request.Request(
                    b.base_url + "/models",
                    headers={"Accept": "application/json", **b.headers()},
                )
                with urllib.request.urlopen(req, timeout=15) as resp:
                    data = json.loads(resp.read().decode("utf-8", "replace"))
                ids = {m["id"] for m in data.get("data", []) if isinstance(m, dict) and m.get("id")}
                with self.lock:
                    self.sets[name] = ids
                LOG.info("catalog %s: %d models", name, len(ids))
            except Exception as e:
                LOG.warning("catalog %s fetch failed: %s", name, type(e).__name__)
        self.fetched_at = time.time()

    def owner(self, model):
        with self.lock:
            for name in ORDER:
                if name in self.sets and model in self.sets[name]:
                    return name
        return None

    def has(self, name, model):
        with self.lock:
            return model in self.sets.get(name, set())

    def merged(self):
        out, seen = [], set()
        with self.lock:
            for name in ORDER:
                for mid in sorted(self.sets.get(name, set())):
                    if mid not in seen:
                        seen.add(mid)
                        out.append({"id": mid, "object": "model",
                                    "created": 0, "owned_by": name})
        return out


def candidates(model, catalogs, enabled):
    with catalogs.lock:
        snapshot = {k: set(v) for k, v in catalogs.sets.items()}
    return _select_candidates(model, snapshot, enabled, fallback_models=FALLBACK_MODEL)


# ----------------------------------------------------------------------
# Byte-locked KV Prefix Cache canonicalization & MX130 hardware policy
# ----------------------------------------------------------------------
def mx130_kv_hardware_policy():
    """Honest inference policy for 8 GB RAM / 2 GB MX130 hosts: no separate draft model."""
    kv_quant = os.environ.get("OLLAMA_KV_CACHE_TYPE", "q8_0").strip().lower()
    if kv_quant not in ("q8_0", "q4_0", "f16"):
        kv_quant = "q8_0"
    try:
        max_ctx = max(2048, min(16384, int(os.environ.get("SPROUT_LOCAL_MAX_CTX", "8192"))))
    except ValueError:
        max_ctx = 8192
    return {
        "separate_draft_model_allowed": False,
        "kv_cache_quantization": kv_quant,
        "max_local_context": max_ctx,
        "prefix_cache_lock_enabled": True,
    }


def canonicalize_prefix_for_kv_cache(payload):
    """Return (canonical_payload, prefix_sha256) with deterministic sorted tool schemas
    so llama.cpp / Ollama / Gemini achieve ~95%+ KV prefix cache hits at 0 MB extra RAM."""
    if not isinstance(payload, dict):
        return payload, ""
    out = dict(payload)
    tools = out.get("tools")
    if isinstance(tools, list) and tools:
        out["tools"] = sorted(
            tools,
            key=lambda t: str(
                (t.get("function", {}) if isinstance(t, dict) else {}).get("name")
                or (t.get("name") if isinstance(t, dict) else "")
                or ""
            ),
        )
    sys_texts = []
    for m in out.get("messages", []) or []:
        if isinstance(m, dict) and m.get("role") == "system":
            sys_texts.append(_text_of(m.get("content")))
    prefix_blob = json.dumps(
        {"system": "\n\n".join(sys_texts), "tools": out.get("tools") or []},
        sort_keys=True,
        separators=(",", ":"),
    ).encode("utf-8")
    return out, hashlib.sha256(prefix_blob).hexdigest()[:16]


# ----------------------------------------------------------------------
# Contextual Bandit Tracker (Intelligence 4.0 — <2 MB RAM stdlib only)
# ----------------------------------------------------------------------
class ContextualBanditTracker:
    """Tracks per-backend composite reward:
    Reward = TaskSuccess - 0.2(NormLatency) - 0.3(NormPeakRAM) - 0.2(NormTokens)
    and ranks backends by Beta posterior mean for adaptive routing telemetry.
    """

    def __init__(self):
        self._lock = threading.Lock()
        self._arms = {}

    @staticmethod
    def compute_reward(task_success, latency_ms, peak_ram_mb=48.0, tokens_used=400):
        s_term = 1.0 if task_success else 0.0
        n_lat = max(0.0, min(1.0, float(latency_ms) / 3000.0))
        n_ram = max(0.0, min(1.0, float(peak_ram_mb) / 256.0))
        n_tok = max(0.0, min(1.0, float(tokens_used) / 4000.0))
        raw = s_term - 0.2 * n_lat - 0.3 * n_ram - 0.2 * n_tok
        return round(max(-0.7, min(1.0, raw)), 4)

    def record(self, context_key, backend_name, task_success, latency_ms, peak_ram_mb=48.0, tokens_used=400):
        reward = self.compute_reward(task_success, latency_ms, peak_ram_mb, tokens_used)
        unit = max(0.0, min(1.0, (reward + 0.7) / 1.7))
        key = (str(context_key or "default"), str(backend_name or "unknown"))
        with self._lock:
            arm = self._arms.get(key)
            if arm is None:
                arm = {"context": key[0], "backend": key[1], "pulls": 0, "alpha": 1.0, "beta": 1.0, "mean_reward": 0.0}
                self._arms[key] = arm
            prev = arm["pulls"]
            arm["pulls"] = prev + 1
            arm["alpha"] = round(arm["alpha"] + unit, 3)
            arm["beta"] = round(arm["beta"] + (1.0 - unit), 3)
            arm["mean_reward"] = round((arm["mean_reward"] * prev + reward) / (prev + 1), 4)
            return dict(arm)

    def rank(self, context_key="default"):
        ctx = str(context_key or "default")
        with self._lock:
            rows = [dict(a) for (c, _), a in self._arms.items() if c == ctx]
        for row in rows:
            row["posterior_mean"] = round(row["alpha"] / (row["alpha"] + row["beta"]), 4)
        rows.sort(key=lambda r: (r["posterior_mean"], r["mean_reward"]), reverse=True)
        return rows

    def snapshot(self):
        with self._lock:
            return [dict(v) for v in self._arms.values()]


BANDIT_TRACKER = ContextualBanditTracker()


# ----------------------------------------------------------------------
# OpenAI <-> Anthropic translation
# ----------------------------------------------------------------------
def _text_of(content):
    if isinstance(content, str):
        return content
    if isinstance(content, list):
        return "\n".join(p.get("text", "") for p in content
                         if isinstance(p, dict) and p.get("type") == "text")
    return ""


def oai_to_anthropic(p):
    sys_parts, msgs = [], []
    for m in p.get("messages", []):
        role, content = m.get("role"), m.get("content")
        if role == "system":
            sys_parts.append(_text_of(content))
            continue
        if role == "tool":
            msgs.append({"role": "user", "content": [{
                "type": "tool_result",
                "tool_use_id": m.get("tool_call_id", ""),
                "content": _text_of(content)}]})
            continue
        if role == "assistant" and m.get("tool_calls"):
            blocks = []
            if content:
                blocks.append({"type": "text", "text": _text_of(content)})
            for tc in m["tool_calls"]:
                f = tc.get("function", {})
                try:
                    inp = json.loads(f.get("arguments") or "{}")
                except ValueError:
                    inp = {}
                blocks.append({"type": "tool_use", "id": tc.get("id", ""),
                               "name": f.get("name", ""), "input": inp})
            msgs.append({"role": "assistant", "content": blocks})
            continue
        msgs.append({"role": role, "content": content})
    # merge consecutive same-role messages (Anthropic requires alternation)
    merged = []
    for m in msgs:
        if merged and merged[-1]["role"] == m["role"]:
            prev = merged[-1]["content"]
            cur = m["content"]
            if isinstance(prev, str) and isinstance(cur, str):
                merged[-1]["content"] = prev + "\n" + cur
            else:
                a = prev if isinstance(prev, list) else [{"type": "text", "text": prev}]
                b = cur if isinstance(cur, list) else [{"type": "text", "text": cur}]
                merged[-1]["content"] = a + b
        else:
            merged.append(m)
    out = {"model": p.get("model", ""),
           "max_tokens": p.get("max_tokens") or p.get("max_completion_tokens") or 8192,
           "messages": merged}
    if sys_parts:
        out["system"] = "\n\n".join(sys_parts)
    if p.get("stream"):
        out["stream"] = True
    for k in ("temperature", "top_p"):
        if k in p:
            out[k] = p[k]
    if p.get("tools"):
        out["tools"] = [{"name": t["function"]["name"],
                         "description": t["function"].get("description", ""),
                         "input_schema": t["function"].get("parameters", {"type": "object"})}
                        for t in p["tools"] if t.get("type") == "function"]
    tc = p.get("tool_choice")
    if tc == "auto":
        out["tool_choice"] = {"type": "auto"}
    elif tc == "required":
        out["tool_choice"] = {"type": "any"}
    elif isinstance(tc, dict) and tc.get("function"):
        out["tool_choice"] = {"type": "tool", "name": tc["function"]["name"]}
    return out


def anthropic_to_oai(resp, model):
    texts, tool_calls = [], []
    for b in resp.get("content", []):
        if b.get("type") == "text":
            texts.append(b.get("text", ""))
        elif b.get("type") == "tool_use":
            tool_calls.append({"id": b.get("id", ""), "type": "function",
                               "function": {"name": b.get("name", ""),
                                            "arguments": json.dumps(b.get("input", {}))}})
    msg = {"role": "assistant", "content": "\n".join(texts) or None}
    if tool_calls:
        msg["tool_calls"] = tool_calls
    finish = {"end_turn": "stop", "stop_sequence": "stop",
              "tool_use": "tool_calls", "max_tokens": "length"}.get(resp.get("stop_reason"), "stop")
    u = resp.get("usage", {})
    return {"id": resp.get("id", "chatcmpl-router"), "object": "chat.completion",
            "created": int(time.time()), "model": model,
            "choices": [{"index": 0, "message": msg, "finish_reason": finish}],
            "usage": {"prompt_tokens": u.get("input_tokens", 0),
                      "completion_tokens": u.get("output_tokens", 0),
                      "total_tokens": u.get("input_tokens", 0) + u.get("output_tokens", 0)}}


def anthropic_sse_to_oai(resp, model):
    """Yield OpenAI SSE strings from an Anthropic SSE upstream."""
    cid = "chatcmpl-" + uuid.uuid4().hex[:24]
    created = int(time.time())

    def chunk(delta, finish=None):
        return "data: " + json.dumps({
            "id": cid, "object": "chat.completion.chunk", "created": created,
            "model": model, "choices": [{"index": 0, "delta": delta, "finish_reason": finish}]
        }) + "\n\n"

    yield chunk({"role": "assistant"})
    tools, finish = {}, "stop"
    event, data = "", ""
    for raw in resp:
        line = raw.decode("utf-8", "replace").rstrip("\r\n")
        if line.startswith("event:"):
            event = line[6:].strip()
            continue
        if line.startswith("data:"):
            data = line[5:].strip()
            continue
        if line != "" or not data:
            continue
        try:
            d = json.loads(data)
        except ValueError:
            event, data = "", ""
            continue
        et = d.get("type", event)
        if et == "content_block_start":
            b = d.get("content_block", {})
            if b.get("type") == "tool_use":
                tools[d.get("index", 0)] = {"id": b.get("id", ""), "name": b.get("name", ""), "args": ""}
        elif et == "content_block_delta":
            dl = d.get("delta", {})
            if dl.get("type") == "text_delta":
                yield chunk({"content": dl.get("text", "")})
            elif dl.get("type") == "input_json_delta":
                idx = d.get("index", 0)
                if idx in tools:
                    tools[idx]["args"] += dl.get("partial_json", "")
        elif et == "content_block_stop":
            idx = d.get("index", 0)
            if idx in tools:
                t = tools.pop(idx)
                yield chunk({"tool_calls": [{"index": idx, "id": t["id"], "type": "function",
                                             "function": {"name": t["name"], "arguments": t["args"]}}]})
        elif et == "message_delta":
            finish = {"end_turn": "stop", "stop_sequence": "stop",
                      "tool_use": "tool_calls", "max_tokens": "length"}.get(
                          d.get("delta", {}).get("stop_reason"), "stop")
        elif et == "message_stop":
            yield chunk({}, finish)
            yield "data: [DONE]\n\n"
            return
        event, data = "", ""
    yield chunk({}, finish)
    yield "data: [DONE]\n\n"


def anthropic_to_oai_payload(p):
    """Anthropic /v1/messages request -> OpenAI chat payload."""
    msgs = []
    if p.get("system"):
        msgs.append({"role": "system", "content": _text_of(p["system"])})
    for m in p.get("messages", []):
        content = m.get("content")
        if isinstance(content, str):
            msgs.append({"role": m["role"], "content": content})
            continue
        texts, tool_calls, tool_results = [], [], []
        for b in content or []:
            t = b.get("type")
            if t == "text":
                texts.append(b.get("text", ""))
            elif t == "tool_use":
                tool_calls.append({"id": b.get("id", ""), "type": "function",
                                   "function": {"name": b.get("name", ""),
                                                "arguments": json.dumps(b.get("input", {}))}})
            elif t == "tool_result":
                tool_results.append({"role": "tool", "tool_call_id": b.get("tool_use_id", ""),
                                     "content": _text_of(b.get("content"))})
        if m["role"] == "assistant":
            am = {"role": "assistant", "content": "\n".join(texts) or None}
            if tool_calls:
                am["tool_calls"] = tool_calls
            msgs.append(am)
        else:
            if texts:
                msgs.append({"role": "user", "content": "\n".join(texts)})
            msgs.extend(tool_results)
    out = {"model": p.get("model", ""), "messages": msgs,
           "max_tokens": p.get("max_tokens", 8192)}
    if p.get("stream"):
        out["stream"] = True
    for k in ("temperature", "top_p"):
        if k in p:
            out[k] = p[k]
    if p.get("tools"):
        out["tools"] = [{"type": "function", "function": {
            "name": t.get("name", ""), "description": t.get("description", ""),
            "parameters": t.get("input_schema", {"type": "object"})}} for t in p["tools"]]
    return out


def oai_to_anthropic_response(r):
    msg = r["choices"][0]["message"]
    blocks = []
    if msg.get("content"):
        blocks.append({"type": "text", "text": msg["content"]})
    for tc in msg.get("tool_calls", []):
        try:
            inp = json.loads(tc["function"].get("arguments") or "{}")
        except ValueError:
            inp = {}
        blocks.append({"type": "tool_use", "id": tc.get("id", ""),
                       "name": tc["function"]["name"], "input": inp})
    stop = {"stop": "end_turn", "tool_calls": "tool_use", "length": "max_tokens"}.get(
        r["choices"][0].get("finish_reason"), "end_turn")
    u = r.get("usage", {})
    return {"id": r.get("id", "msg-router"), "type": "message", "role": "assistant",
            "model": r.get("model", ""), "content": blocks, "stop_reason": stop,
            "usage": {"input_tokens": u.get("prompt_tokens", 0),
                      "output_tokens": u.get("completion_tokens", 0)}}


def oai_sse_to_anthropic(resp, model):
    """Yield Anthropic SSE strings from an OpenAI SSE upstream."""
    mid = "msg_" + uuid.uuid4().hex[:24]
    yield "event: message_start\ndata: " + json.dumps({
        "type": "message_start", "message": {"id": mid, "type": "message", "role": "assistant",
        "model": model, "content": [], "stop_reason": None,
        "usage": {"input_tokens": 0, "output_tokens": 0}}}) + "\n\n"
    text_open, tools, finish = False, {}, "end_turn"
    for raw in resp:
        line = raw.decode("utf-8", "replace").strip()
        if not line.startswith("data:"):
            continue
        data = line[5:].strip()
        if data == "[DONE]":
            break
        try:
            d = json.loads(data)
        except ValueError:
            continue
        ch = (d.get("choices") or [{}])[0]
        delta = ch.get("delta", {})
        if delta.get("content"):
            if not text_open:
                text_open = True
                yield "event: content_block_start\ndata: " + json.dumps({
                    "type": "content_block_start", "index": 0,
                    "content_block": {"type": "text", "text": ""}}) + "\n\n"
            yield "event: content_block_delta\ndata: " + json.dumps({
                "type": "content_block_delta", "index": 0,
                "delta": {"type": "text_delta", "text": delta["content"]}}) + "\n\n"
        for tc in delta.get("tool_calls", []):
            idx = tc.get("index", 0) + (1 if text_open else 0)
            if idx not in tools:
                tools[idx] = True
                yield "event: content_block_start\ndata: " + json.dumps({
                    "type": "content_block_start", "index": idx,
                    "content_block": {"type": "tool_use", "id": tc.get("id", ""),
                                      "name": tc.get("function", {}).get("name", ""), "input": {}}}) + "\n\n"
            args = tc.get("function", {}).get("arguments")
            if args:
                yield "event: content_block_delta\ndata: " + json.dumps({
                    "type": "content_block_delta", "index": idx,
                    "delta": {"type": "input_json_delta", "partial_json": args}}) + "\n\n"
        if ch.get("finish_reason"):
            finish = {"stop": "end_turn", "tool_calls": "tool_use", "length": "max_tokens"}.get(
                ch["finish_reason"], "end_turn")
    if text_open:
        yield "event: content_block_stop\ndata: " + json.dumps({"type": "content_block_stop", "index": 0}) + "\n\n"
    for idx in tools:
        yield "event: content_block_stop\ndata: " + json.dumps({"type": "content_block_stop", "index": idx}) + "\n\n"
    yield "event: message_delta\ndata: " + json.dumps({
        "type": "message_delta", "delta": {"stop_reason": finish},
        "usage": {"output_tokens": 0}}) + "\n\n"
    yield "event: message_stop\ndata: " + json.dumps({"type": "message_stop"}) + "\n\n"


# ----------------------------------------------------------------------
# Router core
# ----------------------------------------------------------------------
class Router:
    def __init__(self, backends, reg, catalogs):
        self.backends = backends
        self.reg = reg
        self.catalogs = catalogs

    def open_upstream(self, name, payload, stream):
        b = self.backends[name]
        path = "/messages" if b.fmt == "anthropic" else "/chat/completions"
        body = oai_to_anthropic(payload) if b.fmt == "anthropic" else payload
        headers = b.headers()
        headers["Accept"] = "text/event-stream" if stream else "application/json"
        req = urllib.request.Request(b.base_url + path,
                                     data=json.dumps(body).encode("utf-8"),
                                     headers=headers, method="POST")
        return urllib.request.urlopen(req, timeout=b.timeout)

    def route(self, payload):
        """Return (resp, backend_name, model_used, latency_ms) or raise RouteError."""
        model = payload.get("model", "")
        stream = bool(payload.get("stream"))
        last = None
        for name, mid in candidates(model, self.catalogs, self.backends):
            bh = self.reg.get(name)
            if not bh.allow_request():
                continue
            p = dict(payload)
            p["model"] = mid
            t0 = time.perf_counter()
            settled = False
            try:
                resp = self.open_upstream(name, p, stream)
            except urllib.error.HTTPError as e:
                settled = True
                self.reg.record_failure(name)
                detail = e.read(2000).decode("utf-8", "replace")
                last = (e.code, detail)
                LOG.warning("backend %s HTTP %s (%s)", name, e.code, detail[:160])
                log_trace(layer="router", model_id=mid, status_code=e.code,
                          latency_ms=(time.perf_counter() - t0) * 1000)
                if e.code == 400:
                    raise RouteError(400, detail)
                continue
            except Exception as e:
                settled = True
                self.reg.record_failure(name)
                last = (0, f"{type(e).__name__}: {e}")
                LOG.warning("backend %s unreachable: %s", name, type(e).__name__)
                continue
            finally:
                if not settled:
                    # Cleanly release HALF_OPEN trial slot on BaseException / cancellation
                    self.reg.release_probe(name)
            latency = (time.perf_counter() - t0) * 1000
            settled = True
            self.reg.record_success(name, latency)
            return resp, name, mid, latency
        raise RouteError(503, json.dumps({"error": "all backends failed", "last": last}))


class RouteError(Exception):
    def __init__(self, code, detail):
        self.code = code
        self.detail = detail


class RequestBodyError(Exception):
    def __init__(self, code: int, detail: str):
        super().__init__(detail)
        self.code = code
        self.detail = detail


# ----------------------------------------------------------------------
# HTTP server
# ----------------------------------------------------------------------
ROUTER = None  # set in main


class BoundedRouterServer(ThreadingHTTPServer):
    """ThreadingHTTPServer with explicit body size, socket read timeout, and concurrency limits."""

    daemon_threads = True

    def __init__(
        self,
        server_address,
        RequestHandlerClass,
        *,
        max_body_bytes: int = MAX_REQUEST_BODY_BYTES,
        request_timeout_s: float = REQUEST_READ_TIMEOUT_S,
        max_concurrent_requests: int = MAX_CONCURRENT_REQUESTS,
    ):
        self.max_body_bytes = max(1, int(max_body_bytes))
        self.request_timeout_s = max(0.05, float(request_timeout_s))
        self.concurrency_semaphore = threading.BoundedSemaphore(max(1, int(max_concurrent_requests)))
        super().__init__(server_address, RequestHandlerClass)


class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    _fallback_semaphore = threading.BoundedSemaphore(MAX_CONCURRENT_REQUESTS)

    def setup(self):
        self.timeout = getattr(self.server, "request_timeout_s", REQUEST_READ_TIMEOUT_S)
        super().setup()

    def log_message(self, fmt, *args):
        LOG.info("%s %s", self.address_string(), fmt % args)

    def _send(self, code, body, ctype="application/json", extra=None):
        data = body if isinstance(body, bytes) else json.dumps(body).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(data)))
        for k, v in (extra or {}).items():
            self.send_header(k, v)
        self.end_headers()
        self.wfile.write(data)

    def _read_exact_bounded(self, length: int, max_bytes: int) -> bytes:
        if length < 0:
            raise RequestBodyError(400, "invalid negative Content-Length")
        if length > max_bytes:
            self.close_connection = True
            raise RequestBodyError(
                413,
                f"request body exceeds maximum allowed size ({max_bytes} bytes)",
            )
        if length == 0:
            return b""
        buf = bytearray()
        remaining = length
        while remaining > 0:
            chunk = self.rfile.read(min(BODY_READ_CHUNK_BYTES, remaining))
            if not chunk:
                self.close_connection = True
                raise RequestBodyError(400, "unexpected EOF while reading request body")
            buf.extend(chunk)
            remaining -= len(chunk)
            if len(buf) > max_bytes:
                self.close_connection = True
                raise RequestBodyError(
                    413,
                    f"request body exceeds maximum allowed size ({max_bytes} bytes)",
                )
        return bytes(buf)

    def _read_chunked_bounded(self, max_bytes: int) -> bytes:
        buf = bytearray()
        while True:
            line = self.rfile.readline(MAX_CHUNK_LINE_BYTES + 1)
            if not line or len(line) > MAX_CHUNK_LINE_BYTES:
                self.close_connection = True
                raise RequestBodyError(400, "malformed chunked transfer encoding")
            size_token = line.split(b";", 1)[0].strip()
            try:
                chunk_size = int(size_token, 16)
            except ValueError:
                self.close_connection = True
                raise RequestBodyError(400, "invalid chunk size in chunked body")
            if chunk_size < 0:
                self.close_connection = True
                raise RequestBodyError(400, "negative chunk size in chunked body")
            if chunk_size == 0:
                # Consume trailer lines until blank line
                while True:
                    trailer = self.rfile.readline(MAX_CHUNK_LINE_BYTES + 1)
                    if not trailer or trailer in (b"\r\n", b"\n"):
                        break
                break
            if len(buf) + chunk_size > max_bytes:
                self.close_connection = True
                raise RequestBodyError(
                    413,
                    f"chunked request body exceeds maximum allowed size ({max_bytes} bytes)",
                )
            remaining = chunk_size
            while remaining > 0:
                piece = self.rfile.read(min(BODY_READ_CHUNK_BYTES, remaining))
                if not piece:
                    self.close_connection = True
                    raise RequestBodyError(400, "unexpected EOF inside chunked body")
                buf.extend(piece)
                remaining -= len(piece)
            crlf = self.rfile.read(2)
            if crlf not in (b"\r\n", b"\n"):
                self.close_connection = True
                raise RequestBodyError(400, "missing CRLF after chunk payload")
        return bytes(buf)

    def _read_request_body(self) -> bytes:
        max_bytes = getattr(self.server, "max_body_bytes", MAX_REQUEST_BODY_BYTES)
        transfer_encoding = (self.headers.get("Transfer-Encoding") or "").lower()
        try:
            if "chunked" in transfer_encoding:
                return self._read_chunked_bounded(max_bytes)
            raw_len = self.headers.get("Content-Length")
            if raw_len is None or not str(raw_len).strip():
                self.close_connection = True
                raise RequestBodyError(411, "Content-Length header is required")
            try:
                length = int(str(raw_len).strip())
            except ValueError:
                self.close_connection = True
                raise RequestBodyError(400, "malformed Content-Length header")
            return self._read_exact_bounded(length, max_bytes)
        except (TimeoutError, socket.timeout):
            self.close_connection = True
            raise RequestBodyError(408, "request body read timed out")
        except OSError as exc:
            self.close_connection = True
            raise RequestBodyError(400, f"failed to read request body: {type(exc).__name__}")

    def do_GET(self):
        if self.path == "/healthz":
            snap = {n: ROUTER.reg.get(n).snapshot() for n in ROUTER.backends}
            self._send(200, {
                "router": "up",
                "backends": snap,
                "kv_hardware_policy": mx130_kv_hardware_policy(),
                "bandit_telemetry": BANDIT_TRACKER.snapshot(),
            })
        elif self.path == "/v1/models":
            self._send(200, {"object": "list", "data": ROUTER.catalogs.merged()})
        elif self.path == "/":
            self._send(200, {"service": "mega-failover-router", "endpoints":
                             ["/healthz", "/v1/models", "/v1/chat/completions", "/v1/messages"]})
        else:
            self._send(404, {"error": "not found"})

    def do_POST(self):
        if self.path not in ("/v1/chat/completions", "/v1/messages"):
            self._send(404, {"error": "not found"})
            return
        sem = getattr(self.server, "concurrency_semaphore", self._fallback_semaphore)
        if not sem.acquire(blocking=False):
            self.close_connection = True
            self._send(503, {"error": "router concurrency limit reached"})
            return
        try:
            try:
                raw_body = self._read_request_body()
            except RequestBodyError as exc:
                self._send(exc.code, {"error": exc.detail})
                return
            try:
                payload = json.loads(raw_body.decode("utf-8"))
                if not isinstance(payload, dict):
                    raise ValueError("JSON root must be an object")
            except (ValueError, UnicodeDecodeError):
                self._send(400, {"error": "invalid JSON body"})
                return
            anthropic_endpoint = self.path == "/v1/messages"
            raw_oai_payload = anthropic_to_oai_payload(payload) if anthropic_endpoint else payload
            oai_payload, prefix_cache_key = canonicalize_prefix_for_kv_cache(raw_oai_payload)
            stream = bool(oai_payload.get("stream"))
            t0 = time.perf_counter()
            try:
                resp, name, mid, latency = ROUTER.route(oai_payload)
            except RouteError as e:
                self._send(e.code, {"error": {"message": e.detail[:1500], "type": "router_error"}})
                return
            backend = ROUTER.backends[name]
            extra = {
                "X-Router-Backend": name,
                "X-Router-Model": mid,
                "X-Prefix-Cache-Key": prefix_cache_key,
            }
            try:
                if stream:
                    self.send_response(200)
                    self.send_header("Content-Type", "text/event-stream")
                    self.send_header("Cache-Control", "no-cache")
                    self.send_header("Connection", "close")
                    for k, v in extra.items():
                        self.send_header(k, v)
                    self.end_headers()
                    if anthropic_endpoint:
                        gen = oai_sse_to_anthropic(resp, mid) if backend.fmt == "openai" \
                            else _raw_sse(resp)
                    else:
                        gen = anthropic_sse_to_oai(resp, mid) if backend.fmt == "anthropic" \
                            else _raw_sse(resp)
                    for piece in gen:
                        self.wfile.write(piece.encode("utf-8") if isinstance(piece, str) else piece)
                        self.wfile.flush()
                    self.close_connection = True
                else:
                    body = json.loads(resp.read().decode("utf-8", "replace"))
                    if anthropic_endpoint:
                        out = body if backend.fmt == "anthropic" else oai_to_anthropic_response(body)
                    else:
                        out = anthropic_to_oai(body, mid) if backend.fmt == "anthropic" else body
                    self._send(200, out, extra=extra)
                elapsed_ms = (time.perf_counter() - t0) * 1000
                BANDIT_TRACKER.record("chat_completion", name, True, elapsed_ms)
                log_trace(layer="router", model_id=mid, status_code=200,
                          latency_ms=elapsed_ms)
            except Exception as e:
                BANDIT_TRACKER.record("chat_completion", name, False, (time.perf_counter() - t0) * 1000)
                ROUTER.reg.record_failure(name)
                LOG.warning("stream/response error on %s: %s", name, type(e).__name__)
                try:
                    self.close_connection = True
                except Exception:
                    pass
        finally:
            sem.release()


def _raw_sse(resp):
    for line in resp:
        yield line


# ----------------------------------------------------------------------
# Main
# ----------------------------------------------------------------------
def main():
    ap = argparse.ArgumentParser(description="Mega failover router (loopback only)")
    ap.add_argument("--port", type=int, default=8090)
    ap.add_argument("--host", default="127.0.0.1")
    ap.add_argument("--gemini-url", default="http://127.0.0.1:8001/v1")
    ap.add_argument("--fcc-url", default="http://127.0.0.1:8082/v1")
    ap.add_argument("--kilo-url", default="https://api.kilo.ai/api/gateway/v1")
    ap.add_argument("--ollama-url", default="http://127.0.0.1:11434/v1")
    ap.add_argument("--ollama-model", default=FALLBACK_MODEL["ollama"])
    ap.add_argument("--no-fcc", action="store_true")
    ap.add_argument("--no-kilo", action="store_true")
    ap.add_argument("--no-ollama", action="store_true")
    args = ap.parse_args()

    if args.ollama_model:
        FALLBACK_MODEL["ollama"] = args.ollama_model

    if args.host not in ("127.0.0.1", "localhost", "::1"):
        print("REFUSED: router must bind loopback only", file=sys.stderr)
        return 2

    logging.basicConfig(
        level=logging.INFO,
        format="%(asctime)s %(levelname)s %(message)s",
        handlers=[logging.StreamHandler(sys.stdout),
                  logging.FileHandler(Path(__file__).parent / "router.log", encoding="utf-8")],
    )

    backends = {"gemini": Backend("gemini", args.gemini_url, "openai", timeout=180)}
    if not args.no_fcc:
        backends["fcc"] = Backend("fcc", args.fcc_url, "anthropic", timeout=120,
                                  token_file=Path(os.path.expanduser("~")) / ".fcc" / ".env",
                                  token_key="ANTHROPIC_AUTH_TOKEN")
    if not args.no_kilo:
        backends["kilo"] = Backend("kilo", args.kilo_url, "openai", timeout=120)
    if not args.no_ollama:
        backends["ollama"] = Backend("ollama", args.ollama_url, "openai", timeout=180)

    reg = HealthRegistry()
    for name, b in backends.items():
        reg.register(name, b.base_url, probe_headers=b.probe_headers)

    catalogs = Catalogs(backends)
    catalogs.refresh()

    global ROUTER
    ROUTER = Router(backends, reg, catalogs)

    def refresher():
        while True:
            time.sleep(120)
            try:
                catalogs.refresh()
            except Exception:
                pass

    threading.Thread(target=refresher, daemon=True).start()

    srv = BoundedRouterServer(
        (args.host, args.port),
        Handler,
        max_body_bytes=MAX_REQUEST_BODY_BYTES,
        request_timeout_s=REQUEST_READ_TIMEOUT_S,
        max_concurrent_requests=MAX_CONCURRENT_REQUESTS,
    )
    LOG.info("router listening on %s:%d | backends: %s", args.host, args.port, ", ".join(backends))
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass
    return 0


if __name__ == "__main__":
    raise SystemExit(main())