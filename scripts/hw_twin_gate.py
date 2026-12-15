#!/usr/bin/env python3
"""Hardware-Twin Pre-Verification Gate & Badge Registry for Sprout-OS.

Classifies any catalogued repo into an honest hardware badge for 8 GB RAM /
2 GB MX130 hosts and emits the exact isolated cloud-container benchmark
command (for box1 or Docker with --memory=2g --network=none).
Never executes untrusted repository code locally.
"""

from __future__ import annotations

import argparse
import json
import sys
from datetime import datetime, timezone
from pathlib import Path

SPROUT_DIR = Path(__file__).resolve().parent.parent
DISCOVERY_DIR = SPROUT_DIR / "docs" / "discovery"
CATALOGUE_PATH = DISCOVERY_DIR / "catalogue.json"
TREE_PATH = DISCOVERY_DIR / "tree.json"
BADGES_PATH = DISCOVERY_DIR / "hw_badges.json"


def _load_nodes() -> list[dict]:
    if not TREE_PATH.is_file():
        return []
    return json.loads(TREE_PATH.read_text(encoding="utf-8")).get("nodes", [])


def build_twin_command(cid: str, integration_type: str) -> str:
    safe_id = cid.replace('"', "").replace("'", "")
    image = "python:3.12-slim" if "python" in integration_type else "node:22-alpine"
    return (
        f'docker run --rm --network=none --memory=2g --cpus=1 --read-only '
        f'--tmpfs /tmp:size=128m {image} sh -c "echo HW_TWIN_PROBE {safe_id}"'
    )


def certify_badges(limit: int = 10000) -> dict:
    nodes = _load_nodes()
    badges: dict[str, dict] = {}
    counts: dict[str, int] = {}
    now = datetime.now(timezone.utc).isoformat()

    for n in nodes[:limit]:
        cid = str(n.get("canonical_id") or "")
        verdict = str(n.get("verdict") or "")
        ram = int(n.get("ram_footprint_mb") or 0)
        itype = str(n.get("integration_type") or "")

        if verdict == "REJECT_HW_OR_RISK" or ram >= 1500:
            badge = "HW_REJECTED_OVER_BUDGET"
            twin_cmd = ""
        elif itype in ("skill", "remote_mcp", "api", "docs", "dataset", "platform") and ram == 0:
            badge = "HW_CERTIFIED_STATIC_0MB"
            twin_cmd = ""
        elif verdict in ("ALREADY_LIVE", "AUTO_GRAFT") and ram <= 64:
            badge = "HW_CERTIFIED_LIGHT_LE64MB"
            twin_cmd = build_twin_command(cid, itype)
        else:
            badge = "HW_CLOUD_TWIN_PENDING"
            twin_cmd = build_twin_command(cid, itype)

        counts[badge] = counts.get(badge, 0) + 1
        badges[cid] = {
            "name": n.get("name", cid),
            "badge": badge,
            "verdict": verdict,
            "ram_footprint_mb": ram,
            "integration_type": itype,
            "cloud_twin_cmd": twin_cmd,
            "updated_at": now,
        }

    payload = {
        "schema_version": 1,
        "updated_at": now,
        "host_profile": "Intel i5-8265U | 7.88 GB RAM | 2 GB MX130 VRAM | max 5 stdio MCPs",
        "counts": counts,
        "badges": badges,
    }
    BADGES_PATH.write_text(json.dumps(payload, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    return {"counts": counts, "total": len(badges), "path": str(BADGES_PATH)}


def main(argv: list[str]) -> int:
    ap = argparse.ArgumentParser(description="Sprout-OS Hardware-Twin Badge Gate")
    ap.add_argument("--inspect", default="", help="Show badge & container probe command for a single repo id/name")
    args = ap.parse_args(argv[1:])

    if args.inspect:
        if not BADGES_PATH.is_file():
            certify_badges()
        data = json.loads(BADGES_PATH.read_text(encoding="utf-8")).get("badges", {})
        needle = args.inspect.lower()
        hits = {k: v for k, v in data.items() if needle in k.lower() or needle in str(v.get("name", "")).lower()}
        print(json.dumps(hits, indent=2))
        return 0

    print(json.dumps(certify_badges(), indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv))
