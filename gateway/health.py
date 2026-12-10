"""
Auth-aware backend health module for :8001 callers (importable, no new port).

Per the v2.0 spec, section 4 — but only registers backends that actually run:
  - Cached GET /models auth probe: 3s timeout, 30s TTL cache.
    Requires HTTP 200 + application/json; rejects 401/403 and HTML login
    redirects (cookie expiry masquerading as "online").
  - Per-backend circuit breaker: CLOSED / OPEN / HALF_OPEN, exponential
    backoff (15s base, x2 per consecutive open, 300s cap).
  - EMA latency tracking: 0.7 * old + 0.3 * new; healthy backends sorted
    fastest-first.

Usage:
    from gateway.health import HealthRegistry
    reg = HealthRegistry()
    reg.register("free-gemini", "http://127.0.0.1:8001/v1")
    if reg.allow_request("free-gemini"):
        ...  # make the real call, then:
        reg.record_success("free-gemini", latency_ms=123.0)
        # or reg.record_failure("free-gemini")
    best = reg.healthy_backends()  # sorted by EMA latency

CLI self-test:
    python -m gateway.health
"""

import json
import threading
import time
import urllib.error
import urllib.request
from dataclasses import dataclass, field
from typing import Dict, List, Optional

PROBE_TIMEOUT_S = 3.0
CACHE_TTL_S = 30.0
BREAKER_BASE_S = 15.0
BREAKER_CAP_S = 300.0
HALF_OPEN_PROBE_TIMEOUT_S = 30.0
FAILURES_TO_OPEN = 3
EMA_OLD_WEIGHT = 0.7
EMA_NEW_WEIGHT = 0.3

CLOSED = "CLOSED"
OPEN = "OPEN"
HALF_OPEN = "HALF_OPEN"


@dataclass
class ProbeResult:
    healthy: bool
    status_code: int
    content_type: str
    detail: str
    latency_ms: float
    model_count: int = 0


class BackendHealth:
    """Health probe + circuit breaker + EMA latency for ONE backend."""

    def __init__(
        self,
        name: str,
        base_url: str,
        probe_timeout: float = PROBE_TIMEOUT_S,
        cache_ttl: float = CACHE_TTL_S,
        breaker_base: float = BREAKER_BASE_S,
        breaker_cap: float = BREAKER_CAP_S,
        failures_to_open: int = FAILURES_TO_OPEN,
        probe_headers: Optional[Dict[str, str]] = None,
        half_open_probe_timeout: float = HALF_OPEN_PROBE_TIMEOUT_S,
    ):
        self.name = name
        self.base_url = base_url.rstrip("/")
        self.probe_headers = dict(probe_headers or {})
        self.probe_timeout = probe_timeout
        self.cache_ttl = cache_ttl
        self.breaker_base = breaker_base
        self.breaker_cap = breaker_cap
        self.failures_to_open = failures_to_open
        self.half_open_probe_timeout = max(0.05, float(half_open_probe_timeout))

        self.state = CLOSED
        self.consecutive_failures = 0
        self.open_count = 0
        self.next_retry_at = 0.0
        self.ema_latency_ms: Optional[float] = None
        self._cached_probe: Optional[ProbeResult] = None
        self._cached_at = 0.0
        self._half_open_probe_in_flight = False
        self._half_open_probe_started_at = 0.0
        self._lock = threading.Lock()

    # ------------------------------------------------------------------
    # Auth-aware probe
    # ------------------------------------------------------------------
    def _probe(self) -> ProbeResult:
        url = f"{self.base_url}/models"
        t0 = time.perf_counter()
        try:
            req = urllib.request.Request(
                url, headers={"Accept": "application/json", **self.probe_headers}
            )
            with urllib.request.urlopen(req, timeout=self.probe_timeout) as resp:
                status = resp.status
                ctype = (resp.getheader("Content-Type") or "").lower()
                body = resp.read(65536).decode("utf-8", errors="replace")
        except urllib.error.HTTPError as e:
            return ProbeResult(
                False, e.code, "", f"HTTP {e.code} (auth/quota rejection)",
                (time.perf_counter() - t0) * 1000,
            )
        except Exception as e:
            return ProbeResult(
                False, 0, "", f"unreachable: {type(e).__name__}: {e}",
                (time.perf_counter() - t0) * 1000,
            )
        latency = (time.perf_counter() - t0) * 1000

        if status != 200:
            return ProbeResult(False, status, ctype, f"HTTP {status}", latency)
        if "application/json" not in ctype:
            return ProbeResult(
                False, status, ctype,
                "non-JSON response (HTML login redirect?) — evicted", latency,
            )
        try:
            data = json.loads(body)
            models = data.get("data") if isinstance(data, dict) else None
            count = len(models) if isinstance(models, list) else 0
        except ValueError:
            return ProbeResult(False, status, ctype, "invalid JSON body", latency)
        return ProbeResult(True, status, ctype, "ok", latency, count)

    def check(self, force: bool = False) -> ProbeResult:
        """Cached auth-aware health probe (30s TTL unless force=True)."""
        with self._lock:
            now = time.monotonic()
            if (
                not force
                and self._cached_probe is not None
                and now - self._cached_at < self.cache_ttl
            ):
                return self._cached_probe
            result = self._probe()
            self._cached_probe = result
            self._cached_at = now
            if result.healthy:
                self._on_success(result.latency_ms)
            else:
                self._on_failure()
            return result

    # ------------------------------------------------------------------
    # Circuit breaker (strict single-trial HALF_OPEN admission)
    # ------------------------------------------------------------------
    def allow_request(self) -> bool:
        with self._lock:
            now = time.monotonic()
            if self.state == CLOSED:
                return True
            if self.state == OPEN and now >= self.next_retry_at:
                self.state = HALF_OPEN
                self._half_open_probe_in_flight = True
                self._half_open_probe_started_at = now
                return True
            if self.state == HALF_OPEN:
                if self._half_open_probe_in_flight:
                    # Safety lease: if a previous trial stalled/timed out without reporting back,
                    # allow a fresh single trial once the lease expires.
                    if now - self._half_open_probe_started_at >= self.half_open_probe_timeout:
                        self._half_open_probe_started_at = now
                        return True
                    return False
                self._half_open_probe_in_flight = True
                self._half_open_probe_started_at = now
                return True
            return False

    def _on_success(self, latency_ms: float) -> None:
        self.consecutive_failures = 0
        self.open_count = 0
        self.state = CLOSED
        self._half_open_probe_in_flight = False
        self._half_open_probe_started_at = 0.0
        self.ema_latency_ms = (
            latency_ms if self.ema_latency_ms is None
            else EMA_OLD_WEIGHT * self.ema_latency_ms + EMA_NEW_WEIGHT * latency_ms
        )

    def _on_failure(self) -> None:
        self.consecutive_failures += 1
        was_half_open = self.state == HALF_OPEN
        self._half_open_probe_in_flight = False
        self._half_open_probe_started_at = 0.0
        if was_half_open or self.consecutive_failures >= self.failures_to_open:
            self.state = OPEN
            self.open_count += 1
            backoff = min(
                self.breaker_base * (2 ** (self.open_count - 1)), self.breaker_cap
            )
            self.next_retry_at = time.monotonic() + backoff

    def record_success(self, latency_ms: float) -> None:
        with self._lock:
            self._on_success(latency_ms)

    def record_failure(self) -> None:
        with self._lock:
            self._on_failure()

    def release_probe(self) -> None:
        """Release an in-flight HALF_OPEN trial slot on cancellation/abort without opening the breaker."""
        with self._lock:
            if self.state == HALF_OPEN and self._half_open_probe_in_flight:
                self._half_open_probe_in_flight = False
                self._half_open_probe_started_at = 0.0

    def snapshot(self) -> Dict:
        with self._lock:
            return {
                "name": self.name,
                "base_url": self.base_url,
                "state": self.state,
                "consecutive_failures": self.consecutive_failures,
                "half_open_probe_in_flight": self._half_open_probe_in_flight,
                "ema_latency_ms": round(self.ema_latency_ms, 1) if self.ema_latency_ms else None,
                "retry_in_s": max(0.0, round(self.next_retry_at - time.monotonic(), 1))
                if self.state == OPEN else 0.0,
            }


class HealthRegistry:
    """Registry of backends — only register ones that actually run."""

    def __init__(self):
        self._backends: Dict[str, BackendHealth] = {}

    def register(self, name: str, base_url: str, **kwargs) -> BackendHealth:
        bh = BackendHealth(name, base_url, **kwargs)
        self._backends[name] = bh
        return bh

    def get(self, name: str) -> Optional[BackendHealth]:
        return self._backends.get(name)

    def allow_request(self, name: str) -> bool:
        bh = self._backends.get(name)
        return bh.allow_request() if bh else False

    def record_success(self, name: str, latency_ms: float) -> None:
        bh = self._backends.get(name)
        if bh:
            bh.record_success(latency_ms)

    def record_failure(self, name: str) -> None:
        bh = self._backends.get(name)
        if bh:
            bh.record_failure()

    def release_probe(self, name: str) -> None:
        bh = self._backends.get(name)
        if bh:
            bh.release_probe()

    def healthy_backends(self, force: bool = False) -> List[BackendHealth]:
        """Probe all backends; return healthy ones sorted by EMA latency."""
        healthy = []
        for bh in self._backends.values():
            if bh.check(force=force).healthy and bh.allow_request():
                healthy.append(bh)
        return sorted(
            healthy,
            key=lambda b: b.ema_latency_ms if b.ema_latency_ms is not None else float("inf"),
        )


def main() -> int:
    """Live self-test against the only running local backend (:8001)."""
    reg = HealthRegistry()
    reg.register("free-gemini", "http://127.0.0.1:8001/v1")
    bh = reg.get("free-gemini")
    result = bh.check(force=True)
    print(f"probe {bh.base_url}/models -> healthy={result.healthy} "
          f"status={result.status_code} ctype={result.content_type!r} "
          f"models={result.model_count} {result.latency_ms:.0f}ms ({result.detail})")
    print("snapshot:", bh.snapshot())
    return 0 if result.healthy else 1


if __name__ == "__main__":
    raise SystemExit(main())