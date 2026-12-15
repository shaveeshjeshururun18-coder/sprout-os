#!/usr/bin/env python3
"""Delta-Only Cloud Sync for Sprout-OS Unbounded Firehose (Zero secret logging).

1. --pull-box1:      Pulls live status.json & hot_candidates.jsonl from box1:/data/sprout-firehose/
2. --push-hf-shards: Uploads ONLY new/changed .jsonl.gz shards to Hugging Face Datasets
                     (`{username}/sprout-os-firehose` by default, keeping curated catalogue separate)
3. --push-turso-hot: Incrementally pushes ONLY HOT repos where updated_seq > last_turso_seq,
                     enforcing a hard --max-turso-rows free-tier safety guard.
"""

from __future__ import annotations

import argparse
import base64
import hashlib
import json
import os
import sqlite3
import subprocess
import urllib.error
import urllib.request
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

SPROUT_DIR = Path(__file__).resolve().parent.parent
ENV_LOCAL = SPROUT_DIR / ".env.local"
DEFAULT_STORE_DIR = SPROUT_DIR / "docs" / "discovery" / "firehose"
INSTABOX_EXE = Path(r"C:\Users\HP\AppData\Local\Programs\instabox\instabox.exe")
UA = "sprout-os-firehose-cloud-sync/1.0"


def load_env() -> dict[str, str]:
    env: dict[str, str] = {}
    if ENV_LOCAL.is_file():
        for raw in ENV_LOCAL.read_text(encoding="utf-8-sig").splitlines():
            line = raw.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            k, v = line.split("=", 1)
            env[k.strip().lstrip("\ufeff")] = v.strip().strip('"').strip("'")
    for k, v in os.environ.items():
        if v and k not in env:
            env[k] = v
    return env


def _sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def _http_json(url: str, method: str = "GET", headers: dict | None = None, body: Any = None, timeout: float = 30.0) -> tuple[int, Any]:
    h = {"User-Agent": UA}
    if headers:
        h.update(headers)
    data = None
    if body is not None:
        data = json.dumps(body).encode("utf-8")
        h.setdefault("Content-Type", "application/json")
    req = urllib.request.Request(url, data=data, headers=h, method=method)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            raw = r.read().decode("utf-8", errors="replace")
            try:
                return r.status, json.loads(raw)
            except Exception:
                return r.status, raw
    except urllib.error.HTTPError as e:
        raw = e.read().decode("utf-8", errors="replace")
        try:
            return e.code, json.loads(raw)
        except Exception:
            return e.code, raw[:240]
    except Exception as e:
        return 0, f"{type(e).__name__}: {e}"


def pull_box1(store_dir: Path) -> dict[str, Any]:
    if not INSTABOX_EXE.is_file():
        return {"ok": False, "error": "instabox.exe not found"}
    store_dir.mkdir(parents=True, exist_ok=True)
    remote_dir = store_dir / "box1_mirror"
    remote_dir.mkdir(parents=True, exist_ok=True)
    results: dict[str, Any] = {}
    for fname in ("status.json", "hot_candidates.jsonl"):
        cmd = [
            str(INSTABOX_EXE), "exec", "box1", "--",
            "sh", "-c", f"test -f /data/sprout-firehose/{fname} && cat /data/sprout-firehose/{fname}",
        ]
        proc = subprocess.run(cmd, capture_output=True, timeout=45)
        if proc.returncode == 0 and proc.stdout:
            dest = remote_dir / fname
            dest.write_bytes(proc.stdout)
            if fname == "status.json":
                (store_dir / fname).write_bytes(proc.stdout)
            results[fname] = {"ok": True, "bytes": len(proc.stdout)}
        else:
            results[fname] = {"ok": False, "rc": proc.returncode, "stderr": proc.stderr.decode("utf-8", errors="replace")[:160]}
    # Mirror compressed .jsonl.gz shards via ASCII-safe base64 tar (0 secrets on box1)
    tar_cmd = [
        str(INSTABOX_EXE), "exec", "box1", "--",
        "sh", "-c", "test -d /data/sprout-firehose/shards && tar -C /data/sprout-firehose -cf - shards | base64 -w 0",
    ]
    tproc = subprocess.run(tar_cmd, capture_output=True, timeout=60)
    if tproc.returncode == 0 and tproc.stdout:
        import io as _io, tarfile as _tf
        raw_tar = base64.b64decode(b"".join(tproc.stdout.split()))
        with _tf.open(fileobj=_io.BytesIO(raw_tar), mode="r:") as tf:
            members = [m for m in tf.getmembers() if m.isfile() and m.name.startswith("shards/") and ".." not in m.name]
            tf.extractall(path=store_dir, members=members, filter="data")
            results["shards_tar"] = {"ok": True, "files": len(members), "bytes": len(raw_tar)}
    else:
        results["shards_tar"] = {"ok": False, "rc": tproc.returncode, "stderr": tproc.stderr.decode("utf-8", errors="replace")[:160]}
    status_path = remote_dir / "status.json"
    summary = {}
    if status_path.is_file():
        try:
            st = json.loads(status_path.read_text(encoding="utf-8"))
            summary = {
                "total_repos": st.get("total_repos"),
                "by_tier": st.get("by_tier"),
                "db_mb": st.get("db_mb"),
                "shard_count": st.get("shard_count"),
                "shard_mb": st.get("shard_mb"),
                "generated_at": st.get("generated_at"),
            }
        except Exception:
            pass
    return {"ok": all(v.get("ok") for v in results.values()), "files": results, "box1_summary": summary}


def _load_sync_state(store_dir: Path) -> dict[str, Any]:
    p = store_dir / "sync_state.json"
    if not p.is_file():
        return {"hf_uploaded_shards": {}, "turso_last_seq": 0}
    try:
        return json.loads(p.read_text(encoding="utf-8"))
    except Exception:
        return {"hf_uploaded_shards": {}, "turso_last_seq": 0}


def _save_sync_state(store_dir: Path, state: dict[str, Any]) -> None:
    state["updated_at"] = datetime.now(timezone.utc).isoformat()
    (store_dir / "sync_state.json").write_text(json.dumps(state, indent=2) + "\n", encoding="utf-8")


def push_hf_shards(store_dir: Path, env: dict[str, str], max_shards_per_run: int = 20) -> dict[str, Any]:
    token = env.get("HF_TOKEN", "")
    if not token:
        return {"ok": False, "error": "Missing HF_TOKEN"}
    shards_dir = store_dir / "shards"
    if not shards_dir.is_dir():
        return {"ok": True, "uploaded": 0, "note": "no shards directory yet"}

    headers = {"Authorization": f"Bearer {token}"}
    st, who = _http_json("https://huggingface.co/api/whoami-v2", headers=headers)
    if st != 200 or not isinstance(who, dict):
        return {"ok": False, "stage": "whoami", "status": st}
    username = who.get("name") or ""
    repo_id = env.get("HF_FIREHOSE_REPO") or f"{username}/sprout-os-firehose"

    cst, cres = _http_json(
        "https://huggingface.co/api/repos/create",
        method="POST",
        headers=headers,
        body={"type": "dataset", "name": repo_id.split("/")[-1], "private": False},
    )
    if cst not in (200, 201, 409):
        return {"ok": False, "stage": "create_repo", "repo": repo_id, "status": cst, "detail": str(cres)[:200]}

    state = _load_sync_state(store_dir)
    uploaded_map: dict[str, str] = state.setdefault("hf_uploaded_shards", {})

    pending: list[tuple[str, Path, str]] = []
    for p in sorted(shards_dir.rglob("*.jsonl.gz")):
        rel = p.relative_to(shards_dir).as_posix()
        sha = _sha256_file(p)
        if uploaded_map.get(rel) == sha:
            continue
        pending.append((rel, p, sha))
        if len(pending) >= max_shards_per_run:
            break

    status_file = store_dir / "status.json"
    if not pending and not status_file.is_file():
        return {"ok": True, "repo": repo_id, "uploaded": 0, "note": "all shards up to date"}

    ndjson_lines = [json.dumps({"key": "header", "value": {"summary": f"Sprout-OS firehose delta sync ({len(pending)} shards)"}})]
    if not uploaded_map:
        readme = (
            "---\nlicense: apache-2.0\n---\n\n"
            "# Sprout-OS Unbounded Firehose Lake\n\n"
            "Append-only gzipped JSONL metadata shards (`shards/YYYY-MM-DD/<source>.jsonl.gz`) "
            "collected by Sprout-OS zero-key streaming harvester (no untrusted code executed).\n"
        ).encode("utf-8")
        ndjson_lines.append(json.dumps({
            "key": "file",
            "value": {"path": "README.md", "encoding": "base64", "content": base64.b64encode(readme).decode("ascii")},
        }))
    import gzip as _gzip
    for rel, p, _ in pending:
        # Decompress .jsonl.gz -> UTF-8 .jsonl so HF NDJSON commit accepts text (no binary Xet rejection)
        raw_text = _gzip.decompress(p.read_bytes())
        hf_path = f"shards/{rel[:-3]}" if rel.endswith(".gz") else f"shards/{rel}"
        ndjson_lines.append(json.dumps({
            "key": "file",
            "value": {"path": hf_path, "encoding": "base64", "content": base64.b64encode(raw_text).decode("ascii")},
        }))
    if status_file.is_file():
        ndjson_lines.append(json.dumps({
            "key": "file",
            "value": {"path": "status.json", "encoding": "base64", "content": base64.b64encode(status_file.read_bytes()).decode("ascii")},
        }))

    req = urllib.request.Request(
        f"https://huggingface.co/api/datasets/{repo_id}/commit/main",
        data=("\n".join(ndjson_lines) + "\n").encode("utf-8"),
        headers={"Authorization": f"Bearer {token}", "Content-Type": "application/x-ndjson", "User-Agent": UA},
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=60.0) as r:
            resp = json.loads(r.read().decode("utf-8", errors="replace"))
        for rel, _, sha in pending:
            uploaded_map[rel] = sha
        _save_sync_state(store_dir, state)
        return {"ok": True, "repo_url": f"https://huggingface.co/datasets/{repo_id}", "uploaded_shards": len(pending), "commit_url": resp.get("commitUrl", "")}
    except urllib.error.HTTPError as e:
        return {"ok": False, "stage": "commit", "status": e.code, "detail": e.read().decode("utf-8", errors="replace")[:200]}
    except Exception as e:
        return {"ok": False, "stage": "commit", "error": f"{type(e).__name__}: {e}"}


def _turso_arg(val: Any) -> dict[str, Any]:
    if val is None:
        return {"type": "null"}
    if isinstance(val, int):
        return {"type": "integer", "value": str(val)}
    return {"type": "text", "value": str(val)}


def push_turso_hot_delta(store_dir: Path, env: dict[str, str], max_rows: int = 50000, batch_limit: int = 500) -> dict[str, Any]:
    db_url = env.get("TURSO_DATABASE_URL", "")
    token = env.get("TURSO_AUTH_TOKEN", "")
    db_path = store_dir / "firehose.sqlite"
    hot_mirror = store_dir / "box1_mirror" / "hot_candidates.jsonl"
    if not db_url or not token:
        return {"ok": False, "error": "Missing TURSO_DATABASE_URL or TURSO_AUTH_TOKEN"}
    if not db_path.is_file() and not hot_mirror.is_file():
        return {"ok": False, "error": "Neither firehose.sqlite nor box1_mirror/hot_candidates.jsonl found"}

    state = _load_sync_state(store_dir)
    last_seq = int(state.get("turso_last_seq", 0))
    http_url = db_url.replace("libsql://", "https://").rstrip("/") + "/v2/pipeline"
    headers = {"Authorization": f"Bearer {token}"}

    def exec_batch(stmts: list[dict]) -> tuple[int, Any]:
        return _http_json(http_url, method="POST", headers=headers, body={"requests": [{"type": "execute", "stmt": s} for s in stmts] + [{"type": "close"}]}, timeout=45.0)

    ddl = [
        {"sql": "CREATE TABLE IF NOT EXISTS firehose_hot (canonical_id TEXT PRIMARY KEY, name TEXT, url TEXT, source TEXT, category TEXT, score INTEGER, license TEXT, pushed_at TEXT, description TEXT, updated_seq INTEGER)"},
        {"sql": "SELECT COUNT(*) FROM firehose_hot"},
    ]
    st, res = exec_batch(ddl)
    if st != 200 or not isinstance(res, dict):
        return {"ok": False, "stage": "ddl", "status": st}
    try:
        current_count = int(res["results"][1]["response"]["result"]["rows"][0][0]["value"])
    except Exception:
        current_count = 0
    if current_count >= max_rows:
        return {"ok": True, "skipped": True, "reason": f"turso_hot reached safety cap {current_count}/{max_rows}"}

    cap = min(batch_limit, max_rows - current_count)
    if db_path.is_file():
        conn = sqlite3.connect(str(db_path))
        conn.row_factory = sqlite3.Row
        try:
            rows = [dict(r) for r in conn.execute(
                "SELECT * FROM repos WHERE quality_tier='HOT' AND updated_seq > ? ORDER BY updated_seq ASC LIMIT ?",
                (last_seq, cap),
            ).fetchall()]
        finally:
            conn.close()
    else:
        parsed = [json.loads(ln) for ln in hot_mirror.read_text(encoding="utf-8").splitlines() if ln.strip()]
        rows = sorted([r for r in parsed if int(r.get("updated_seq") or 0) > last_seq], key=lambda x: int(x.get("updated_seq") or 0))[:cap]

    if not rows:
        return {"ok": True, "pushed": 0, "turso_last_seq": last_seq, "current_count": current_count}

    pushed = 0
    new_seq = last_seq
    for i in range(0, len(rows), 60):
        chunk = rows[i:i + 60]
        stmts = [
            {
                "sql": "INSERT OR REPLACE INTO firehose_hot VALUES (?,?,?,?,?,?,?,?,?,?)",
                "args": [
                    _turso_arg(r["canonical_id"]), _turso_arg(r["name"]), _turso_arg(r["url"]),
                    _turso_arg(r["source"]), _turso_arg(r["category"]), _turso_arg(int(r["score"])),
                    _turso_arg(r["license"]), _turso_arg(r["pushed_at"]),
                    _turso_arg(str(r["description"] or "")[:360]), _turso_arg(int(r["updated_seq"])),
                ],
            }
            for r in chunk
        ]
        st, _ = exec_batch(stmts)
        if st != 200:
            return {"ok": False, "stage": f"batch_{i}", "status": st, "pushed_before_err": pushed}
        pushed += len(chunk)
        new_seq = max(new_seq, max(int(r["updated_seq"]) for r in chunk))

    state["turso_last_seq"] = new_seq
    _save_sync_state(store_dir, state)
    return {"ok": True, "pushed": pushed, "turso_last_seq": new_seq, "previous_count": current_count}


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="Sprout-OS Firehose Delta Cloud Sync")
    ap.add_argument("--store-dir", default=str(DEFAULT_STORE_DIR))
    ap.add_argument("--pull-box1", action="store_true")
    ap.add_argument("--push-hf-shards", action="store_true")
    ap.add_argument("--push-turso-hot", action="store_true")
    ap.add_argument("--max-shards", type=int, default=20)
    ap.add_argument("--max-turso-rows", type=int, default=50000)
    args = ap.parse_args(argv)

    store_dir = Path(args.store_dir)
    env = load_env()
    out: dict[str, Any] = {}
    if args.pull_box1:
        out["box1_pull"] = pull_box1(store_dir)
    if args.push_hf_shards:
        out["hf_shards"] = push_hf_shards(store_dir, env, max_shards_per_run=args.max_shards)
    if args.push_turso_hot:
        out["turso_hot"] = push_turso_hot_delta(store_dir, env, max_rows=args.max_turso_rows)
    if not out:
        ap.print_help()
        return 1
    print(json.dumps(out, indent=2, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
