#!/usr/bin/env python3
"""Zero-RAM Auto-Graft Compiler for Sprout-OS.

Converts safe AUTO_GRAFT entries in docs/discovery/tree.json into validated,
pure-Markdown reference SKILL.md files (0 MB idle RAM, never executes code,
validates every skill via capability_tree.validate_skill_tree, and writes a
SHA-256 receipt under docs/discovery/receipts/).
"""

from __future__ import annotations

import argparse
import hashlib
import json
import re
import shutil
import sys
from datetime import datetime, timezone
from pathlib import Path

SPROUT_DIR = Path(__file__).resolve().parent.parent
DISCOVERY_DIR = SPROUT_DIR / "docs" / "discovery"
TREE_PATH = DISCOVERY_DIR / "tree.json"
SKILLS_DIR = DISCOVERY_DIR / "skills"
RECEIPTS_DIR = DISCOVERY_DIR / "receipts"
ANTIGRAVITY_SKILLS = Path(r"C:\Users\HP\.gemini\config\skills")

sys.path.insert(0, str(DISCOVERY_DIR / "scripts"))
import capability_tree as ct  # type: ignore


def _slugify(cid: str, name: str) -> str:
    raw = (name or cid).split("/")[-1].lower()
    slug = re.sub(r"[^a-z0-9]+", "-", raw).strip("-")[:48]
    return slug or "sprout-tool"


def _clean_text(s: str, max_len: int = 220) -> str:
    # Strip control chars and prevent accidental injection patterns in generated SKILL.md
    s = re.sub(r"[\r\n\t]+", " ", str(s or "")).strip()
    s = s.replace("`", "").replace("$", "")
    return s[:max_len]


def build_skill_md(node: dict, slug: str) -> str:
    name = _clean_text(node.get("name") or node.get("canonical_id") or slug, 80)
    url = _clean_text(node.get("url") or "", 200)
    itype = _clean_text(node.get("integration_type") or "skill", 40)
    lic = _clean_text(node.get("license") or "unknown", 40)
    branch = _clean_text(node.get("branch") or "general", 40)
    reason = _clean_text(node.get("verdict_reason") or "Passed zero-RAM hardware gate.", 180)
    desc = f"Guarded zero-RAM skill reference for {name}."
    return (
        "---\n"
        f"name: sprout/{slug}\n"
        f"description: {json.dumps(desc, ensure_ascii=False)}\n"
        "---\n\n"
        f"# {name}\n\n"
        f"- **Source:** {url}\n"
        f"- **Type:** {itype} | **Branch:** {branch} | **License:** {lic}\n"
        f"- **Hardware Gate:** {reason}\n\n"
        "## Safe Usage Protocol\n"
        "- Zero idle RAM reference card (do not install daemons or run remote scripts blindly).\n"
        "- Inspect README, permissions, and license statically before running code.\n"
        "- Keep any API keys behind vault:// placeholders.\n"
    )


def compile_auto_grafts(limit: int = 50, sync_host: bool = False, dry_run: bool = False) -> dict:
    tree = json.loads(TREE_PATH.read_text(encoding="utf-8"))
    nodes = tree.get("nodes", [])
    candidates = [
        n for n in nodes
        if n.get("verdict") == "AUTO_GRAFT"
        and n.get("integration_type") in ("skill", "cli_wrapper", "remote_mcp")
        and str(n.get("url", "")).startswith("https://")
    ]
    candidates.sort(key=lambda x: -(x.get("total_score") or 0))

    created, skipped_exists, rejected, synced = [], [], [], []
    for node in candidates[:limit]:
        slug = _slugify(node.get("canonical_id", ""), node.get("name", ""))
        target_dir = SKILLS_DIR / slug
        if target_dir.exists():
            skipped_exists.append(slug)
            continue
        md = build_skill_md(node, slug)
        if dry_run:
            created.append({"slug": slug, "name": node.get("name"), "url": node.get("url")})
            continue
        target_dir.mkdir(parents=True, exist_ok=True)
        skill_file = target_dir / "SKILL.md"
        skill_file.write_text(md, encoding="utf-8")
        errs = ct.validate_skill_tree(target_dir)
        if errs:
            shutil.rmtree(target_dir)
            rejected.append({"slug": slug, "errors": errs})
            continue
        digest = hashlib.sha256(md.encode("utf-8")).hexdigest()
        created.append({"slug": slug, "name": node.get("name"), "sha256": digest[:16]})
        if sync_host and ANTIGRAVITY_SKILLS.is_dir():
            host_dir = ANTIGRAVITY_SKILLS / slug
            if not host_dir.exists():
                shutil.copytree(target_dir, host_dir)
                synced.append(slug)

    receipt_path = None
    if not dry_run and created:
        RECEIPTS_DIR.mkdir(parents=True, exist_ok=True)
        ts = datetime.now(timezone.utc).strftime("%Y%m%d-%H%M%S")
        rpath = RECEIPTS_DIR / f"auto_graft_compile_{ts}.json"
        rpath.write_text(
            json.dumps(
                {
                    "timestamp": datetime.now(timezone.utc).isoformat(),
                    "created": created,
                    "synced_to_antigravity": synced,
                    "rejected": rejected,
                },
                indent=2,
            )
            + "\n",
            encoding="utf-8",
        )
        receipt_path = str(rpath)

    return {
        "auto_graft_candidates": len(candidates),
        "created_count": len(created),
        "skipped_existing": len(skipped_exists),
        "rejected_count": len(rejected),
        "synced_to_host": len(synced),
        "created": created,
        "rejected": rejected,
        "receipt": receipt_path,
        "dry_run": dry_run,
    }


def main(argv: list[str]) -> int:
    ap = argparse.ArgumentParser(description="Compile safe AUTO_GRAFT entries into validated 0-RAM SKILL.md cards")
    ap.add_argument("--limit", type=int, default=50)
    ap.add_argument("--sync-host", action="store_true", help="Also copy validated skills into Antigravity")
    ap.add_argument("--dry-run", action="store_true")
    args = ap.parse_args(argv[1:])
    print(json.dumps(compile_auto_grafts(limit=args.limit, sync_host=args.sync_host, dry_run=args.dry_run), indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv))
