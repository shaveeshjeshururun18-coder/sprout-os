"""Single source of truth for Sprout-OS failover candidate ordering, tiered routing,
and adaptive latency/health backend ranking.

Used directly by Python (`gateway/router.py`) and called via stdin/stdout JSON
by TypeScript (`src/lib/routerEngine.ts` and `src/lib/efficiencyEngine.ts`) so
failover and ranking rules never drift across runtimes.

Stdlib only. Never logs credentials.
"""

from __future__ import annotations

import json
import sys
from typing import Any, Dict, Iterable, List, Mapping, Optional, Sequence, Tuple

FALLBACK_MODEL: Dict[str, str] = {
    "gemini": "mega-flash",
    "fcc": "opencode_zen/nemotron-3.5-lightning-free",
    "kilo": "nvidia/nemotron-3.5-lightning:free",
    "ollama": "qwen3.5:0.8b",
}

ORDER: Tuple[str, ...] = ("gemini", "kilo", "fcc", "ollama")
OLLAMA_MIN_FREE_RAM_GB = 2.0


def select_candidates(
    model: str,
    catalogs: Mapping[str, Iterable[str]],
    enabled: Iterable[str],
    allow_map: Optional[Mapping[str, bool]] = None,
    fallback_models: Optional[Mapping[str, str]] = None,
) -> List[Tuple[str, str]]:
    """Return ordered (backend, model_id) failover candidates."""
    enabled_set = set(enabled)
    catalog_sets = {name: set(models) for name, models in catalogs.items()}
    fallbacks = fallback_models or FALLBACK_MODEL

    owner: Optional[str] = None
    for name in ORDER:
        if model in catalog_sets.get(name, set()):
            owner = name
            break
    resolved_owner = owner or "gemini"
    ordered = [resolved_owner] + [n for n in ORDER if n != resolved_owner]

    out: List[Tuple[str, str]] = []
    for name in ordered:
        if name not in enabled_set:
            continue
        if allow_map is not None and not allow_map.get(name, True):
            continue
        mid = model if (name == resolved_owner or model in catalog_sets.get(name, set())) else fallbacks[name]
        out.append((name, mid))
    return out


def select_tiered_route(
    complexity: str,
    free_ram_gb: float,
    catalogs: Mapping[str, Iterable[str]],
    enabled: Iterable[str],
    allow_map: Optional[Mapping[str, bool]] = None,
    fallback_models: Optional[Mapping[str, str]] = None,
) -> Dict[str, Any]:
    """Select complexity-tiered route with live 2.0 GB free-RAM gate on local Ollama."""
    fallbacks = fallback_models or FALLBACK_MODEL
    ollama_gated = float(free_ram_gb) < OLLAMA_MIN_FREE_RAM_GB

    filtered_enabled = set(enabled)
    if ollama_gated:
        filtered_enabled.discard("ollama")

    preferred_order = (
        ("kilo", "gemini", "fcc", "ollama")
        if complexity == "mechanical"
        else ORDER
    )

    chain: List[List[str]] = []
    for name in preferred_order:
        if name not in filtered_enabled:
            continue
        if allow_map is not None and not allow_map.get(name, True):
            continue
        cat_models = list(catalogs.get(name, ()))
        first_model = cat_models[0] if cat_models else fallbacks[name]
        chosen_model = (
            "gemini-2.5-flash"
            if (complexity == "mechanical" and name == "gemini")
            else first_model
        )
        chain.append([name, chosen_model])

    first = chain[0] if chain else None
    chain_names = " -> ".join(item[0] for item in chain) or "none"
    if complexity == "mechanical":
        reason = f"Mechanical tier prefers lightweight cloud workers ({chain_names})."
    else:
        tier_label = "Deep reasoning" if complexity == "deep" else "Standard"
        reason = f"{tier_label} tier prefers frontier cloud backends first."
    if ollama_gated:
        reason += (
            f" Local Ollama blocked by live RAM guard "
            f"({float(free_ram_gb):.2f} GB free < {OLLAMA_MIN_FREE_RAM_GB:.2f} GB)."
        )

    return {
        "complexity": complexity,
        "selectedBackend": first[0] if first else None,
        "selectedModel": first[1] if first else None,
        "ollamaGatedByRam": ollama_gated,
        "reason": reason,
        "chain": chain,
    }


def rank_backends_adaptively(
    order: Sequence[str],
    backends: Mapping[str, Mapping[str, Any]],
    free_ram_gb: float,
) -> List[Dict[str, Any]]:
    """Score and rank failover backends by health, circuit state, 429 cooldown,
    EMA latency, and the 2.0 GB Ollama free-RAM floor.
    """
    ranked: List[Dict[str, Any]] = []
    free_ram = float(free_ram_gb)

    for index, backend in enumerate(order):
        snap = backends.get(backend)
        base_priority = max(50, 96 - index * 6)
        if not snap:
            ranked.append({
                "backend": backend,
                "score": base_priority - 15,
                "eligible": True,
                "reason": "No telemetry yet; default fallback order",
                "latencyMs": 0,
            })
            continue

        raw_latency = snap.get("ema_latency_ms")
        latency_ms = max(0, int(round(float(raw_latency)))) if raw_latency is not None else 0

        if backend == "ollama" and free_ram < OLLAMA_MIN_FREE_RAM_GB:
            ranked.append({
                "backend": backend,
                "score": 0,
                "eligible": False,
                "reason": f"RAM gate paused ({free_ram:.2f} GB free < {OLLAMA_MIN_FREE_RAM_GB:.1f} GB floor)",
                "latencyMs": latency_ms,
            })
            continue

        cooldown = float(snap.get("cooldown_remaining_s") or 0)
        if cooldown > 0:
            import math
            ranked.append({
                "backend": backend,
                "score": 5,
                "eligible": False,
                "reason": f"429 quota cooldown ({math.ceil(cooldown)}s remaining)",
                "latencyMs": latency_ms,
            })
            continue

        state = str(snap.get("state") or "CLOSED")
        if state == "OPEN":
            ranked.append({
                "backend": backend,
                "score": 10,
                "eligible": False,
                "reason": "Circuit breaker OPEN after consecutive failures",
                "latencyMs": latency_ms,
            })
            continue

        latency_penalty = min(28, int(round(latency_ms / 120.0)))
        failure_penalty = min(30, int(snap.get("consecutive_failures") or 0) * 12)
        half_open_penalty = 12 if state == "HALF_OPEN" else 0
        score = max(15, min(100, base_priority - latency_penalty - failure_penalty - half_open_penalty))

        if state == "HALF_OPEN":
            reason = "Half-open probe ready"
        elif latency_ms > 0:
            reason = f"Healthy ({latency_ms}ms EMA latency)"
        else:
            reason = "Healthy & ready"

        ranked.append({
            "backend": backend,
            "score": score,
            "eligible": True,
            "reason": reason,
            "latencyMs": latency_ms,
        })

    ranked.sort(key=lambda item: item["score"], reverse=True)
    return ranked


def _cli() -> int:
    raw = sys.stdin.read()
    req = json.loads(raw) if raw.strip() else {}
    op = req.get("op")
    if op == "select_candidates":
        res = select_candidates(
            model=str(req.get("model") or ""),
            catalogs=req.get("catalogs") or {},
            enabled=req.get("enabled") or [],
            allow_map=req.get("allowMap"),
        )
        print(json.dumps([[b, m] for b, m in res]))
        return 0
    if op == "select_tiered_route":
        res = select_tiered_route(
            complexity=str(req.get("complexity") or "standard"),
            free_ram_gb=float(req.get("freeRamGb", 0.0)),
            catalogs=req.get("catalogs") or {},
            enabled=req.get("enabled") or [],
            allow_map=req.get("allowMap"),
        )
        print(json.dumps(res))
        return 0
    if op == "rank_backends_adaptively":
        res = rank_backends_adaptively(
            order=req.get("order") or list(ORDER),
            backends=req.get("backends") or {},
            free_ram_gb=float(req.get("freeRamGb", 0.0)),
        )
        print(json.dumps(res))
        return 0
    print(json.dumps({"error": f"Unknown op: {op}"}), file=sys.stderr)
    return 2


if __name__ == "__main__":
    raise SystemExit(_cli())
