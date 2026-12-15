#!/usr/bin/env python3
"""Unified Cloud Storage & Export Sync for Sprout-OS (Stdlib-only, 0 MB idle RAM).

Backends:
  ACTIVE NOW (zero extra signups/keys):
    1. Exports (JSONL for Hugging Face Datasets + SQLite FTS5 drop-in for Turso/D1)
    2. box1:/data/sprout-store/ (16 GB free persistent cloud disk via instabox)
    3. GitHub `data` branch (--push-github-data): race-guarded canonical push.
       Always fetches the remote tip first, builds the snapshot on top of it in a
       temp worktree, and pushes fast-forward-only (NEVER force). Retries once on
       a concurrent-push rejection. All agents/scripts MUST use this path instead
       of hand-rolled worktree/orphan pushes (which caused the 2026-12-15 race).
  READY-TO-ACTIVATE (set env vars / vault:// placeholders; never logs secret values):
    4. Hugging Face Datasets (HF_TOKEN + HF_DATASET_REPO)
    5. Cloudflare R2 (R2_ENDPOINT + R2_BUCKET + R2_ACCESS_KEY_ID + R2_SECRET_ACCESS_KEY)
    6. Turso / Neon / Supabase / D1 (TURSO_DATABASE_URL or DATABASE_URL)
    7. Oracle Cloud Always Free VPS (manual signup at oracle.com/cloud/free/)
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import sqlite3
import subprocess
import tarfile
import tempfile
from datetime import datetime, timezone
from pathlib import Path

SPROUT_DIR = Path(__file__).resolve().parent.parent
DISCOVERY_DIR = SPROUT_DIR / "docs" / "discovery"
EXPORTS_DIR = DISCOVERY_DIR / "exports"
CATALOGUE_PATH = DISCOVERY_DIR / "catalogue.json"
TREE_PATH = DISCOVERY_DIR / "tree.json"
SKILLS_DIR = DISCOVERY_DIR / "skills"
REPORTS_DIR = DISCOVERY_DIR / "reports"
INSTABOX_EXE = Path(r"C:\Users\HP\AppData\Local\Programs\instabox\instabox.exe")


def _sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def build_exports() -> dict:
    EXPORTS_DIR.mkdir(parents=True, exist_ok=True)
    cat = json.loads(CATALOGUE_PATH.read_text(encoding="utf-8")).get("projects", {})
    raw_nodes = json.loads(TREE_PATH.read_text(encoding="utf-8")).get("nodes", [])
    tree_idx = {str(n.get("canonical_id", "")).lower(): n for n in raw_nodes if isinstance(n, dict)}

    # 1. Hugging Face Datasets-ready JSONL (catalogue + skills)
    cat_jsonl = EXPORTS_DIR / "catalogue.jsonl"
    with cat_jsonl.open("w", encoding="utf-8") as out:
        for cid, entry in sorted(cat.items()):
            node = tree_idx.get(str(cid).lower(), {})
            row = {
                "canonical_id": cid,
                "name": entry.get("name", cid),
                "url": entry.get("url", ""),
                "category": entry.get("category", ""),
                "branch": entry.get("branch", ""),
                "integration_type": entry.get("integration_type", ""),
                "score": entry.get("total_score", node.get("total_score", 0)),
                "verdict": node.get("verdict", ""),
                "verdict_reason": node.get("verdict_reason", ""),
                "ram_footprint_mb": entry.get("ram_footprint_mb", 0),
                "license": entry.get("license", "unknown"),
                "notes": entry.get("notes", ""),
            }
            out.write(json.dumps(row, ensure_ascii=False) + "\n")

    skills_jsonl = EXPORTS_DIR / "skills.jsonl"
    skill_rows = []
    if SKILLS_DIR.is_dir():
        with skills_jsonl.open("w", encoding="utf-8") as out:
            for sdir in sorted(SKILLS_DIR.iterdir()):
                smd = sdir / "SKILL.md"
                if sdir.is_dir() and smd.is_file():
                    content = smd.read_text(encoding="utf-8", errors="replace")
                    srow = {"slug": sdir.name, "sha256": _sha256_file(smd), "content": content}
                    skill_rows.append(srow)
                    out.write(json.dumps(srow, ensure_ascii=False) + "\n")

    # 2. Searchable SQLite FTS5 DB (drop-in schema for Turso libSQL / Cloudflare D1)
    db_path = EXPORTS_DIR / "sprout_catalog.sqlite"
    if db_path.exists():
        db_path.unlink()
    conn = sqlite3.connect(str(db_path))
    try:
        conn.execute(
            """
            CREATE TABLE projects (
                canonical_id TEXT PRIMARY KEY,
                name TEXT, url TEXT, category TEXT, branch TEXT,
                integration_type TEXT, score INTEGER, verdict TEXT,
                ram_footprint_mb INTEGER, license TEXT, notes TEXT
            )
            """
        )
        conn.execute(
            "CREATE VIRTUAL TABLE projects_fts USING fts5(canonical_id, name, category, verdict, notes)"
        )
        conn.execute("CREATE TABLE skills (slug TEXT PRIMARY KEY, sha256 TEXT, content TEXT)")
        conn.execute("CREATE VIRTUAL TABLE skills_fts USING fts5(slug, content)")

        for cid, entry in sorted(cat.items()):
            node = tree_idx.get(str(cid).lower(), {})
            vals = (
                cid,
                str(entry.get("name", cid)),
                str(entry.get("url", "")),
                str(entry.get("category", "")),
                str(entry.get("branch", "")),
                str(entry.get("integration_type", "")),
                int(entry.get("total_score") or node.get("total_score") or 0),
                str(node.get("verdict", "")),
                int(entry.get("ram_footprint_mb") or 0),
                str(entry.get("license", "unknown")),
                str(entry.get("notes", "")),
            )
            conn.execute("INSERT INTO projects VALUES (?,?,?,?,?,?,?,?,?,?,?)", vals)
            conn.execute(
                "INSERT INTO projects_fts VALUES (?,?,?,?,?)",
                (vals[0], vals[1], vals[3], vals[7], vals[10]),
            )

        for sr in skill_rows:
            conn.execute("INSERT INTO skills VALUES (?,?,?)", (sr["slug"], sr["sha256"], sr["content"]))
            conn.execute("INSERT INTO skills_fts VALUES (?,?)", (sr["slug"], sr["content"]))
        conn.commit()
    finally:
        conn.close()

    # 3. Tar.gz snapshot for box1 / R2 / cold backups
    tar_path = EXPORTS_DIR / "sprout_discovery_snapshot.tar.gz"
    include_items = [
        "catalogue.json", "tree.json", "TREE.md", "watchlist.json",
        "gap_queue.json", "usage_ledger.json", "hw_badges.json", "last_harvest.json",
        "skills", "reports", "receipts",
    ]
    with tarfile.open(tar_path, "w:gz") as tf:
        for item in include_items:
            p = DISCOVERY_DIR / item
            if p.exists():
                tf.add(p, arcname=item)
        tf.add(cat_jsonl, arcname="exports/catalogue.jsonl")
        tf.add(skills_jsonl, arcname="exports/skills.jsonl")
        tf.add(db_path, arcname="exports/sprout_catalog.sqlite")

    manifest = {
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "projects_count": len(cat),
        "skills_count": len(skill_rows),
        "artifacts": {
            p.name: {"bytes": p.stat().st_size, "sha256": _sha256_file(p)}
            for p in (cat_jsonl, skills_jsonl, db_path, tar_path)
        },
    }
    (EXPORTS_DIR / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    return manifest


def sync_to_box1() -> dict:
    if not INSTABOX_EXE.is_file():
        return {"ok": False, "error": "instabox.exe not found"}
    tar_path = EXPORTS_DIR / "sprout_discovery_snapshot.tar.gz"
    if not tar_path.is_file():
        build_exports()
    local_sha = _sha256_file(tar_path)
    # Check upload subcommand; fall back to streaming over stdin safely
    cmd = [
        str(INSTABOX_EXE), "exec", "--stdin", "box1", "--",
        "mkdir -p /data/sprout-store && cat > /data/sprout-store/sprout_discovery_snapshot.tar.gz && sha256sum /data/sprout-store/sprout_discovery_snapshot.tar.gz && ls -lh /data/sprout-store/sprout_discovery_snapshot.tar.gz",
    ]
    with tar_path.open("rb") as f:
        proc = subprocess.run(cmd, stdin=f, capture_output=True, timeout=60)
    out = proc.stdout.decode("utf-8", errors="replace").strip()
    matched = local_sha in out
    return {
        "ok": proc.returncode == 0 and matched,
        "local_sha256": local_sha,
        "sha_verified_on_box1": matched,
        "remote_output": out,
        "stderr": proc.stderr.decode("utf-8", errors="replace").strip()[:300],
    }


def _git(args: list[str], cwd: Path) -> subprocess.CompletedProcess:
    return subprocess.run(
        ["git", *args], cwd=str(cwd), capture_output=True, timeout=120,
    )


def push_github_data() -> dict:
    """Race-guarded push of skills + exports to the GitHub `data` branch.

    Guard rules: fetch remote tip first; build on top of it; fast-forward-only
    push (never --force); one retry if a concurrent writer advanced the tip.
    """
    manifest = json.loads((EXPORTS_DIR / "manifest.json").read_text(encoding="utf-8"))
    n_proj, n_skill = manifest["projects_count"], manifest["skills_count"]
    result: dict = {"ok": False, "fast_forward_only": True, "attempts": 0}

    for attempt in (1, 2):
        result["attempts"] = attempt
        fetch = _git(["fetch", "origin", "data"], SPROUT_DIR)
        if fetch.returncode != 0:
            result["error"] = "fetch origin data failed: " + fetch.stderr.decode("utf-8", errors="replace").strip()[:300]
            return result
        tip = _git(["rev-parse", "FETCH_HEAD"], SPROUT_DIR).stdout.decode().strip()
        result["remote_tip_before"] = tip

        parent = Path(tempfile.mkdtemp(prefix="sprout-data-guard-"))
        wt = parent / "wt"
        add = _git(["worktree", "add", "--detach", str(wt), tip], SPROUT_DIR)
        if add.returncode != 0:
            result["error"] = "worktree add failed: " + add.stderr.decode("utf-8", errors="replace").strip()[:300]
            parent.rmdir()
            return result
        try:
            # Copy current skills + exports onto the remote tip (branch layout: skills/, exports/)
            for sdir in sorted(SKILLS_DIR.iterdir()):
                smd = sdir / "SKILL.md"
                if sdir.is_dir() and smd.is_file():
                    dst = wt / "skills" / sdir.name
                    dst.mkdir(parents=True, exist_ok=True)
                    dst.joinpath("SKILL.md").write_bytes(smd.read_bytes())
            (wt / "exports").mkdir(parents=True, exist_ok=True)
            for name in ("catalogue.jsonl", "skills.jsonl", "manifest.json"):
                src = EXPORTS_DIR / name
                if src.is_file():
                    (wt / "exports" / name).write_bytes(src.read_bytes())

            _git(["add", "-A"], wt)
            if _git(["diff", "--staged", "--quiet"], wt).returncode == 0:
                result.update(ok=True, changed=False, note="data branch already matches local; nothing to push")
                return result
            msg = f"data(sprout): guarded snapshot {n_proj} projects, {n_skill} skills (fast-forward, no force)"
            commit = _git(["commit", "-m", msg], wt)
            if commit.returncode != 0:
                result["error"] = "commit failed: " + commit.stderr.decode("utf-8", errors="replace").strip()[:300]
                return result
            pushed_sha = _git(["rev-parse", "HEAD"], wt).stdout.decode().strip()

            push = _git(["push", "origin", "HEAD:refs/heads/data"], wt)
            if push.returncode == 0:
                result.update(ok=True, changed=True, pushed_commit=pushed_sha)
                return result
            err = push.stderr.decode("utf-8", errors="replace")
            result["push_stderr"] = err.strip()[:300]
            if attempt == 1 and ("non-fast-forward" in err or "fetch first" in err or "rejected" in err):
                result["note"] = "concurrent push detected; rebuilding on the new remote tip (retry 1/1)"
                continue  # finally-block removes the worktree, then retry on fresh tip
            result["error"] = "push rejected (will NOT force): " + err.strip()[:300]
            return result
        finally:
            _git(["worktree", "remove", "--force", str(wt)], SPROUT_DIR)
            try:
                parent.rmdir()
            except OSError:
                pass
    return result


def backend_readiness() -> dict:
    return {
        "github_main": {"status": "ACTIVE", "note": "Code + workflows + 86 SKILL.md + JSON catalogue"},
        "github_data_branch": {"status": "READY", "note": "Data-only branch; push ONLY via --push-github-data (fetch-first, fast-forward-only, never force)"},
        "github_pages_atlas": {"status": "ACTIVE", "note": "publish-atlas.yml static $0 hosting"},
        "box1_persistent_16gb": {"status": "ACTIVE" if INSTABOX_EXE.is_file() else "MISSING", "path": "box1:/data/sprout-store/"},
        "sqlite_fts5_local_turso_d1": {"status": "ACTIVE", "path": str(EXPORTS_DIR / "sprout_catalog.sqlite")},
        "huggingface_datasets": {
            "status": "CONFIGURED" if (os.environ.get("HF_TOKEN") and os.environ.get("HF_DATASET_REPO")) else "NEEDS_ENV_KEY",
            "required_env": ["HF_TOKEN", "HF_DATASET_REPO"],
            "ready_export": str(EXPORTS_DIR / "catalogue.jsonl"),
        },
        "cloudflare_r2": {
            "status": "CONFIGURED" if all(os.environ.get(k) for k in ("R2_ENDPOINT", "R2_BUCKET", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY")) else "NEEDS_ENV_KEY",
            "required_env": ["R2_ENDPOINT", "R2_BUCKET", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY"],
            "ready_archive": str(EXPORTS_DIR / "sprout_discovery_snapshot.tar.gz"),
        },
        "turso_neon_supabase": {
            "status": "CONFIGURED" if (os.environ.get("TURSO_DATABASE_URL") or os.environ.get("DATABASE_URL")) else "NEEDS_ENV_KEY",
            "required_env": ["TURSO_DATABASE_URL OR DATABASE_URL"],
            "ready_schema_db": str(EXPORTS_DIR / "sprout_catalog.sqlite"),
        },
        "oracle_always_free_vps": {
            "status": "MANUAL_SIGNUP_REQUIRED",
            "url": "https://www.oracle.com/cloud/free/",
            "note": "Requires user identity and card verification; never automated.",
        },
    }


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="Sprout-OS Unified Cloud Storage & Export Sync")
    ap.add_argument("--export-only", action="store_true")
    ap.add_argument("--sync-box1", action="store_true")
    ap.add_argument("--push-github-data", action="store_true",
                    help="Race-guarded fast-forward-only push of skills+exports to the GitHub data branch")
    ap.add_argument("--status", action="store_true")
    args = ap.parse_args(argv)

    out: dict = {"backends": backend_readiness()}
    if not args.status:
        out["exports"] = build_exports()
    if args.sync_box1:
        out["box1_sync"] = sync_to_box1()
    if args.push_github_data:
        out["github_data_push"] = push_github_data()
    print(json.dumps(out, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
