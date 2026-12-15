#!/usr/bin/env python3
"""Sprout-OS MCP Server (stdio, JSON-RPC 2.0, stdlib-only, <20 MB RAM).

Exposes Sprout-OS's 457+ catalogued GitHub repos, hardware verdicts,
35+ validated SKILL.md skills, zero-RAM URL router, and live laptop/gateway
status to Antigravity, Claude Code, Codex CLI, and Mega Agent.

No secrets logged. Never mutates host files or executes untrusted repo code.
"""

from __future__ import annotations

import importlib.util
import json
import re
import sqlite3
import sys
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
SKILLS_DIR = DISCOVERY_DIR / "skills"
LINK_ROUTER_PATH = SPROUT_DIR / "scripts" / "link-router.py"
OMNI_HARVESTER_PATH = SPROUT_DIR / "scripts" / "omni_harvester.py"
PIPELINE_COMPOSER_PATH = SPROUT_DIR / "scripts" / "pipeline_composer.py"
DEEP_DISCOVERY_PATH = SPROUT_DIR / "scripts" / "deep_discovery_engine.py"
MEGA_SYNC_PATH = Path(r"D:\chikkom\scripts\mega_sync.py")

PROTOCOL_VERSION = "2024-11-05"
SERVER_INFO = {"name": "sprout-os", "version": "3.1.0"}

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


def tool_search_repos(args: dict[str, Any]) -> dict:
    query = str(args.get("query") or "").strip().lower()
    category = str(args.get("category") or "").strip().lower()
    verdict = str(args.get("verdict") or "").strip().lower()
    limit = max(1, min(int(args.get("limit") or 15), 50))
    use_json_only = bool(args.get("force_json", False))

    if not use_json_only:
        fts_res = _search_via_fts(query, category, verdict, limit)
        if fts_res is not None:
            return fts_res

    terms = [t for t in re.split(r"\s+", query) if t]

    projects = _merged_projects()
    scored: list[tuple[int, dict]] = []
    for row in projects:
        if category and category not in str(row["category"]).lower() and category not in str(row["branch"]).lower():
            continue
        if verdict and verdict not in str(row["verdict"]).lower():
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
        scored.append((relevance * 100 + base_score, row))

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
            }
        )
    auto_gap = None
    if query and not matches:
        auto_gap = _log_gap_internal(query, reason="zero_matches_in_search")
    return {
        "total_catalogue": len(projects),
        "matched_count": len(scored),
        "returned": len(matches),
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


def _record_usage_internal(target: str, outcome: str = "hit", notes: str = "") -> dict:
    key = target.strip().lower()
    if not key:
        return {"recorded": False}
    data = _load_json(USAGE_LEDGER_PATH, {"schema_version": 1, "updated_at": "", "entries": {}})
    entries = data.setdefault("entries", {})
    now = datetime.now(timezone.utc).isoformat()
    rec = entries.get(key, {"target": key, "hits": 0, "wins": 0, "fails": 0, "last_used": now, "notes": []})
    if outcome == "win":
        rec["wins"] = int(rec.get("wins", 0)) + 1
    elif outcome == "fail":
        rec["fails"] = int(rec.get("fails", 0)) + 1
        _log_gap_internal(f"replacement for {key}", reason="tool_outcome_fail")
    else:
        rec["hits"] = int(rec.get("hits", 0)) + 1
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
    if outcome not in ("win", "fail", "hit"):
        outcome = "hit"
    if not target:
        return {"error": "target is required"}
    return _record_usage_internal(target, outcome=outcome, notes=str(args.get("notes") or ""))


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
        "description": "Search all 457+ GitHub repos, MCP servers, CLIs, APIs, and models catalogued in Sprout-OS with anti-hype scores and 8 GB RAM / MX130 hardware verdicts.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "query": {"type": "string", "description": "Keywords (e.g. 'mcp', 'browser', 'youtube', 'free llm', 'rust')"},
                "category": {"type": "string", "description": "Optional category or branch filter"},
                "verdict": {"type": "string", "description": "Optional verdict filter (ALREADY_LIVE, AUTO_GRAFT, STAGE_ON_DEMAND, SKIP_OVERLAP, REJECT_HW_OR_RISK)"},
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
        "description": "Record real task outcome ('win', 'fail', or 'hit') for a repo or skill into usage_ledger.json. Failures auto-queue a replacement hunt in gap_queue.json.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "target": {"type": "string", "description": "Repo canonical ID or skill slug"},
                "outcome": {"type": "string", "enum": ["win", "fail", "hit"], "default": "win"},
                "notes": {"type": "string"},
            },
            "required": ["target"],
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
