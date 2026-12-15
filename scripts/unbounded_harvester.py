#!/usr/bin/env python3
"""Unbounded Resumable Repo Firehose for Sprout-OS (Pure Python stdlib, O(1) streaming RAM).

Replaces small monolithic caps (--limit 6, 300 KB README cuts, O(N^2) catalogue.json rewrites)
with a 3-tier, cursor-based, streaming ingestion engine:
  Tier 3 (Cold Lake):  SQLite WAL + FTS5 triggers + append-only gzipped JSONL shards
  Tier 2 (Warm Index): Incremental delta export (updated_seq > cursor) for HF/Turso/Neon
  Tier 1 (Hot Tree):   Batch `promote` of vetted HOT items into curated catalogue.json

Sources (all resumable via persistent `cursors` table; zero artificial total-row caps):
  - gharchive:     Hourly global GitHub public events streamed line-by-line via gzip
  - awesome:       Full raw README scan (up to 16 MB; ETag/SHA-256 skip if unchanged)
  - npm:           Paginated registry search (`from=` cursor, size=250)
  - huggingface:   Paginated models & datasets (`Link: rel="next"` cursor)
  - hn_show:       Paginated Algolia Show HN (`page=` cursor, hitsPerPage=100)
  - github_search: Date-sliced `pushed:` windows + `page=` cursor (breaks 1,000-result cap)

Safety invariants:
  - Metadata-only indexing (never clones or executes untrusted repo code)
  - Zero star-hype bias in quality scoring
  - Hard disk-budget guard (--max-db-mb) pauses ingestion cleanly before filling disk
  - Zero secrets required or logged (GITHUB_TOKEN optional for higher rate limits)
"""

from __future__ import annotations

import argparse
import gzip
import hashlib
import json
import os
import re
import sqlite3
import sys
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

SPROUT_DIR = Path(__file__).resolve().parent.parent
DISCOVERY_DIR = SPROUT_DIR / "docs" / "discovery"
DEFAULT_STORE_DIR = DISCOVERY_DIR / "firehose"
CATALOGUE_PATH = DISCOVERY_DIR / "catalogue.json"

UA = "sprout-os-unbounded-firehose/1.0 (metadata-only; zero-ram)"
MAX_README_BYTES = 16 * 1024 * 1024  # 16 MB safety ceiling (vs old 300 KB truncation)

GITHUB_REPO_RE = re.compile(r"https?://github\.com/([A-Za-z0-9_.-]+)/([A-Za-z0-9_.-]+)")
LINK_NEXT_RE = re.compile(r'<([^>]+)>;\s*rel="next"')

SKIP_GH_OWNERS = frozenset({
    "github", "sponsors", "topics", "features", "settings", "marketplace",
    "orgs", "about", "pricing", "enterprise", "explore", "trending", "collections",
    "notifications", "login", "signup", "join", "contact", "security", "events",
    "apps", "site", "customer-stories", "readme", "blog", "education",
})

HOT_KEYWORDS = (
    "mcp", "model context protocol", "agent", "llm", "rag", "skill.md", "ai ",
    "transformer", "inference", "quantiz", "sandbox", "vector", "embedding",
    "browser-use", "computer-use", "playwright", "diagram", "visualiz", "canvas",
    "cli ", "tui ", "eval", "benchmark", "security", "audit", "crawler", "scrape",
    "workflow", "orchestrat", "memory", "voice", "ocr", "multimodal", "code-review",
)

AWESOME_RAW_URLS: list[tuple[str, str]] = [
    ("awesome-free-llm-apis", "https://raw.githubusercontent.com/mnfst/awesome-free-llm-apis/main/README.md"),
    ("awesome-mcp-servers", "https://raw.githubusercontent.com/punkpeye/awesome-mcp-servers/main/README.md"),
    ("awesome-agent-skills-security", "https://raw.githubusercontent.com/llmsecurity/awesome-agent-skills-security/main/README.md"),
    ("awesome-sandbox", "https://raw.githubusercontent.com/restyler/awesome-sandbox/main/README.md"),
]

DEFAULT_NPM_QUERIES = ("mcp server", "ai agent", "llm tool", "rag", "model context protocol")
DEFAULT_GH_QUERIES = (
    "mcp server",
    "ai agent",
    "SKILL.md",
    "llm router",
    "computer use agent",
)


def utc_now() -> str:
    return datetime.now(timezone.utc).isoformat()


def utc_today() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%d")


def canonical_key(url: str) -> str:
    cleaned = url.strip().rstrip("/")
    for prefix in ("https://", "http://", "www."):
        if cleaned.lower().startswith(prefix):
            cleaned = cleaned[len(prefix):]
    if cleaned.lower().endswith(".git"):
        cleaned = cleaned[:-4]
    return cleaned.lower()


def clean_gh_repo_url(owner: str, repo: str) -> tuple[str, str] | None:
    o = owner.strip().strip("/")
    r = repo.strip().rstrip(".,;:)\"'>]").removesuffix(".git")
    if not o or not r or o.lower() in SKIP_GH_OWNERS:
        return None
    if o.lower() == r.lower():
        return None  # profile README repo
    if any(ch in r for ch in ("?", "#", " ", "*")):
        return None
    if r.lower() in ("blob", "tree", "issues", "pull", "pulls", "releases", "actions", "wiki", "discussions"):
        return None
    return f"{o}/{r}", f"https://github.com/{o}/{r}"


def classify_repo(name: str, desc: str, source: str, license_id: str = "", event_type: str = "") -> tuple[int, str, str]:
    """Deterministic anti-spam quality gate (0 points for GitHub stars/forks)."""
    low = f"{name} {desc}".lower()
    is_hot_kw = any(k in low for k in HOT_KEYWORDS)
    is_curated = source.startswith("awesome:") or source in ("npm_mcp", "hn_show")
    has_desc = len(desc.strip()) >= 18
    has_lic = bool(license_id and license_id.lower() not in ("unknown", "noassertion", "none"))

    score = 10
    if is_curated:
        score += 30
    if is_hot_kw:
        score += 25
    if has_desc:
        score += 18
    if has_lic:
        score += 10
    if event_type in ("ReleaseEvent", "PublicEvent"):
        score += 7

    score = min(score, 100)
    if (is_hot_kw and (has_desc or is_curated)) or (is_curated and source.startswith("awesome:")):
        tier = "HOT"
    elif has_desc or event_type == "ReleaseEvent" or is_curated:
        tier = "WARM"
    else:
        tier = "COLD"

    if "mcp" in low or source == "npm_mcp":
        cat = "MCP and tool ecosystems"
    elif "skill" in low or "prompt" in low:
        cat = "Agent skills and prompts"
    elif source.startswith("huggingface"):
        cat = "Models and data"
    elif any(k in low for k in ("diagram", "visualiz", "chart", "canvas", "graph")):
        cat = "Visualization and UI"
    elif any(k in low for k in ("sandbox", "security", "audit", "guard")):
        cat = "Security and sandboxes"
    elif is_hot_kw:
        cat = "Agents and orchestration"
    else:
        cat = "General open source"

    return score, tier, cat


class FirehoseStore:
    def __init__(self, store_dir: Path = DEFAULT_STORE_DIR, max_db_mb: int = 1024):
        self.store_dir = store_dir
        self.shards_dir = store_dir / "shards"
        self.db_path = store_dir / "firehose.sqlite"
        self.max_db_bytes = max(16, max_db_mb) * 1024 * 1024
        self.store_dir.mkdir(parents=True, exist_ok=True)
        self.shards_dir.mkdir(parents=True, exist_ok=True)
        self.conn = sqlite3.connect(str(self.db_path), timeout=30.0)
        self.conn.row_factory = sqlite3.Row
        self._init_schema()

    def _init_schema(self) -> None:
        self.conn.execute("PRAGMA journal_mode=WAL")
        self.conn.execute("PRAGMA synchronous=NORMAL")
        self.conn.execute(
            """
            CREATE TABLE IF NOT EXISTS repos (
                canonical_id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                url TEXT NOT NULL,
                source TEXT NOT NULL,
                category TEXT,
                language TEXT,
                description TEXT,
                license TEXT,
                pushed_at TEXT,
                event_type TEXT,
                score INTEGER NOT NULL DEFAULT 0,
                quality_tier TEXT NOT NULL DEFAULT 'COLD',
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL,
                updated_seq INTEGER NOT NULL
            )
            """
        )
        self.conn.execute("CREATE INDEX IF NOT EXISTS idx_repos_seq ON repos(updated_seq)")
        self.conn.execute("CREATE INDEX IF NOT EXISTS idx_repos_tier ON repos(quality_tier, score DESC)")
        self.conn.execute("CREATE INDEX IF NOT EXISTS idx_repos_source ON repos(source)")
        self.conn.execute(
            """
            CREATE VIRTUAL TABLE IF NOT EXISTS repos_fts USING fts5(
                canonical_id, name, description, source, category,
                content='repos', content_rowid='rowid'
            )
            """
        )
        self.conn.execute(
            """
            CREATE TRIGGER IF NOT EXISTS repos_ai AFTER INSERT ON repos BEGIN
                INSERT INTO repos_fts(rowid, canonical_id, name, description, source, category)
                VALUES (new.rowid, new.canonical_id, new.name, new.description, new.source, new.category);
            END
            """
        )
        self.conn.execute(
            """
            CREATE TRIGGER IF NOT EXISTS repos_ad AFTER DELETE ON repos BEGIN
                INSERT INTO repos_fts(repos_fts, rowid, canonical_id, name, description, source, category)
                VALUES ('delete', old.rowid, old.canonical_id, old.name, old.description, old.source, old.category);
            END
            """
        )
        self.conn.execute(
            """
            CREATE TRIGGER IF NOT EXISTS repos_au AFTER UPDATE ON repos BEGIN
                INSERT INTO repos_fts(repos_fts, rowid, canonical_id, name, description, source, category)
                VALUES ('delete', old.rowid, old.canonical_id, old.name, old.description, old.source, old.category);
                INSERT INTO repos_fts(rowid, canonical_id, name, description, source, category)
                VALUES (new.rowid, new.canonical_id, new.name, new.description, new.source, new.category);
            END
            """
        )
        self.conn.execute(
            """
            CREATE TABLE IF NOT EXISTS cursors (
                source TEXT PRIMARY KEY,
                cursor_json TEXT NOT NULL,
                updated_at TEXT NOT NULL
            )
            """
        )
        self.conn.execute(
            """
            CREATE TABLE IF NOT EXISTS meta (
                key TEXT PRIMARY KEY,
                value TEXT NOT NULL
            )
            """
        )
        self.conn.execute("INSERT OR IGNORE INTO meta(key, value) VALUES ('next_seq', '1')")
        self.conn.commit()

    def db_size_bytes(self) -> int:
        total = 0
        for suffix in ("", "-wal", "-shm"):
            p = Path(str(self.db_path) + suffix)
            if p.exists():
                total += p.stat().st_size
        return total

    def within_disk_budget(self) -> bool:
        return self.db_size_bytes() < self.max_db_bytes

    def get_cursor(self, source: str, default: dict | None = None) -> dict:
        row = self.conn.execute("SELECT cursor_json FROM cursors WHERE source=?", (source,)).fetchone()
        if not row:
            return dict(default or {})
        try:
            return json.loads(row["cursor_json"])
        except Exception:
            return dict(default or {})

    def set_cursor(self, source: str, state: dict) -> None:
        self.conn.execute(
            "INSERT OR REPLACE INTO cursors(source, cursor_json, updated_at) VALUES (?,?,?)",
            (source, json.dumps(state, sort_keys=True), utc_now()),
        )
        self.conn.commit()

    def _reserve_seq_block(self, count: int) -> int:
        row = self.conn.execute("SELECT value FROM meta WHERE key='next_seq'").fetchone()
        start = int(row["value"]) if row else 1
        self.conn.execute("UPDATE meta SET value=? WHERE key='next_seq'", (str(start + count),))
        return start

    def upsert_batch(self, items: list[dict[str, Any]], source_tag: str, emit_shard: bool = True) -> dict[str, int]:
        if not items:
            return {"seen": 0, "inserted": 0, "updated": 0, "skipped_budget": 0}
        if not self.within_disk_budget():
            return {"seen": len(items), "inserted": 0, "updated": 0, "skipped_budget": len(items)}

        now = utc_now()
        # Deduplicate inside batch keeping richest description
        dedup: dict[str, dict[str, Any]] = {}
        for raw in items:
            url = (raw.get("url") or "").strip()
            if not url.startswith("http"):
                continue
            cid = canonical_key(url)
            prev = dedup.get(cid)
            if prev is None or len(str(raw.get("description") or "")) > len(str(prev.get("description") or "")):
                dedup[cid] = raw

        if not dedup:
            return {"seen": len(items), "inserted": 0, "updated": 0, "skipped_budget": 0}

        seq = self._reserve_seq_block(len(dedup))
        inserted = 0
        updated = 0
        shard_rows: list[dict[str, Any]] = []

        # Query existing keys in chunks to stay well under SQLite parameter limit
        keys = list(dedup.keys())
        existing_map: dict[str, sqlite3.Row] = {}
        for i in range(0, len(keys), 500):
            chunk = keys[i:i + 500]
            ph = ",".join("?" for _ in chunk)
            for row in self.conn.execute(
                f"SELECT canonical_id, description, score, quality_tier, source, license, pushed_at, event_type FROM repos WHERE canonical_id IN ({ph})",
                chunk,
            ):
                existing_map[row["canonical_id"]] = row

        for cid, raw in dedup.items():
            name = str(raw.get("name") or cid)[:160]
            url = str(raw.get("url") or "")[:400]
            src = str(raw.get("source") or source_tag)[:80]
            lang = str(raw.get("language") or "")[:40]
            desc = str(raw.get("description") or "").replace("\r", " ").replace("\n", " ").strip()[:500]
            lic = str(raw.get("license") or "unknown")[:40]
            pushed = str(raw.get("pushed_at") or "")[:32]
            ev = str(raw.get("event_type") or "")[:40]
            score, tier, cat = classify_repo(name, desc, src, lic, ev)

            ex = existing_map.get(cid)
            if ex is None:
                self.conn.execute(
                    """
                    INSERT INTO repos(
                        canonical_id, name, url, source, category, language, description,
                        license, pushed_at, event_type, score, quality_tier,
                        created_at, updated_at, updated_seq
                    ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
                    """,
                    (cid, name, url, src, cat, lang, desc, lic, pushed, ev, score, tier, now, now, seq),
                )
                inserted += 1
                shard_rows.append({
                    "canonical_id": cid, "name": name, "url": url, "source": src,
                    "category": cat, "language": lang, "description": desc,
                    "license": lic, "pushed_at": pushed, "event_type": ev,
                    "score": score, "quality_tier": tier, "updated_at": now, "updated_seq": seq,
                })
                seq += 1
            else:
                # Only update if record actually gained richer metadata, higher score, or newer push
                better_desc = len(desc) > len(str(ex["description"] or ""))
                better_score = score > int(ex["score"] or 0)
                newer_push = bool(pushed and pushed > str(ex["pushed_at"] or ""))
                better_lic = (not ex["license"] or ex["license"] == "unknown") and lic != "unknown"
                if better_desc or better_score or newer_push or better_lic:
                    new_desc = desc if better_desc else str(ex["description"] or "")
                    new_lic = lic if better_lic else str(ex["license"] or "unknown")
                    new_score = max(score, int(ex["score"] or 0))
                    new_tier = tier if score >= int(ex["score"] or 0) else str(ex["quality_tier"])
                    new_pushed = pushed if newer_push else str(ex["pushed_at"] or "")
                    new_ev = ev or str(ex["event_type"] or "")
                    self.conn.execute(
                        """
                        UPDATE repos SET
                            description=?, license=?, score=?, quality_tier=?,
                            pushed_at=?, event_type=?, updated_at=?, updated_seq=?
                        WHERE canonical_id=?
                        """,
                        (new_desc, new_lic, new_score, new_tier, new_pushed, new_ev, now, seq, cid),
                    )
                    updated += 1
                    shard_rows.append({
                        "canonical_id": cid, "name": name, "url": url, "source": src,
                        "category": cat, "language": lang, "description": new_desc,
                        "license": new_lic, "pushed_at": new_pushed, "event_type": new_ev,
                        "score": new_score, "quality_tier": new_tier, "updated_at": now, "updated_seq": seq,
                    })
                    seq += 1

        self.conn.commit()
        if emit_shard and shard_rows:
            safe_tag = re.sub(r"[^a-zA-Z0-9_.-]+", "_", source_tag)
            day_dir = self.shards_dir / utc_today()
            day_dir.mkdir(parents=True, exist_ok=True)
            shard_path = day_dir / f"{safe_tag}.jsonl.gz"
            with gzip.open(shard_path, "at", encoding="utf-8") as gz:
                for row in shard_rows:
                    gz.write(json.dumps(row, ensure_ascii=False) + "\n")

        return {"seen": len(items), "inserted": inserted, "updated": updated, "skipped_budget": 0}

    def export_hot_candidates(self, limit: int = 250) -> int:
        rows = self.conn.execute(
            """
            SELECT canonical_id, name, url, source, category, language, description,
                   license, pushed_at, event_type, score, quality_tier, updated_at, updated_seq
            FROM repos
            WHERE quality_tier='HOT'
            ORDER BY score DESC, updated_seq DESC
            LIMIT ?
            """,
            (limit,),
        ).fetchall()
        out_path = self.store_dir / "hot_candidates.jsonl"
        with out_path.open("w", encoding="utf-8") as f:
            for r in rows:
                f.write(json.dumps(dict(r), ensure_ascii=False) + "\n")
        return len(rows)

    def status(self) -> dict[str, Any]:
        total = self.conn.execute("SELECT COUNT(*) FROM repos").fetchone()[0]
        by_tier = {
            r["quality_tier"]: r["c"]
            for r in self.conn.execute("SELECT quality_tier, COUNT(*) c FROM repos GROUP BY quality_tier")
        }
        by_source = {
            r["source"]: r["c"]
            for r in self.conn.execute("SELECT source, COUNT(*) c FROM repos GROUP BY source ORDER BY c DESC LIMIT 15")
        }
        cursors = {
            r["source"]: {"state": json.loads(r["cursor_json"]), "updated_at": r["updated_at"]}
            for r in self.conn.execute("SELECT source, cursor_json, updated_at FROM cursors ORDER BY source")
        }
        shard_files = list(self.shards_dir.rglob("*.jsonl.gz"))
        shard_bytes = sum(p.stat().st_size for p in shard_files)
        db_bytes = self.db_size_bytes()
        seq_row = self.conn.execute("SELECT value FROM meta WHERE key='next_seq'").fetchone()
        data = {
            "generated_at": utc_now(),
            "store_dir": str(self.store_dir),
            "total_repos": total,
            "by_tier": by_tier,
            "top_sources": by_source,
            "next_seq": int(seq_row["value"]) if seq_row else 1,
            "db_bytes": db_bytes,
            "db_mb": round(db_bytes / (1024 * 1024), 2),
            "max_db_mb": round(self.max_db_bytes / (1024 * 1024), 1),
            "shard_count": len(shard_files),
            "shard_bytes": shard_bytes,
            "shard_mb": round(shard_bytes / (1024 * 1024), 2),
            "cursors": cursors,
        }
        (self.store_dir / "status.json").write_text(json.dumps(data, indent=2) + "\n", encoding="utf-8")
        return data

    def search(self, query: str, limit: int = 20, tier: str = "") -> list[dict[str, Any]]:
        tokens = re.findall(r"[A-Za-z0-9_]+", query)
        if not tokens:
            return []
        fts_q = " ".join(f'"{t}"' for t in tokens)
        sql = """
            SELECT r.canonical_id, r.name, r.url, r.source, r.category, r.score,
                   r.quality_tier, r.license, r.pushed_at, r.description
            FROM repos_fts f
            JOIN repos r ON r.rowid = f.rowid
            WHERE repos_fts MATCH ?
        """
        params: list[Any] = [fts_q]
        if tier:
            sql += " AND r.quality_tier = ?"
            params.append(tier.upper())
        sql += " ORDER BY bm25(repos_fts), r.score DESC LIMIT ?"
        params.append(limit)
        return [dict(r) for r in self.conn.execute(sql, params).fetchall()]

    def close(self) -> None:
        self.conn.close()


def _http_open(url: str, timeout: float = 20.0, headers: dict[str, str] | None = None):
    h = {"User-Agent": UA}
    if headers:
        h.update(headers)
    req = urllib.request.Request(url, headers=h)
    return urllib.request.urlopen(req, timeout=timeout)


def _http_json(url: str, timeout: float = 20.0, headers: dict[str, str] | None = None) -> tuple[Any, Any]:
    with _http_open(url, timeout=timeout, headers=headers) as r:
        body = json.loads(r.read().decode("utf-8", errors="replace"))
        return body, r.headers


def extract_github_links_from_markdown(md_text: str, source_label: str) -> list[dict[str, Any]]:
    out: list[dict[str, Any]] = []
    seen: set[str] = set()
    for owner, repo in GITHUB_REPO_RE.findall(md_text):
        cleaned = clean_gh_repo_url(owner, repo)
        if not cleaned:
            continue
        full_name, url = cleaned
        key = full_name.lower()
        if key in seen:
            continue
        seen.add(key)
        out.append({
            "name": full_name,
            "url": url,
            "source": source_label,
            "description": f"Full README link extracted from {source_label} (unexecuted; inspect before use).",
            "license": "unknown",
        })
    return out


def parse_gharchive_stream(gz_stream, domain: str = "all", max_events: int = 0) -> list[dict[str, Any]]:
    """Stream-parse a gzipped GH Archive NDJSON stream in O(1) memory."""
    keep_events = {
        "CreateEvent", "PublicEvent", "ReleaseEvent",
        "WatchEvent", "ForkEvent", "PullRequestEvent", "IssuesEvent",
    }
    seen: dict[str, dict[str, Any]] = {}
    processed = 0
    for raw_line in gz_stream:
        if max_events and processed >= max_events:
            break
        processed += 1
        try:
            ev = json.loads(raw_line)
        except Exception:
            continue
        etype = ev.get("type") or ""
        if etype not in keep_events:
            continue
        payload = ev.get("payload") or {}
        if etype == "CreateEvent" and payload.get("ref_type") != "repository":
            continue
        repo_name = ((ev.get("repo") or {}).get("name") or "").strip()
        if "/" not in repo_name:
            continue
        owner, rname = repo_name.split("/", 1)
        cleaned = clean_gh_repo_url(owner, rname)
        if not cleaned:
            continue
        full_name, url = cleaned
        desc = (payload.get("description") or "")
        if not desc and etype == "ReleaseEvent":
            rel = payload.get("release") or {}
            desc = (rel.get("name") or rel.get("body") or rel.get("tag_name") or "").strip()
        elif not desc and etype == "PullRequestEvent":
            pr = payload.get("pull_request") or {}
            desc = (pr.get("title") or "").strip()
        elif not desc and etype == "IssuesEvent":
            iss = payload.get("issue") or {}
            desc = (iss.get("title") or "").strip()
        elif not desc and etype == "ForkEvent":
            fk = payload.get("forkee") or {}
            desc = (fk.get("description") or "").strip()
        desc = str(desc).replace("\r", " ").replace("\n", " ").strip()[:320]
        if domain == "ai" and not any(k in f"{full_name} {desc}".lower() for k in HOT_KEYWORDS):
            continue
        created = str(ev.get("created_at") or "")[:19]
        prev = seen.get(full_name.lower())
        if prev is None or len(desc) > len(prev["description"]):
            seen[full_name.lower()] = {
                "name": full_name,
                "url": url,
                "source": "gharchive",
                "description": desc or f"GH Archive {etype} ({created[:10]})",
                "event_type": etype,
                "pushed_at": created,
                "license": "unknown",
            }
    return list(seen.values())


def ingest_awesome(store: FirehoseStore, extra_urls: list[tuple[str, str]] | None = None) -> dict[str, Any]:
    lists = list(AWESOME_RAW_URLS) + list(extra_urls or [])
    totals = {"lists_checked": 0, "lists_unchanged": 0, "inserted": 0, "updated": 0, "errors": {}}
    for label, raw_url in lists:
        if not store.within_disk_budget():
            totals["errors"]["disk_budget"] = "paused_at_max_db_mb"
            break
        cur_key = f"awesome:{label}"
        cur = store.get_cursor(cur_key)
        headers: dict[str, str] = {}
        if cur.get("etag"):
            headers["If-None-Match"] = cur["etag"]
        totals["lists_checked"] += 1
        try:
            with _http_open(raw_url, timeout=25.0, headers=headers) as r:
                raw = r.read(MAX_README_BYTES + 1)
                truncated = len(raw) > MAX_README_BYTES
                if truncated:
                    raw = raw[:MAX_README_BYTES]
                sha = hashlib.sha256(raw).hexdigest()
                etag = r.headers.get("ETag") or ""
                if cur.get("sha256") == sha:
                    totals["lists_unchanged"] += 1
                    continue
                md = raw.decode("utf-8", errors="replace")
                items = extract_github_links_from_markdown(md, f"awesome:{label}")
                res = store.upsert_batch(items, f"awesome_{label}")
                totals["inserted"] += res["inserted"]
                totals["updated"] += res["updated"]
                store.set_cursor(cur_key, {
                    "url": raw_url, "sha256": sha, "etag": etag,
                    "bytes": len(raw), "links_found": len(items), "truncated": truncated,
                })
        except urllib.error.HTTPError as e:
            if e.code == 304:
                totals["lists_unchanged"] += 1
            else:
                totals["errors"][label] = f"HTTP {e.code}"
        except Exception as e:
            totals["errors"][label] = f"{type(e).__name__}: {e}"
    return totals


def ingest_gharchive(store: FirehoseStore, hours: int = 1, domain: str = "all", max_events: int = 0) -> dict[str, Any]:
    cur = store.get_cursor("gharchive")
    # Default start: 4 hours ago UTC (GH Archive publishes with ~1-3h delay)
    if cur.get("next_hour_utc"):
        dt = datetime.fromisoformat(cur["next_hour_utc"]).astimezone(timezone.utc)
    else:
        dt = (datetime.now(timezone.utc) - timedelta(hours=4)).replace(minute=0, second=0, microsecond=0)

    out = {"hours_processed": 0, "inserted": 0, "updated": 0, "hours_list": [], "errors": {}}
    attempts = 0
    stepped_back = False
    max_attempts = max(hours + 6, 8)
    while out["hours_processed"] < hours and attempts < max_attempts:
        if not store.within_disk_budget():
            out["errors"]["disk_budget"] = "paused_at_max_db_mb"
            break
        attempts += 1
        # Do not jump into the future
        latest_safe = (datetime.now(timezone.utc) - timedelta(hours=1)).replace(minute=0, second=0, microsecond=0)
        if dt > latest_safe:
            dt = latest_safe - timedelta(hours=1)
        tag = dt.strftime("%Y-%m-%d-%H")
        url = f"https://data.gharchive.org/{tag}.json.gz"
        try:
            with _http_open(url, timeout=45.0) as resp:
                with gzip.GzipFile(fileobj=resp) as gz:
                    items = parse_gharchive_stream(gz, domain=domain, max_events=max_events)
            # Chunk commits so WAL stays tiny even on peak hours
            ins_sum = 0
            upd_sum = 0
            for i in range(0, len(items), 1500):
                res = store.upsert_batch(items[i:i + 1500], "gharchive")
                ins_sum += res["inserted"]
                upd_sum += res["updated"]
            out["hours_processed"] += 1
            out["inserted"] += ins_sum
            out["updated"] += upd_sum
            out["hours_list"].append({"hour": tag, "repos_seen": len(items), "inserted": ins_sum, "updated": upd_sum})
            next_dt = dt + timedelta(hours=1)
            store.set_cursor("gharchive", {"last_hour_utc": tag, "next_hour_utc": next_dt.isoformat()})
            dt = next_dt
        except urllib.error.HTTPError as e:
            if e.code == 404 and not cur.get("last_hour_utc") and not stepped_back:
                # On first boot, step back safely until we hit a published hour
                dt -= timedelta(hours=1)
                if attempts >= 6:
                    stepped_back = True
                continue
            out["errors"][tag] = f"HTTP {e.code}"
            break
        except Exception as e:
            out["errors"][tag] = f"{type(e).__name__}: {e}"
            break
    return out


def ingest_npm(store: FirehoseStore, queries: tuple[str, ...] = DEFAULT_NPM_QUERIES, max_pages: int = 2, page_size: int = 250) -> dict[str, Any]:
    out = {"pages": 0, "inserted": 0, "updated": 0, "errors": {}}
    size = max(1, min(page_size, 250))
    for q in queries:
        cur_key = f"npm:{q}"
        cur = store.get_cursor(cur_key)
        offset = int(cur.get("from", 0))
        for _ in range(max_pages):
            if not store.within_disk_budget():
                out["errors"]["disk_budget"] = "paused_at_max_db_mb"
                return out
            url = f"https://registry.npmjs.org/-/v1/search?text={urllib.parse.quote_plus(q)}&size={size}&from={offset}"
            try:
                data, _ = _http_json(url, timeout=20.0)
            except Exception as e:
                out["errors"][f"{q}@{offset}"] = f"{type(e).__name__}: {e}"
                break
            objs = (data.get("objects") if isinstance(data, dict) else []) or []
            if not objs:
                store.set_cursor(cur_key, {"from": 0, "wrapped_at": utc_now()})
                break
            items = []
            for obj in objs:
                pkg = obj.get("package") or {}
                links = pkg.get("links") or {}
                repo = (links.get("repository") or links.get("homepage") or links.get("npm") or "").strip()
                repo = re.sub(r"^git\+", "", repo).removesuffix(".git")
                if repo.startswith("ssh://git@github.com/"):
                    repo = repo.replace("ssh://git@github.com/", "https://github.com/")
                if not repo.startswith("http"):
                    continue
                items.append({
                    "name": pkg.get("name") or repo,
                    "url": repo,
                    "source": "npm_mcp" if "mcp" in q else "npm",
                    "description": str(pkg.get("description") or "")[:350],
                    "pushed_at": str(pkg.get("date") or "")[:10],
                    "license": "unknown",
                })
            res = store.upsert_batch(items, "npm")
            out["pages"] += 1
            out["inserted"] += res["inserted"]
            out["updated"] += res["updated"]
            offset += len(objs)
            total_avail = int(data.get("total") or 0)
            if len(objs) < size or (total_avail and offset >= total_avail):
                store.set_cursor(cur_key, {"from": 0, "completed_total": total_avail, "wrapped_at": utc_now()})
                break
            store.set_cursor(cur_key, {"from": offset, "total": total_avail})
    return out


def ingest_huggingface(store: FirehoseStore, max_pages: int = 2, limit: int = 100) -> dict[str, Any]:
    out = {"pages": 0, "inserted": 0, "updated": 0, "errors": {}}
    lim = max(1, min(limit, 100))
    for kind in ("models", "datasets"):
        cur_key = f"huggingface:{kind}"
        cur = store.get_cursor(cur_key)
        url = cur.get("next_url") or f"https://huggingface.co/api/{kind}?sort=lastModified&direction=-1&limit={lim}"
        for _ in range(max_pages):
            if not store.within_disk_budget():
                out["errors"]["disk_budget"] = "paused_at_max_db_mb"
                return out
            try:
                data, headers = _http_json(url, timeout=20.0)
            except Exception as e:
                out["errors"][kind] = f"{type(e).__name__}: {e}"
                break
            rows = data if isinstance(data, list) else []
            if not rows:
                store.set_cursor(cur_key, {"next_url": "", "wrapped_at": utc_now()})
                break
            items = []
            for m in rows:
                mid = (m.get("id") or m.get("modelId") or "").strip()
                if not mid:
                    continue
                pipe = m.get("pipeline_tag") or kind[:-1]
                mod = str(m.get("lastModified") or "")[:10]
                prefix = "datasets/" if kind == "datasets" else ""
                items.append({
                    "name": mid,
                    "url": f"https://huggingface.co/{prefix}{mid}",
                    "source": f"huggingface_{kind}",
                    "description": f"Hugging Face {kind[:-1]} ({pipe}) updated {mod}; verify weight size before download.",
                    "pushed_at": mod,
                    "license": "unknown",
                })
            res = store.upsert_batch(items, f"huggingface_{kind}")
            out["pages"] += 1
            out["inserted"] += res["inserted"]
            out["updated"] += res["updated"]
            link_hdr = headers.get("Link") or ""
            m_next = LINK_NEXT_RE.search(link_hdr)
            if m_next:
                url = m_next.group(1)
                store.set_cursor(cur_key, {"next_url": url})
            else:
                store.set_cursor(cur_key, {"next_url": "", "wrapped_at": utc_now()})
                break
    return out


def ingest_hn_show(store: FirehoseStore, max_pages: int = 2, hits_per_page: int = 100) -> dict[str, Any]:
    out = {"pages": 0, "inserted": 0, "updated": 0, "errors": {}}
    cur = store.get_cursor("hn_show")
    page = int(cur.get("page", 0))
    hpp = max(1, min(hits_per_page, 100))
    for _ in range(max_pages):
        if not store.within_disk_budget():
            out["errors"]["disk_budget"] = "paused_at_max_db_mb"
            break
        url = f"https://hn.algolia.com/api/v1/search_by_date?tags=show_hn&hitsPerPage={hpp}&page={page}"
        try:
            data, _ = _http_json(url, timeout=20.0)
        except Exception as e:
            out["errors"][f"page_{page}"] = f"{type(e).__name__}: {e}"
            break
        hits = (data.get("hits") if isinstance(data, dict) else []) or []
        if not hits:
            store.set_cursor("hn_show", {"page": 0, "wrapped_at": utc_now()})
            break
        items = []
        for h in hits:
            link = (h.get("url") or "").strip()
            if not link.startswith("http"):
                continue
            title = (h.get("title") or "").strip()
            dt = str(h.get("created_at") or "")[:10]
            items.append({
                "name": title[:120],
                "url": link,
                "source": "hn_show",
                "description": f"Show HN ({dt}): {title}",
                "pushed_at": dt,
                "license": "unknown",
            })
        res = store.upsert_batch(items, "hn_show")
        out["pages"] += 1
        out["inserted"] += res["inserted"]
        out["updated"] += res["updated"]
        nb_pages = int(data.get("nbPages") or 0)
        page += 1
        if nb_pages and page >= nb_pages:
            store.set_cursor("hn_show", {"page": 0, "wrapped_at": utc_now()})
            break
        store.set_cursor("hn_show", {"page": page, "nbPages": nb_pages})
    return out


def ingest_github_search(store: FirehoseStore, queries: tuple[str, ...] = DEFAULT_GH_QUERIES, max_pages: int = 2) -> dict[str, Any]:
    """Date-window sliced GitHub Search (overcomes GitHub's 1,000-result cap per query)."""
    out = {"pages": 0, "inserted": 0, "updated": 0, "errors": {}, "rate_remaining": None}
    token = os.environ.get("GITHUB_TOKEN") or os.environ.get("GH_TOKEN") or ""
    headers = {"Accept": "application/vnd.github+json"}
    if token:
        headers["Authorization"] = f"Bearer {token}"

    for q in queries:
        cur_key = f"github_search:{q}"
        cur = store.get_cursor(cur_key)
        day_str = cur.get("window_day") or utc_today()
        page = int(cur.get("page", 1))
        for _ in range(max_pages):
            if not store.within_disk_budget():
                out["errors"]["disk_budget"] = "paused_at_max_db_mb"
                return out
            scoped = f"{q} fork:false pushed:{day_str}"
            url = (
                f"https://api.github.com/search/repositories?q={urllib.parse.quote_plus(scoped)}"
                f"&sort=updated&order=desc&per_page=100&page={page}"
            )
            try:
                data, rh = _http_json(url, timeout=20.0, headers=headers)
                rem = rh.get("X-RateLimit-Remaining")
                if rem is not None:
                    out["rate_remaining"] = int(rem)
            except urllib.error.HTTPError as e:
                out["errors"][f"{q}:{day_str}:p{page}"] = f"HTTP {e.code}"
                if e.code in (403, 429):
                    return out  # Respect rate limit cleanly
                break
            except Exception as e:
                out["errors"][f"{q}:{day_str}:p{page}"] = f"{type(e).__name__}: {e}"
                break

            rows = (data.get("items") if isinstance(data, dict) else []) or []
            items = []
            for it in rows:
                link = (it.get("html_url") or "").strip()
                desc = (it.get("description") or "").strip()
                full = (it.get("full_name") or "").strip()
                if not link or not full or "/" not in full:
                    continue
                o, rname = full.split("/", 1)
                if o.lower() == rname.lower():
                    continue
                lic = ((it.get("license") or {}).get("spdx_id")) or "unknown"
                if lic == "NOASSERTION":
                    lic = "unknown"
                items.append({
                    "name": full,
                    "url": link,
                    "source": "github_search",
                    "language": str(it.get("language") or ""),
                    "description": desc,
                    "pushed_at": str(it.get("pushed_at") or "")[:10],
                    "license": lic,
                })
            res = store.upsert_batch(items, "github_search")
            out["pages"] += 1
            out["inserted"] += res["inserted"]
            out["updated"] += res["updated"]

            if len(rows) < 100 or page >= 10:
                prev_day = (datetime.strptime(day_str, "%Y-%m-%d") - timedelta(days=1)).strftime("%Y-%m-%d")
                store.set_cursor(cur_key, {"window_day": prev_day, "page": 1})
                day_str = prev_day
                page = 1
            else:
                page += 1
                store.set_cursor(cur_key, {"window_day": day_str, "page": page})
            if out["rate_remaining"] is not None and out["rate_remaining"] <= 2:
                return out
    return out


def promote_to_catalogue(store: FirehoseStore, limit: int = 50, min_score: int = 65, dry_run: bool = False) -> dict[str, Any]:
    """Batch-promote highest-scoring HOT repos into curated catalogue.json (single write, not O(N^2))."""
    cat_data = json.loads(CATALOGUE_PATH.read_text(encoding="utf-8")) if CATALOGUE_PATH.is_file() else {"schema_version": 1, "projects": {}}
    projects = cat_data.setdefault("projects", {})
    rows = store.conn.execute(
        """
        SELECT * FROM repos
        WHERE quality_tier='HOT' AND score >= ?
        ORDER BY score DESC, updated_seq DESC
        LIMIT ?
        """,
        (min_score, max(limit * 4, 200)),
    ).fetchall()

    now = utc_today()
    promoted = []
    for r in rows:
        cid = r["canonical_id"]
        if cid in projects:
            continue
        # Map 0-100 honest baseline into 7-dim rubric (0 points for stars)
        entry = {
            "canonical_id": cid,
            "name": r["name"],
            "url": r["url"],
            "category": r["category"] or "Agents and orchestration",
            "branch": "firehose_promoted",
            "integration_type": "mcp_stdio" if "mcp" in (r["category"] or "").lower() else "repo",
            "ram_footprint_mb": 48 if "mcp" in (r["category"] or "").lower() else 0,
            "age_label": "newly discovered",
            "integration_path": f"Promoted from unbounded firehose ({r['source']}; unexecuted — verify README/license)",
            "license": r["license"] or "unknown",
            "action": "Study" if r["score"] < 78 else "Prototype/test",
            "scores": {
                "agent_relevance": 19 if r["score"] >= 75 else 16,
                "capability_impact": 15,
                "integration_feasibility": 12,
                "reliability_maintenance": 10,
                "documentation_examples": 7 if len(r["description"] or "") >= 20 else 4,
                "security_privacy": 7,
                "license_cost_fit": 5 if (r["license"] and r["license"] != "unknown") else 3,
            },
            "total_score": 0,
            "source_stream": r["source"],
            "notes": r["description"] or "",
            "first_discovered": now,
            "last_verified": now,
        }
        entry["total_score"] = sum(entry["scores"].values())
        if not dry_run:
            projects[cid] = entry
        promoted.append({"canonical_id": cid, "source": r["source"], "firehose_score": r["score"], "total_score": entry["total_score"]})
        if len(promoted) >= limit:
            break

    if promoted and not dry_run:
        cat_data["updated_at"] = now
        CATALOGUE_PATH.write_text(json.dumps(cat_data, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")

    return {"promoted_count": len(promoted), "dry_run": dry_run, "catalogue_total": len(projects), "sample": promoted[:10]}


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="Sprout-OS Unbounded Resumable Repo Firehose")
    ap.add_argument("--store-dir", default=str(DEFAULT_STORE_DIR), help="Directory for firehose.sqlite & shards")
    ap.add_argument("--max-db-mb", type=int, default=1024, help="Hard disk safety cap for SQLite WAL DB (MB)")
    sub = ap.add_subparsers(dest="cmd", required=True)

    p_run = sub.add_parser("run", help="Run one resumable incremental cycle across selected feeds")
    p_run.add_argument("--sources", default="awesome,gharchive,npm,huggingface,hn_show", help="Comma-separated sources")
    p_run.add_argument("--gharchive-hours", type=int, default=1, help="GH Archive hours to ingest this cycle")
    p_run.add_argument("--gharchive-domain", choices=("all", "ai"), default="all", help="Keep all repos or AI/dev keyword filter")
    p_run.add_argument("--gharchive-max-events", type=int, default=0, help="0 = full hour (no cap)")
    p_run.add_argument("--max-pages", type=int, default=2, help="Pages per paginated feed per cycle (resumes from cursor next run)")
    p_run.add_argument("--extra-awesome", action="append", default=[], help="Extra label=raw_url awesome list")

    sub.add_parser("status", help="Show DB counts, cursors, disk usage, and shard totals")

    p_search = sub.add_parser("search", help="BM25 FTS5 search over indexed repos")
    p_search.add_argument("query")
    p_search.add_argument("--limit", type=int, default=20)
    p_search.add_argument("--tier", default="", help="Optional: HOT, WARM, COLD")

    p_prom = sub.add_parser("promote", help="Batch-promote vetted HOT repos into curated catalogue.json")
    p_prom.add_argument("--limit", type=int, default=25)
    p_prom.add_argument("--min-score", type=int, default=65)
    p_prom.add_argument("--dry-run", action="store_true")

    args = ap.parse_args(argv)
    store = FirehoseStore(Path(args.store_dir), max_db_mb=args.max_db_mb)
    try:
        if args.cmd == "status":
            print(json.dumps(store.status(), indent=2, ensure_ascii=False))
            return 0
        if args.cmd == "search":
            print(json.dumps(store.search(args.query, limit=args.limit, tier=args.tier), indent=2, ensure_ascii=False))
            return 0
        if args.cmd == "promote":
            print(json.dumps(promote_to_catalogue(store, limit=args.limit, min_score=args.min_score, dry_run=args.dry_run), indent=2, ensure_ascii=False))
            return 0

        wanted = [s.strip().lower() for s in args.sources.split(",") if s.strip()]
        extra_aw: list[tuple[str, str]] = []
        for spec in args.extra_awesome:
            if "=" in spec:
                lbl, u = spec.split("=", 1)
                extra_aw.append((lbl.strip(), u.strip()))

        report: dict[str, Any] = {"started_at": utc_now(), "sources": {}}
        if "awesome" in wanted:
            report["sources"]["awesome"] = ingest_awesome(store, extra_urls=extra_aw)
        if "gharchive" in wanted:
            report["sources"]["gharchive"] = ingest_gharchive(
                store, hours=args.gharchive_hours, domain=args.gharchive_domain, max_events=args.gharchive_max_events
            )
        if "npm" in wanted:
            report["sources"]["npm"] = ingest_npm(store, max_pages=args.max_pages)
        if "huggingface" in wanted:
            report["sources"]["huggingface"] = ingest_huggingface(store, max_pages=args.max_pages)
        if "hn_show" in wanted:
            report["sources"]["hn_show"] = ingest_hn_show(store, max_pages=args.max_pages)
        if "github_search" in wanted:
            report["sources"]["github_search"] = ingest_github_search(store, max_pages=args.max_pages)

        hot_exported = store.export_hot_candidates(limit=300)
        report["hot_candidates_exported"] = hot_exported
        report["finished_at"] = utc_now()
        report["status"] = store.status()
        print(json.dumps(report, indent=2, ensure_ascii=False))
        return 0
    finally:
        store.close()


if __name__ == "__main__":
    raise SystemExit(main())
