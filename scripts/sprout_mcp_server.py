#!/usr/bin/env python3
"""Sprout-OS MCP Server (stdio, JSON-RPC 2.0, stdlib-only, <20 MB RAM).

Exposes Sprout-OS's 457+ catalogued GitHub repos, hardware verdicts,
35+ validated SKILL.md skills, zero-RAM URL router, and live laptop/gateway
status to Antigravity, Claude Code, Codex CLI, and Mega Agent.

No secrets logged. Never mutates host files or executes untrusted repo code.
"""

from __future__ import annotations

import gzip
import hashlib
import importlib.util
import json
import re
import sqlite3
import sys
import time
import urllib.error
import urllib.request
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

SPROUT_DIR = Path(__file__).resolve().parent.parent
DISCOVERY_DIR = SPROUT_DIR / "docs" / "discovery"
CATALOGUE_PATH = DISCOVERY_DIR / "catalogue.json"
TREE_PATH = DISCOVERY_DIR / "tree.json"
GAP_QUEUE_PATH = DISCOVERY_DIR / "gap_queue.json"
USAGE_LEDGER_PATH = DISCOVERY_DIR / "usage_ledger.json"
FTS_DB_PATH = DISCOVERY_DIR / "exports" / "sprout_catalog.sqlite"
FIREHOSE_DIR = DISCOVERY_DIR / "firehose"
FIREHOSE_HOT_PATH = FIREHOSE_DIR / "box1_mirror" / "hot_candidates.jsonl"
FIREHOSE_SHARDS_DIR = FIREHOSE_DIR / "shards"
RECEIPTS_DIR = DISCOVERY_DIR / "receipts"
SKILLS_DIR = DISCOVERY_DIR / "skills"
LICENSE_CACHE_PATH = DISCOVERY_DIR / "license_cache.json"
LINK_ROUTER_PATH = SPROUT_DIR / "scripts" / "link-router.py"
OMNI_HARVESTER_PATH = SPROUT_DIR / "scripts" / "omni_harvester.py"
PIPELINE_COMPOSER_PATH = SPROUT_DIR / "scripts" / "pipeline_composer.py"
DEEP_DISCOVERY_PATH = SPROUT_DIR / "scripts" / "deep_discovery_engine.py"
MEGA_SYNC_PATH = Path(r"D:\chikkom\scripts\mega_sync.py")

PROTOCOL_VERSION = "2024-11-05"
SERVER_INFO = {"name": "sprout-os", "version": "3.2.0"}

_STOPWORDS = frozenset({
    "the", "and", "for", "with", "from", "that", "this", "into", "using", "use",
    "make", "build", "create", "fix", "need", "want", "how", "all", "can", "are",
    "not", "you", "your", "our", "any", "new", "app", "task", "agent", "tool",
    "tools", "repo", "repos", "find", "run", "get", "add", "show", "give", "help",
    "best", "good", "fast", "lightweight", "server", "servers", "an", "in", "on",
    "at", "of", "to", "by", "is", "it", "as", "or", "be", "my", "me", "we", "do",
    "up", "so", "no", "if",
})
_HEAVY_HINT_RE = re.compile(r"\b(docker|kubernetes|k8s|vllm|qemu|pytorch|cuda|electron|win11 vm|vmware)\b", re.I)
_LAG_MS_THRESHOLD = 5000

# --- sprout_evolve safety policy (added 2026-12-15) --------------------------
# Only these permissive SPDX ids may be promoted into the catalogue. Copyleft,
# unknown and unresolvable licenses are blocked and reported, never promoted.
_PERMISSIVE_SPDX = frozenset({
    "mit", "apache-2.0", "bsd-2-clause", "bsd-3-clause",
    "isc", "0bsd", "unlicense", "cc0-1.0",
})
_UNKNOWN_LICENSE_IDS = frozenset({"", "unknown", "noassertion", "none", "null"})
_GITHUB_REPO_RE = re.compile(
    r"^(?:https?://)?(?:www\.)?github\.com/([A-Za-z0-9][A-Za-z0-9._-]*)/([A-Za-z0-9][A-Za-z0-9._-]*)",
    re.I,
)
_GITHUB_NON_REPO_SEGMENTS = frozenset({
    "blob", "tree", "issues", "pull", "pulls", "releases", "actions",
    "wiki", "discussions", "raw", "commit", "commits",
})
_LICENSE_LOOKUP_TIMEOUT_S = 8

_SLUG_RE = re.compile(r"^[a-z0-9][a-z0-9._-]{0,80}$", re.IGNORECASE)


def _load_module(name: str, path: Path):
    spec = importlib.util.spec_from_file_location(name, str(path))
    if spec is None or spec.loader is None:
        raise RuntimeError(f"Cannot load module from {path}")
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


_LINK_ROUTER = _load_module("sprout_link_router", LINK_ROUTER_PATH)


def _load_json(path: Path, default: dict) -> dict:
    if not path.is_file():
        return dict(default)
    return json.loads(path.read_text(encoding="utf-8"))


def _tree_node_index() -> dict[str, dict]:
    raw_nodes = _load_json(TREE_PATH, {"nodes": []}).get("nodes", [])
    if isinstance(raw_nodes, dict):
        return raw_nodes
    idx: dict[str, dict] = {}
    for n in raw_nodes:
        if isinstance(n, dict) and n.get("canonical_id"):
            idx[str(n["canonical_id"]).lower()] = n
    return idx


def _log_gap_internal(query: str, reason: str = "search_miss") -> dict:
    q = query.strip().lower()
    if len(q) < 2:
        return {"logged": False}
    data = _load_json(GAP_QUEUE_PATH, {"schema_version": 1, "updated_at": "", "gaps": {}})
    gaps = data.setdefault("gaps", {})
    now = datetime.now(timezone.utc).isoformat()
    existing = gaps.get(q, {"query": q, "count": 0, "first_seen": now, "status": "pending", "reasons": []})
    existing["count"] = int(existing.get("count", 0)) + 1
    existing["last_seen"] = now
    existing["status"] = "pending" if existing.get("status") != "resolved" else "resolved"
    reasons = list(existing.get("reasons") or [])
    if reason and reason not in reasons:
        reasons.append(reason)
    existing["reasons"] = reasons[-5:]
    gaps[q] = existing
    data["updated_at"] = now
    GAP_QUEUE_PATH.write_text(json.dumps(data, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    return {"logged": True, "gap": existing}


def _merged_projects() -> list[dict]:
    cat = _load_json(CATALOGUE_PATH, {"projects": {}}).get("projects", {})
    tree_idx = _tree_node_index()
    rows: list[dict] = []
    for cid, entry in cat.items():
        node = tree_idx.get(str(cid).lower(), {})
        rows.append(
            {
                "canonical_id": cid,
                "name": entry.get("name", cid),
                "url": entry.get("url", ""),
                "category": entry.get("category", ""),
                "branch": entry.get("branch", ""),
                "integration_type": entry.get("integration_type", node.get("integration_type", "")),
                "score": entry.get("total_score", node.get("total_score")),
                "verdict": node.get("verdict") or entry.get("action", ""),
                "verdict_reason": node.get("verdict_reason", ""),
                "ram_footprint_mb": entry.get("ram_footprint_mb", node.get("ram_footprint_mb")),
                "license": entry.get("license", node.get("license", "unknown")),
                "integration_path": entry.get("integration_path", ""),
                "notes": entry.get("notes", ""),
            }
        )
    return rows


def _search_via_fts(query: str, category: str, verdict: str, limit: int) -> dict | None:
    if not FTS_DB_PATH.is_file() or not query:
        return None
    safe_terms = [re.sub(r"[^a-z0-9_.-]", "", t) for t in re.split(r"\s+", query.lower()) if t]
    safe_terms = [t for t in safe_terms if t]
    if not safe_terms:
        return None
    fts_expr = " AND ".join(f'"{t}"*' for t in safe_terms)
    try:
        conn = sqlite3.connect(str(FTS_DB_PATH))
        conn.row_factory = sqlite3.Row
        try:
            total = conn.execute("SELECT COUNT(*) FROM projects").fetchone()[0]
            sql = (
                "SELECT p.canonical_id, p.name, p.url, p.category, p.branch, p.score, "
                "p.verdict, p.ram_footprint_mb, p.license "
                "FROM projects_fts f JOIN projects p ON f.canonical_id = p.canonical_id "
                "WHERE projects_fts MATCH ?"
            )
            params: list[Any] = [fts_expr]
            if category:
                sql += " AND (LOWER(p.category) LIKE ? OR LOWER(p.branch) LIKE ?)"
                params.extend([f"%{category}%", f"%{category}%"])
            if verdict:
                sql += " AND LOWER(p.verdict) LIKE ?"
                params.append(f"%{verdict}%")
            sql += " ORDER BY bm25(projects_fts), p.score DESC LIMIT ?"
            params.append(limit)
            rows = conn.execute(sql, params).fetchall()
            if not rows:
                return None  # Let JSON OR-fallback handle fuzzy/partial matches
            matches = [
                {
                    "canonical_id": r["canonical_id"],
                    "name": r["name"],
                    "url": r["url"],
                    "category": r["category"],
                    "score": r["score"],
                    "verdict": r["verdict"],
                    "verdict_reason": "",
                    "ram_footprint_mb": r["ram_footprint_mb"],
                    "license": r["license"],
                    "integration_path": "",
                }
                for r in rows
            ]
            return {
                "engine": "sqlite_fts5",
                "total_catalogue": int(total),
                "matched_count": len(matches),
                "returned": len(matches),
                "gap_logged": False,
                "results": matches,
            }
        finally:
            conn.close()
    except Exception:
        return None


def _usage_map() -> dict[str, dict]:
    data = _load_json(USAGE_LEDGER_PATH, {"entries": {}})
    entries = data.get("entries") or {}
    return {str(k).lower(): v for k, v in entries.items() if isinstance(v, dict)}


def _utility_stats(target: str, umap: dict[str, dict]) -> tuple[int, bool]:
    """Return (ranking_delta, is_demoted) from real task outcomes & latency."""
    rec = umap.get(target.strip().lower())
    if not rec:
        return 0, False
    wins = int(rec.get("wins", 0))
    fails = int(rec.get("fails", 0))
    slow = int(rec.get("slow_count", 0))
    avg_ms = int(rec.get("avg_latency_ms", 0))
    delta = wins * 6 - fails * 12 - slow * 8
    demoted = (fails >= 2 and fails > wins) or (slow >= 2 and avg_ms > _LAG_MS_THRESHOLD)
    return delta, demoted


def _is_heavy_or_risky(ram_mb: Any, verdict: str) -> bool:
    v = str(verdict or "").upper()
    if "REJECT" in v or "QUARANTINE" in v:
        return True
    try:
        return int(ram_mb or 0) > 512
    except Exception:
        return False


def _extract_keywords(text: str, max_terms: int = 8) -> list[str]:
    raw = re.findall(r"[a-z0-9][a-z0-9._-]{1,32}", text.lower())
    out: list[str] = []
    seen: set[str] = set()
    for t in raw:
        t_clean = t.strip("._-")
        if len(t_clean) < 2 or t_clean in _STOPWORDS or t_clean in seen:
            continue
        seen.add(t_clean)
        out.append(t_clean)
        if len(out) >= max_terms:
            break
    return out


def _kw_hits(keywords: list[str], hay: str) -> int:
    count = 0
    for k in keywords:
        if len(k) <= 4:
            if re.search(rf"(?<![a-z0-9]){re.escape(k)}(?![a-z0-9])", hay):
                count += 1
        elif k in hay:
            count += 1
    return count


def _recency_points(pushed_at: Any) -> tuple[int, str]:
    """Recency signal for a firehose row (0-20). Undated or bogus dates score 0."""
    raw = str(pushed_at or "").strip()
    if not raw:
        return 0, "undated"
    try:
        day = datetime.fromisoformat(raw[:10]).date()
    except ValueError:
        return 0, "unparseable_date"
    age_days = (datetime.now(timezone.utc).date() - day).days
    if age_days < 0:
        return 0, "future_date"
    if age_days <= 30:
        return 20, "fresh_30d"
    if age_days <= 90:
        return 14, "recent_90d"
    if age_days <= 365:
        return 7, "within_year"
    return 2, "stale_over_year"


def _source_points(source: Any) -> tuple[int, str]:
    """Provenance trust for a firehose row (0-12)."""
    s = str(source or "").strip().lower()
    if s.startswith("awesome:"):
        return 12, "curated_list"
    if s in ("hn_show", "gharchive"):
        return 9, "community_signal"
    if s == "npm_mcp":
        return 8, "npm_mcp"
    if s.startswith("huggingface"):
        return 5, "huggingface"
    if s == "npm":
        return 4, "npm_bulk"
    return 3, "other"


def _desc_points(name: Any, description: Any) -> tuple[int, str]:
    """Description quality for a firehose row (0-12)."""
    desc = str(description or "").strip()
    if not desc:
        return 0, "missing"
    if len(desc) < 18:
        return 2, "thin"
    if desc.lower() == str(name or "").strip().lower():
        return 2, "duplicates_name"
    if len(desc) >= 80:
        return 12, "rich"
    return 8, "adequate"


def _rank_firehose_v2(row: dict, hit_n: int, name_hits: int) -> tuple[int, dict]:
    """Deterministic ranker used by sprout_evolve.

    The firehose `score` field is deliberately NOT used here: classify_repo()
    caps it at 83 because no row carries a license, which leaves ~51% of the
    lake tied at exactly 83, so it cannot break ties. Relevance stays dominant;
    recency, provenance and description quality break the ties.
    """
    rec_pts, rec_label = _recency_points(row.get("pushed_at"))
    src_pts, src_label = _source_points(row.get("source"))
    dsc_pts, dsc_label = _desc_points(row.get("name"), row.get("description"))
    points = hit_n * 40 + name_hits * 25 + rec_pts + src_pts + dsc_pts
    return points, {
        "keyword_hits": hit_n,
        "name_hits": name_hits,
        "recency": [rec_pts, rec_label],
        "source": [src_pts, src_label],
        "description": [dsc_pts, dsc_label],
    }


def _github_slug(canonical_id: Any, url: Any) -> str | None:
    """Return 'owner/repo' when a firehose row points at a GitHub repository."""
    for candidate in (canonical_id, url):
        m = _GITHUB_REPO_RE.match(str(candidate or "").strip())
        if not m:
            continue
        owner, repo = m.group(1), m.group(2).removesuffix(".git")
        if repo.lower() in _GITHUB_NON_REPO_SEGMENTS:
            continue
        return f"{owner}/{repo}"
    return None


def _load_license_cache() -> dict:
    data = _load_json(LICENSE_CACHE_PATH, {"schema_version": 1, "entries": {}})
    if not isinstance(data.get("entries"), dict):
        data["entries"] = {}
    return data


def _resolve_license(row: dict, cache: dict, budget: dict, allow_network: bool = True) -> dict:
    """Resolve an SPDX id for one firehose row.

    Order: row value -> local cache -> unauthenticated GitHub API (budgeted).
    Never raises; every failure mode is reported as a reason. Results are
    cached (including negatives) so repeated evolve runs stay cheap.
    """
    row_lic = str(row.get("license") or "").strip().lower()
    if row_lic not in _UNKNOWN_LICENSE_IDS:
        return {"spdx": row_lic, "source": "firehose_row", "reason": "row_license", "network": False}

    slug = _github_slug(row.get("canonical_id"), row.get("url"))
    if not slug:
        return {"spdx": "", "source": "none", "reason": "not_a_github_repo", "network": False}

    entries = cache.setdefault("entries", {})
    cached = entries.get(slug)
    if isinstance(cached, dict) and "spdx" in cached:
        budget["cache_hits"] = budget.get("cache_hits", 0) + 1
        return {
            "spdx": str(cached.get("spdx") or ""),
            "source": "license_cache",
            "reason": str(cached.get("reason") or "cached"),
            "network": False,
        }

    if not allow_network:
        return {"spdx": "", "source": "none", "reason": "network_disabled", "network": False}
    if budget.get("remaining", 0) <= 0:
        return {"spdx": "", "source": "none", "reason": "lookup_budget_exhausted", "network": False}

    budget["remaining"] = budget["remaining"] - 1
    budget["used"] = budget.get("used", 0) + 1

    spdx, reason, cacheable = "", "unknown", True
    req = urllib.request.Request(
        f"https://api.github.com/repos/{slug}",
        headers={
            "Accept": "application/vnd.github+json",
            "User-Agent": "sprout-os-license-resolver/1.0",
        },
    )
    try:
        with urllib.request.urlopen(req, timeout=_LICENSE_LOOKUP_TIMEOUT_S) as resp:
            payload = json.loads(resp.read(262144).decode("utf-8", "replace"))
        raw = ((payload.get("license") or {}) or {}).get("spdx_id")
        spdx = str(raw or "").strip().lower()
        if spdx in _UNKNOWN_LICENSE_IDS:
            reason = "github_noassertion" if spdx == "noassertion" else "github_reports_no_license"
            spdx = ""
        else:
            reason = "github_api"
    except urllib.error.HTTPError as exc:
        if exc.code == 404:
            reason = "repo_not_found"
        elif exc.code in (403, 429):
            reason, cacheable = "rate_limited", False
        else:
            reason, cacheable = f"http_{exc.code}", False
    except Exception as exc:  # DNS / timeout / parse failures
        reason, cacheable = f"error_{type(exc).__name__}", False

    if cacheable:
        entries[slug] = {
            "spdx": spdx,
            "reason": reason,
            "checked_at": datetime.now(timezone.utc).isoformat(),
        }
        budget["dirty"] = True
    return {"spdx": spdx, "source": "github_api", "reason": reason, "network": True}


def _search_firehose_local(
    keywords: list[str],
    limit: int = 5,
    max_rows_scan: int = 25000,
    ranker: Any = None,
    name_only: bool = False,
) -> list[dict]:
    """Zero-network scan over mirrored box1 hot_candidates + local gzipped shards.

    With name_only=True a row is considered only when a keyword appears in the
    repo NAME. sprout_evolve uses this: matching on the description as well let
    unrelated repos through (an MCP browser server matched the gap
    "branch protection" because its description said "anti-bot protection").
    """
    if not keywords:
        return []
    matches: list[tuple[int, dict]] = []
    seen: set[str] = set()
    scanned = 0

    def _consider(row: dict) -> None:
        cid = str(row.get("canonical_id") or "").lower()
        if not cid or cid in seen:
            return
        desc = str(row.get("description") or "")
        name = str(row.get("name") or cid)
        if _HEAVY_HINT_RE.search(f"{name} {desc}"):
            return
        name_hits = _kw_hits(keywords, name.lower())
        if name_only and name_hits == 0:
            return
        hay = f"{cid} {name} {desc} {row.get('category', '')}".lower()
        hit_n = _kw_hits(keywords, hay)
        if hit_n == 0:
            return
        seen.add(cid)
        score = int(row.get("score") or 0)
        entry = {
            "canonical_id": cid,
            "name": name,
            "url": row.get("url", ""),
            "category": row.get("category", ""),
            "score": score,
            "verdict": "FIREHOSE_CANDIDATE",
            "ram_footprint_mb": 48 if "mcp" in hay else 0,
            "license": row.get("license", "unknown"),
            "source": row.get("source", "firehose"),
            "description": desc[:220],
            "tier": "firehose_candidate",
        }
        if ranker is not None:
            rank, breakdown = ranker(row, hit_n, name_hits)
            entry["rank"] = rank
            entry["rank_breakdown"] = breakdown
        else:
            rank = hit_n * 40 + name_hits * 25 + score
        matches.append((rank, entry))

    if FIREHOSE_HOT_PATH.is_file():
        for ln in FIREHOSE_HOT_PATH.read_text(encoding="utf-8", errors="ignore").splitlines():
            if not ln.strip():
                continue
            scanned += 1
            try:
                _consider(json.loads(ln))
            except Exception:
                continue

    if FIREHOSE_SHARDS_DIR.is_dir() and len(matches) < limit * 4:
        for shard in sorted(FIREHOSE_SHARDS_DIR.rglob("*.jsonl.gz"), reverse=True):
            if scanned >= max_rows_scan:
                break
            try:
                with gzip.open(shard, "rt", encoding="utf-8", errors="ignore") as gz:
                    for ln in gz:
                        if scanned >= max_rows_scan:
                            break
                        scanned += 1
                        if not ln.strip():
                            continue
                        try:
                            _consider(json.loads(ln))
                        except Exception:
                            continue
            except Exception:
                continue

    matches.sort(key=lambda p: p[0], reverse=True)
    return [r for _, r in matches[:limit]]


def tool_search_repos(args: dict[str, Any]) -> dict:
    query = str(args.get("query") or "").strip().lower()
    category = str(args.get("category") or "").strip().lower()
    verdict = str(args.get("verdict") or "").strip().lower()
    include_heavy = bool(args.get("include_heavy", False))
    limit = max(1, min(int(args.get("limit") or 15), 50))
    use_json_only = bool(args.get("force_json", False))
    umap = _usage_map()

    def _rerank(items: list[dict]) -> list[dict]:
        ranked: list[tuple[int, dict]] = []
        for it in items:
            if not include_heavy and not verdict and _is_heavy_or_risky(it.get("ram_footprint_mb"), it.get("verdict", "")):
                continue
            delta, demoted = _utility_stats(str(it.get("canonical_id", "")), umap)
            if demoted and not include_heavy:
                continue
            it = dict(it)
            if delta:
                it["utility_delta"] = delta
            ranked.append((int(it.get("score") or 0) + delta, it))
        ranked.sort(key=lambda p: p[0], reverse=True)
        return [r for _, r in ranked[:limit]]

    if not use_json_only:
        fts_res = _search_via_fts(query, category, verdict, min(limit * 3, 60))
        if fts_res is not None:
            reranked = _rerank(fts_res["results"])
            if reranked:
                fts_res["results"] = reranked
                fts_res["returned"] = len(reranked)
                fts_res["anti_lag_filtered"] = not include_heavy
                return fts_res

    terms = [t for t in re.split(r"\s+", query) if t]

    projects = _merged_projects()
    scored: list[tuple[int, dict]] = []
    for row in projects:
        if category and category not in str(row["category"]).lower() and category not in str(row["branch"]).lower():
            continue
        if verdict and verdict not in str(row["verdict"]).lower():
            continue
        if not include_heavy and not verdict and _is_heavy_or_risky(row.get("ram_footprint_mb"), row.get("verdict", "")):
            continue
        delta, demoted = _utility_stats(str(row["canonical_id"]), umap)
        if demoted and not include_heavy:
            continue
        hay = " ".join(
            str(row.get(k, ""))
            for k in ("canonical_id", "name", "url", "category", "branch", "integration_type", "integration_path", "notes")
        ).lower()
        if terms and not all(t in hay for t in terms):
            partial = sum(1 for t in terms if t in hay)
            if partial == 0:
                continue
            relevance = partial * 10
        else:
            name_low = str(row["name"]).lower()
            relevance = 100 + sum(15 for t in terms if t in name_low)
        base_score = int(row["score"] or 0)
        scored.append((relevance * 100 + base_score + delta * 10, {**row, **({"utility_delta": delta} if delta else {})}))

    scored.sort(key=lambda pair: pair[0], reverse=True)
    matches = []
    for _, r in scored[:limit]:
        matches.append(
            {
                "canonical_id": r["canonical_id"],
                "name": r["name"],
                "url": r["url"],
                "category": r["category"],
                "score": r["score"],
                "verdict": r["verdict"],
                "verdict_reason": r["verdict_reason"],
                "ram_footprint_mb": r["ram_footprint_mb"],
                "license": r["license"],
                "integration_path": r["integration_path"],
                **({"utility_delta": r["utility_delta"]} if "utility_delta" in r else {}),
            }
        )
    auto_gap = None
    if query and not matches:
        auto_gap = _log_gap_internal(query, reason="zero_matches_in_search")
    return {
        "total_catalogue": len(projects),
        "matched_count": len(scored),
        "returned": len(matches),
        "anti_lag_filtered": not include_heavy,
        "gap_logged": bool(auto_gap and auto_gap.get("logged")),
        "results": matches,
    }


def tool_get_repo(args: dict[str, Any]) -> dict:
    needle = str(args.get("id_or_name") or "").strip().lower()
    if not needle:
        return {"error": "id_or_name is required"}
    projects = _merged_projects()
    exact = [p for p in projects if p["canonical_id"].lower() == needle or p["name"].lower() == needle]
    target = exact[0] if exact else next(
        (p for p in projects if needle in p["canonical_id"].lower() or needle in p["name"].lower()),
        None,
    )
    if target is None:
        return {"error": f"No repo/tool found matching '{needle}'"}
    route = _LINK_ROUTER.route_url(target["url"]) if target.get("url") else {}
    return {"project": target, "zero_ram_route": route}


def tool_route_url(args: dict[str, Any]) -> dict:
    target = str(args.get("url_or_query") or "").strip()
    mode = str(args.get("mode") or "auto").strip().lower()
    if mode not in ("auto", "transcript", "search"):
        mode = "auto"
    if not target:
        return {"error": "url_or_query is required"}
    return _LINK_ROUTER.route_url(target, mode=mode)


def _parse_frontmatter(md: str) -> dict[str, str]:
    if not md.startswith("---"):
        return {}
    parts = md.split("---", 2)
    if len(parts) < 3:
        return {}
    out: dict[str, str] = {}
    for line in parts[1].splitlines():
        if ":" in line:
            k, v = line.split(":", 1)
            out[k.strip()] = v.strip().strip('"').strip("'")
    return out


def tool_list_skills(args: dict[str, Any]) -> dict:
    query = str(args.get("query") or "").strip().lower()
    skills = []
    if SKILLS_DIR.is_dir():
        for sdir in sorted(SKILLS_DIR.iterdir()):
            skill_md = sdir / "SKILL.md"
            if not sdir.is_dir() or not skill_md.is_file():
                continue
            text = skill_md.read_text(encoding="utf-8", errors="ignore")
            meta = _parse_frontmatter(text)
            row = {
                "slug": sdir.name,
                "name": meta.get("name", f"sprout/{sdir.name}"),
                "description": meta.get("description", ""),
            }
            if query and query not in f"{row['slug']} {row['name']} {row['description']}".lower():
                continue
            skills.append(row)
    return {"count": len(skills), "skills": skills}


def tool_read_skill(args: dict[str, Any]) -> dict:
    raw_name = str(args.get("name") or "").strip()
    slug = raw_name.split("/")[-1] if raw_name.startswith("sprout/") else raw_name
    if not _SLUG_RE.match(slug):
        return {"error": f"Invalid skill name '{raw_name}'"}
    root_resolved = SKILLS_DIR.resolve()
    target = (SKILLS_DIR / slug / "SKILL.md").resolve()
    if not str(target).startswith(str(root_resolved) + "\\") and not str(target).startswith(str(root_resolved) + "/"):
        return {"error": "Path traversal blocked"}
    if not target.is_file():
        return {"error": f"Skill '{slug}' not found"}
    return {
        "slug": slug,
        "path": str(target),
        "content": target.read_text(encoding="utf-8", errors="replace"),
    }


def tool_gaps(_args: dict[str, Any]) -> dict:
    return _load_json(GAP_QUEUE_PATH, {"schema_version": 1, "updated_at": "", "gaps": {}})


def tool_log_gap(args: dict[str, Any]) -> dict:
    query = str(args.get("query") or "").strip()
    reason = str(args.get("reason") or "explicit_request").strip()
    if not query:
        return {"error": "query is required"}
    return _log_gap_internal(query, reason=reason)


def tool_hunt_now(args: dict[str, Any]) -> dict:
    query = str(args.get("query") or "").strip()
    limit = max(1, min(int(args.get("limit") or 6), 15))
    awesome = bool(args.get("awesome", False))
    hm = _load_module("sprout_omni_harvester", OMNI_HARVESTER_PATH)
    return hm.run_harvest(query=query, limit=limit, awesome=awesome)


def _record_usage_internal(target: str, outcome: str = "hit", notes: str = "", latency_ms: int | None = None) -> dict:
    key = target.strip().lower()
    if not key:
        return {"recorded": False}
    data = _load_json(USAGE_LEDGER_PATH, {"schema_version": 1, "updated_at": "", "entries": {}})
    entries = data.setdefault("entries", {})
    now = datetime.now(timezone.utc).isoformat()
    rec = entries.get(key, {
        "target": key, "hits": 0, "wins": 0, "fails": 0,
        "slow_count": 0, "latency_samples": 0, "avg_latency_ms": 0,
        "last_used": now, "notes": [],
    })
    if outcome == "win":
        rec["wins"] = int(rec.get("wins", 0)) + 1
    elif outcome == "fail":
        rec["fails"] = int(rec.get("fails", 0)) + 1
        _log_gap_internal(f"replacement for {key}", reason="tool_outcome_fail")
    elif outcome == "slow":
        rec["slow_count"] = int(rec.get("slow_count", 0)) + 1
        if int(rec["slow_count"]) >= 2:
            _log_gap_internal(f"faster alternative for {key}", reason="tool_outcome_slow")
    else:
        rec["hits"] = int(rec.get("hits", 0)) + 1
    if latency_ms is not None and latency_ms >= 0:
        prev_n = int(rec.get("latency_samples", 0))
        prev_avg = int(rec.get("avg_latency_ms", 0))
        rec["latency_samples"] = prev_n + 1
        rec["avg_latency_ms"] = int(round((prev_avg * prev_n + latency_ms) / (prev_n + 1)))
        if latency_ms > _LAG_MS_THRESHOLD and outcome != "slow":
            rec["slow_count"] = int(rec.get("slow_count", 0)) + 1
            if int(rec["slow_count"]) >= 2:
                _log_gap_internal(f"faster alternative for {key}", reason="auto_lag_threshold")
    rec["last_used"] = now
    if notes:
        rec["notes"] = (list(rec.get("notes") or []) + [notes[:160]])[-5:]
    entries[key] = rec
    data["updated_at"] = now
    USAGE_LEDGER_PATH.write_text(json.dumps(data, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    return {"recorded": True, "entry": rec}


def tool_record_outcome(args: dict[str, Any]) -> dict:
    target = str(args.get("target") or "").strip()
    outcome = str(args.get("outcome") or "win").strip().lower()
    if outcome not in ("win", "fail", "hit", "slow"):
        outcome = "hit"
    raw_lat = args.get("latency_ms")
    lat = int(raw_lat) if isinstance(raw_lat, (int, float)) and raw_lat >= 0 else None
    if not target:
        return {"error": "target is required"}
    return _record_usage_internal(target, outcome=outcome, notes=str(args.get("notes") or ""), latency_ms=lat)


def tool_task_kit(args: dict[str, Any]) -> dict:
    """Single-call zero-lag task router: returns only top efficient skills + repos + routes."""
    t0 = time.perf_counter()
    task = str(args.get("task") or "").strip()
    if not task:
        return {"error": "task is required"}
    max_repos = max(1, min(int(args.get("max_repos") or 5), 10))
    max_skills = max(1, min(int(args.get("max_skills") or 3), 6))
    include_heavy = bool(args.get("include_heavy", False))

    keywords = _extract_keywords(task, max_terms=8)
    umap = _usage_map()

    # 1. Rank 0-RAM validated skills
    skill_scored: list[tuple[int, dict]] = []
    if SKILLS_DIR.is_dir():
        for sdir in sorted(SKILLS_DIR.iterdir()):
            smd = sdir / "SKILL.md"
            if not sdir.is_dir() or not smd.is_file():
                continue
            meta = _parse_frontmatter(smd.read_text(encoding="utf-8", errors="ignore")[:1200])
            slug = sdir.name
            desc = meta.get("description", "")
            if "quarantined capability" in desc.lower():
                continue
            hay = f"{slug} {meta.get('name', '')} {desc}".lower()
            hits = _kw_hits(keywords, hay)
            if hits == 0:
                continue
            delta, demoted = _utility_stats(slug, umap)
            if demoted:
                continue
            name_hits = _kw_hits(keywords, slug.lower())
            skill_scored.append((hits * 30 + name_hits * 25 + delta * 5, {
                "slug": slug,
                "description": desc[:140],
                "ram_mb": 0,
            }))
    skill_scored.sort(key=lambda p: p[0], reverse=True)
    top_skills = [s for _, s in skill_scored[:max_skills]]

    # 2. Tier 1: curated catalogue (fast SQLite FTS5 + anti-lag + outcome boost)
    repos: list[dict] = []
    seen_ids: set[str] = set()
    tier1_q = " ".join(keywords[:3]) if keywords else task
    t1_res = tool_search_repos({"query": tier1_q, "limit": max_repos, "include_heavy": include_heavy})
    for r in t1_res.get("results") or []:
        cid = str(r.get("canonical_id") or "").lower()
        if cid in seen_ids:
            continue
        seen_ids.add(cid)
        repos.append({
            "canonical_id": r["canonical_id"],
            "name": r["name"],
            "url": r["url"],
            "verdict": r["verdict"],
            "ram_mb": r["ram_footprint_mb"],
            "score": r["score"],
            "tier": "curated_tier1",
        })

    # 3. Tier 2: ONLY if curated hits are sparse (<3), dip lazily into local firehose shards
    firehose_used = False
    if len(repos) < min(3, max_repos) and keywords:
        firehose_used = True
        fh_hits = _search_firehose_local(keywords, limit=max_repos - len(repos))
        for r in fh_hits:
            if r["canonical_id"] in seen_ids:
                continue
            seen_ids.add(r["canonical_id"])
            repos.append({
                "canonical_id": r["canonical_id"],
                "name": r["name"],
                "url": r["url"],
                "verdict": r["verdict"],
                "ram_mb": r["ram_footprint_mb"],
                "score": r["score"],
                "tier": "firehose_tier2",
                "note": "unexecuted metadata; inspect README/license before use",
            })

    gap_logged = False
    if not top_skills and not repos:
        gap_logged = bool(_log_gap_internal(" ".join(keywords[:4]) or task[:48], reason="task_kit_miss").get("logged"))

    routes = [
        {"id": r["canonical_id"], "gitingest": f"https://gitingest.com/{r['canonical_id'].removeprefix('github.com/')}"}
        for r in repos[:2]
        if str(r["canonical_id"]).startswith("github.com/")
    ]
    return {
        "task": task[:160],
        "keywords": keywords,
        "elapsed_ms": round((time.perf_counter() - t0) * 1000, 2),
        "hardware_guard": "<=512MB, non-demoted" if not include_heavy else "heavy_allowed",
        "firehose_fallback_used": firehose_used,
        "gap_logged": gap_logged,
        "skills": top_skills,
        "repos": repos[:max_repos],
        "zero_ram_routes": routes,
        "feedback_hint": "Call sprout_record_outcome(target, 'win'|'fail'|'slow', latency_ms=...) after task completes so Sprout-OS learns.",
    }


def tool_evolve(args: dict[str, Any]) -> dict:
    """Closed-loop self-improvement: demote lag/fail tools, resolve gaps from firehose, write receipt.

    Promotion is license-gated: a candidate is only written to the catalogue when
    its SPDX id resolves to a permissive license (see _PERMISSIVE_SPDX). Unknown,
    copyleft and unresolvable licenses are blocked and reported, never promoted.
    Relevance is name-gated: a gap only matches a repo whose NAME contains one of
    the gap keywords, so description-only coincidences cannot promote.
    """
    max_prom = max(1, min(int(args.get("max_promotions") or 10), 40))
    dry_run = bool(args.get("dry_run", False))
    raw_lookups = args.get("license_lookups")
    lookup_budget = max(0, min(20 if raw_lookups is None else int(raw_lookups), 60))
    now_iso = datetime.now(timezone.utc).isoformat()
    today = now_iso[:10]

    # 1. Metabolic audit: demote repeatedly failing or lagging tools
    umap = _usage_map()
    demoted_tools: list[dict] = []
    for k, rec in sorted(umap.items()):
        _, is_demoted = _utility_stats(k, umap)
        if is_demoted:
            demoted_tools.append({
                "target": k,
                "wins": int(rec.get("wins", 0)),
                "fails": int(rec.get("fails", 0)),
                "slow_count": int(rec.get("slow_count", 0)),
                "avg_latency_ms": int(rec.get("avg_latency_ms", 0)),
            })
            if not dry_run:
                _log_gap_internal(f"lightweight replacement for {k}", reason="metabolic_demotion")

    # 2. Match pending gaps against local zero-network firehose lake
    gq = _load_json(GAP_QUEUE_PATH, {"schema_version": 1, "updated_at": "", "gaps": {}})
    gaps = gq.get("gaps") or {}
    pending_keys = [k for k, v in gaps.items() if isinstance(v, dict) and v.get("status") == "pending"][:15]

    cat_data = _load_json(CATALOGUE_PATH, {"schema_version": 1, "projects": {}})
    projects = cat_data.setdefault("projects", {})

    license_cache = _load_license_cache()
    budget = {"remaining": lookup_budget, "used": 0, "cache_hits": 0, "dirty": False}

    promoted: list[dict] = []
    blocked_by_license: list[dict] = []
    gaps_resolved: list[str] = []
    for gkey in pending_keys:
        if len(promoted) >= max_prom:
            break
        kws = _extract_keywords(gkey, max_terms=6)
        if not kws:
            continue
        # name_only=True: a gap matches only a repo whose NAME contains a gap
        # keyword. Description-only matches promoted unrelated repos before
        # (mcpbrowser matched the gap "branch protection" via "anti-bot protection").
        # limit=8 (was 5): the license gate below rejects candidates, so we need
        # a slightly wider shortlist for a gap to still resolve.
        candidates = _search_firehose_local(kws, limit=8, ranker=_rank_firehose_v2, name_only=True)
        matched_any = False
        for c in candidates:
            cid = c["canonical_id"]
            if cid in projects or len(promoted) >= max_prom:
                continue
            if int(c.get("ram_footprint_mb") or 0) > 64:
                continue
            if len(str(c.get("description") or "")) < 18:
                continue
            lic = _resolve_license(c, license_cache, budget, allow_network=lookup_budget > 0)
            if lic["spdx"] not in _PERMISSIVE_SPDX:
                blocked_by_license.append({
                    "canonical_id": cid,
                    "gap": gkey,
                    "spdx": lic["spdx"] or "unknown",
                    "reason": lic["reason"],
                    "source": lic["source"],
                })
                continue
            entry = {
                "canonical_id": cid,
                "name": c["name"],
                "url": c["url"],
                "category": c["category"] or "Agents and orchestration",
                "branch": "self_evolved",
                "integration_type": "mcp_stdio" if "mcp" in (c.get("category") or "").lower() else "repo",
                "ram_footprint_mb": int(c.get("ram_footprint_mb") or 0),
                "age_label": "newly discovered",
                "integration_path": (
                    f"Self-evolved from firehose for gap '{gkey}' (unexecuted; license {lic['spdx']} "
                    f"verified via {lic['source']} — inspect README/permissions before running code)"
                ),
                "license": lic["spdx"],
                "license_verified": True,
                "license_source": lic["source"],
                "action": "Study",
                "scores": {
                    "agent_relevance": 18,
                    "capability_impact": 15,
                    "integration_feasibility": 13,
                    "reliability_maintenance": 10,
                    "documentation_examples": 7,
                    "security_privacy": 7,
                    "license_cost_fit": 4,
                },
                "total_score": 0,
                "source_stream": c.get("source", "firehose"),
                "notes": c.get("description", ""),
                "first_discovered": today,
                "last_verified": today,
            }
            entry["total_score"] = sum(entry["scores"].values())
            if not dry_run:
                projects[cid] = entry
            promoted.append({
                "canonical_id": cid,
                "gap": gkey,
                "ram_mb": entry["ram_footprint_mb"],
                "score": entry["total_score"],
                "license": lic["spdx"],
                "license_source": lic["source"],
                "rank": c.get("rank"),
            })
            matched_any = True
            break
        if matched_any:
            gaps_resolved.append(gkey)
            if not dry_run and gkey in gaps:
                gaps[gkey]["status"] = "resolved_via_firehose"
                gaps[gkey]["resolved_at"] = now_iso

    # Persist resolved licenses (including negatives) so later runs stay cheap.
    # Skipped on dry runs so a preview never mutates disk.
    if not dry_run and budget.get("dirty"):
        license_cache["updated_at"] = now_iso
        LICENSE_CACHE_PATH.write_text(
            json.dumps(license_cache, indent=2, ensure_ascii=False) + "\n", encoding="utf-8"
        )

    receipt_path = ""
    if not dry_run and (promoted or demoted_tools):
        if promoted:
            cat_data["updated_at"] = today
            CATALOGUE_PATH.write_text(json.dumps(cat_data, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
        if gaps_resolved:
            gq["updated_at"] = now_iso
            GAP_QUEUE_PATH.write_text(json.dumps(gq, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
        RECEIPTS_DIR.mkdir(parents=True, exist_ok=True)
        payload = {
            "timestamp": now_iso,
            "ranker": "firehose_v2",
            "license_policy": sorted(_PERMISSIVE_SPDX),
            "license_lookups_used": budget.get("used", 0),
            "license_cache_hits": budget.get("cache_hits", 0),
            "demoted_tools": demoted_tools,
            "gaps_resolved": gaps_resolved,
            "promoted": promoted,
            "blocked_by_license": blocked_by_license[:50],
            "blocked_by_license_count": len(blocked_by_license),
        }
        raw = json.dumps(payload, indent=2, ensure_ascii=False) + "\n"
        payload["receipt_sha256"] = hashlib.sha256(raw.encode("utf-8")).hexdigest()
        rfile = RECEIPTS_DIR / f"evolve_{datetime.now(timezone.utc).strftime('%Y%m%d-%H%M%S')}.json"
        rfile.write_text(json.dumps(payload, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
        receipt_path = str(rfile)

    return {
        "dry_run": dry_run,
        "ranker": "firehose_v2",
        "license_policy": sorted(_PERMISSIVE_SPDX),
        "license_lookups_used": budget.get("used", 0),
        "license_lookup_budget": lookup_budget,
        "license_cache_hits": budget.get("cache_hits", 0),
        "demoted_count": len(demoted_tools),
        "demoted_tools": demoted_tools,
        "gaps_checked": len(pending_keys),
        "gaps_resolved": gaps_resolved,
        "promoted_count": len(promoted),
        "promoted": promoted,
        "blocked_by_license_count": len(blocked_by_license),
        "blocked_by_license": blocked_by_license[:50],
        "receipt_path": receipt_path,
    }


def tool_utility_report(_args: dict[str, Any]) -> dict:
    data = _load_json(USAGE_LEDGER_PATH, {"schema_version": 1, "entries": {}})
    entries = list((data.get("entries") or {}).values())
    ranked = sorted(
        entries,
        key=lambda r: (int(r.get("wins", 0)) * 3 + int(r.get("hits", 0)) - int(r.get("fails", 0)) * 4),
        reverse=True,
    )
    failing = [r for r in entries if int(r.get("fails", 0)) > int(r.get("wins", 0))]
    return {
        "tracked_tools": len(entries),
        "top_winners": ranked[:10],
        "failing_candidates_for_replacement": failing[:10],
    }


def tool_compose_pipeline(args: dict[str, Any]) -> dict:
    goal = str(args.get("goal") or "").strip()
    if not goal:
        return {"error": "goal is required"}
    pc = _load_module("sprout_pipeline_composer", PIPELINE_COMPOSER_PATH)
    return pc.compose_pipeline(goal)


def tool_deep_research(args: dict[str, Any]) -> dict:
    topic = str(args.get("topic") or "").strip()
    limit = max(1, min(int(args.get("limit") or 5), 10))
    if not topic:
        return {"error": "topic is required"}
    dd = _load_module("sprout_deep_discovery", DEEP_DISCOVERY_PATH)
    return dd.run_deep_discovery(topic, limit=limit, write_report=True)


def tool_status(_args: dict[str, Any]) -> dict:
    if MEGA_SYNC_PATH.is_file():
        ms = _load_module("mega_sync_mod", MEGA_SYNC_PATH)
        return ms.build_status()
    tree = _load_json(TREE_PATH, {})
    return {
        "sprout_dir": str(SPROUT_DIR),
        "tree_counts": tree.get("counts", {}),
        "skills_count": len(tool_list_skills({})["skills"]),
    }


TOOLS = [
    {
        "name": "sprout_search_repos",
        "description": "Search Sprout-OS repos with anti-hype scores, 8 GB RAM / MX130 anti-lag filtering, and outcome-weighted ranking (winners boosted, failing/slow tools demoted).",
        "inputSchema": {
            "type": "object",
            "properties": {
                "query": {"type": "string", "description": "Keywords (e.g. 'mcp', 'browser', 'youtube', 'free llm', 'rust')"},
                "category": {"type": "string", "description": "Optional category or branch filter"},
                "verdict": {"type": "string", "description": "Optional verdict filter (ALREADY_LIVE, AUTO_GRAFT, STAGE_ON_DEMAND, SKIP_OVERLAP, REJECT_HW_OR_RISK)"},
                "include_heavy": {"type": "boolean", "default": False, "description": "Include >512 MB RAM or demoted tools (default false to prevent lag)"},
                "limit": {"type": "integer", "minimum": 1, "maximum": 50, "default": 15},
            },
        },
    },
    {
        "name": "sprout_get_repo",
        "description": "Get the full Sprout-OS card and zero-RAM routes (gitingest.com, gitmcp.io, grep.app, repomix) for a single repo or tool.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "id_or_name": {"type": "string", "description": "Canonical ID or project name (e.g. 'storytold/craft-anything' or 'repomix')"},
            },
            "required": ["id_or_name"],
        },
    },
    {
        "name": "sprout_route_url",
        "description": "Route any YouTube video/Short, GitHub repo URL, web/PDF URL, or search query to the lightest free zero-RAM tool.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "url_or_query": {"type": "string", "description": "URL or search query"},
                "mode": {"type": "string", "enum": ["auto", "transcript", "search"], "default": "auto"},
            },
            "required": ["url_or_query"],
        },
    },
    {
        "name": "sprout_list_skills",
        "description": "List or search Sprout-OS's 35+ validated zero-RAM SKILL.md capability guides.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "query": {"type": "string", "description": "Optional filter keyword"},
            },
        },
    },
    {
        "name": "sprout_read_skill",
        "description": "Read the full Markdown body of a validated Sprout-OS skill by slug (e.g. 'video-web-vision-router' or 'sprout/free-coding-cli-stack').",
        "inputSchema": {
            "type": "object",
            "properties": {
                "name": {"type": "string", "description": "Skill slug"},
            },
            "required": ["name"],
        },
    },
    {
        "name": "sprout_gaps",
        "description": "View queued missing-capability gaps automatically captured when searches miss.",
        "inputSchema": {"type": "object", "properties": {}},
    },
    {
        "name": "sprout_log_gap",
        "description": "Log a missing capability/tool need into gap_queue.json so Sprout-OS hunts it next.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "query": {"type": "string", "description": "Missing tool or capability keywords"},
                "reason": {"type": "string", "description": "Why the agent needed it"},
            },
            "required": ["query"],
        },
    },
    {
        "name": "sprout_hunt_now",
        "description": "Run the multi-source zero-key harvester live (Show HN, npm MCP, Hugging Face, GitHub API, optional awesome-lists), ingest new tools, and re-evaluate the capability tree.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "query": {"type": "string", "description": "Optional targeted hunt query (defaults to pending gaps + fresh AI/MCP)"},
                "limit": {"type": "integer", "minimum": 1, "maximum": 15, "default": 6},
                "awesome": {"type": "boolean", "default": False},
            },
        },
    },
    {
        "name": "sprout_record_outcome",
        "description": "Record real task outcome ('win', 'fail', 'slow', or 'hit') and optional latency_ms into usage_ledger.json. Repeated failures or >5s lag auto-demote the tool and queue a replacement hunt.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "target": {"type": "string", "description": "Repo canonical ID or skill slug"},
                "outcome": {"type": "string", "enum": ["win", "fail", "slow", "hit"], "default": "win"},
                "latency_ms": {"type": "integer", "minimum": 0, "description": "Optional execution latency in milliseconds"},
                "notes": {"type": "string"},
            },
            "required": ["target"],
        },
    },
    {
        "name": "sprout_task_kit",
        "description": "ONE-CALL zero-lag task router: given any task, returns only top <=3 validated 0 MB skills + <=5 hardware-safe non-demoted repos (Tier 1 curated first, Tier 2 firehose fallback only if sparse) + zero-RAM routes.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "task": {"type": "string", "description": "Natural-language task assigned to the agent"},
                "max_repos": {"type": "integer", "minimum": 1, "maximum": 10, "default": 5},
                "max_skills": {"type": "integer", "minimum": 1, "maximum": 6, "default": 3},
                "include_heavy": {"type": "boolean", "default": False},
            },
            "required": ["task"],
        },
    },
    {
        "name": "sprout_evolve",
        "description": "Run one safe closed-loop self-improvement cycle: demotes failing/lagging tools, fills pending capability gaps from local firehose shards (0-64 MB, anti-hype), batch-promotes winners into catalogue.json, and writes a SHA-256 receipt. Promotion is license-gated: only permissive SPDX ids (MIT, Apache-2.0, BSD-2/3-Clause, ISC, 0BSD, Unlicense, CC0-1.0) are promoted; unknown/copyleft/unresolvable licenses are blocked and reported. Relevance is name-gated: a gap only matches a repo whose name contains a gap keyword.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "max_promotions": {"type": "integer", "minimum": 1, "maximum": 40, "default": 10},
                "dry_run": {"type": "boolean", "default": False},
                "license_lookups": {
                    "type": "integer",
                    "minimum": 0,
                    "maximum": 60,
                    "default": 20,
                    "description": "Max unauthenticated GitHub license lookups this run (60/hr ceiling; 0 = offline, nothing can promote). Results are cached.",
                },
            },
        },
    },
    {
        "name": "sprout_utility_report",
        "description": "Report winning tools vs. failing tools needing replacement from usage_ledger.json.",
        "inputSchema": {"type": "object", "properties": {}},
    },
    {
        "name": "sprout_compose_pipeline",
        "description": "Compose an ordered minimal-RAM multi-tool pipeline for any goal within 8 GB RAM / 2 GB MX130 VRAM and the 5-stdio MCP cap.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "goal": {"type": "string", "description": "Project or task goal"},
            },
            "required": ["goal"],
        },
    },
    {
        "name": "sprout_deep_research",
        "description": "Run the all-domain Universal Deep Discovery Engine (18-axis keyword expansion + Wikipedia, arXiv, HN, GitHub, npm, Hugging Face) and save a verified Markdown Intelligence Report.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "topic": {"type": "string", "description": "Any domain, technology, idea, or question"},
                "limit": {"type": "integer", "minimum": 1, "maximum": 10, "default": 5},
            },
            "required": ["topic"],
        },
    },
    {
        "name": "sprout_status",
        "description": "Return live host RAM, endpoint health (:8001, :8002, :8090, :11434, :3000), Mega Agent sync state, gateway hashes, Ollama models, and Sprout-OS tree counts.",
        "inputSchema": {
            "type": "object",
            "properties": {},
        },
    },
]

DISPATCH = {
    "sprout_search_repos": tool_search_repos,
    "sprout_get_repo": tool_get_repo,
    "sprout_route_url": tool_route_url,
    "sprout_list_skills": tool_list_skills,
    "sprout_read_skill": tool_read_skill,
    "sprout_gaps": tool_gaps,
    "sprout_log_gap": tool_log_gap,
    "sprout_hunt_now": tool_hunt_now,
    "sprout_record_outcome": tool_record_outcome,
    "sprout_task_kit": tool_task_kit,
    "sprout_evolve": tool_evolve,
    "sprout_utility_report": tool_utility_report,
    "sprout_compose_pipeline": tool_compose_pipeline,
    "sprout_deep_research": tool_deep_research,
    "sprout_status": tool_status,
}


def handle_message(msg: dict[str, Any]) -> dict[str, Any] | None:
    msg_id = msg.get("id")
    method = msg.get("method", "")
    params = msg.get("params") or {}

    if method == "notifications/initialized" or msg_id is None:
        return None
    if method == "initialize":
        return {
            "jsonrpc": "2.0",
            "id": msg_id,
            "result": {
                "protocolVersion": params.get("protocolVersion") or PROTOCOL_VERSION,
                "capabilities": {"tools": {}},
                "serverInfo": SERVER_INFO,
            },
        }
    if method == "ping":
        return {"jsonrpc": "2.0", "id": msg_id, "result": {}}
    if method == "tools/list":
        return {"jsonrpc": "2.0", "id": msg_id, "result": {"tools": TOOLS}}
    if method == "tools/call":
        name = params.get("name", "")
        fn = DISPATCH.get(name)
        if fn is None:
            return {
                "jsonrpc": "2.0",
                "id": msg_id,
                "error": {"code": -32602, "message": f"Unknown tool: {name}"},
            }
        try:
            data = fn(params.get("arguments") or {})
            is_err = isinstance(data, dict) and "error" in data and len(data) == 1
            return {
                "jsonrpc": "2.0",
                "id": msg_id,
                "result": {
                    "content": [{"type": "text", "text": json.dumps(data, indent=2, ensure_ascii=False)}],
                    "isError": is_err,
                },
            }
        except Exception as exc:
            return {
                "jsonrpc": "2.0",
                "id": msg_id,
                "result": {
                    "content": [{"type": "text", "text": json.dumps({"error": f"{type(exc).__name__}: {exc}"})}],
                    "isError": True,
                },
            }
    return {
        "jsonrpc": "2.0",
        "id": msg_id,
        "error": {"code": -32601, "message": f"Method not found: {method}"},
    }


def main() -> int:
    for line in sys.stdin:
        raw = line.strip()
        if not raw:
            continue
        try:
            msg = json.loads(raw)
        except json.JSONDecodeError as exc:
            err = {"jsonrpc": "2.0", "id": None, "error": {"code": -32700, "message": str(exc)}}
            sys.stdout.write(json.dumps(err) + "\n")
            sys.stdout.flush()
            continue
        resp = handle_message(msg)
        if resp is not None:
            sys.stdout.write(json.dumps(resp, ensure_ascii=False) + "\n")
            sys.stdout.flush()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
