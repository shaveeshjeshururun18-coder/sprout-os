#!/usr/bin/env python3
"""Multi-Source Zero-Key Discovery Harvester for Sprout-OS.

Expands discovery far beyond basic GitHub search by harvesting live signals from:
  1. Hacker News (Algolia Show HN API — zero key)
  2. npm Registry (live MCP packages — zero key)
  3. Hugging Face Hub (trending models & Spaces — zero key)
  4. GitHub Repositories API (targeted gap-queue hunting — optional GITHUB_TOKEN)
  5. Awesome-List raw Markdown link extraction (zero-RAM diffing)

Automatically consumes pending capability gaps from docs/discovery/gap_queue.json,
deduplicates against catalogue.json, scores honestly (0 points for raw stars),
never executes untrusted code, and triggers capability_tree.py evaluate.
"""

from __future__ import annotations

import argparse
import json
import os
import re
import subprocess
import sys
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

SPROUT_DIR = Path(__file__).resolve().parent.parent
DISCOVERY_DIR = SPROUT_DIR / "docs" / "discovery"
SCRIPTS_DIR = DISCOVERY_DIR / "scripts"
GAP_QUEUE_PATH = DISCOVERY_DIR / "gap_queue.json"
HARVEST_LOG_PATH = DISCOVERY_DIR / "last_harvest.json"

sys.path.insert(0, str(SCRIPTS_DIR))
import discovery_store as ds  # type: ignore

UA = "sprout-os-harvester/2.0 (local-first; zero-ram)"
GITHUB_REPO_RE = re.compile(r"https?://github\.com/([A-Za-z0-9_.-]+)/([A-Za-z0-9_.-]+)")

AWESOME_RAW_URLS = [
    ("awesome-free-llm-apis", "https://raw.githubusercontent.com/mnfst/awesome-free-llm-apis/main/README.md"),
    ("free-llm-api-resources", "https://raw.githubusercontent.com/cheahjs/free-llm-api-resources/main/README.md"),
    ("awesome-mcp-servers", "https://raw.githubusercontent.com/punkpeye/awesome-mcp-servers/main/README.md"),
    ("awesome-agent-skills-security", "https://raw.githubusercontent.com/llmsecurity/awesome-agent-skills-security/main/README.md"),
    ("awesome-sandbox", "https://raw.githubusercontent.com/restyler/awesome-sandbox/main/README.md"),
]


def _get_json(url: str, timeout: float = 10.0, headers: dict | None = None) -> dict | list:
    h = {"User-Agent": UA, "Accept": "application/json"}
    if headers:
        h.update(headers)
    req = urllib.request.Request(url, headers=h)
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return json.loads(r.read().decode("utf-8", errors="replace"))


def _get_text(url: str, timeout: float = 10.0) -> str:
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.read(300_000).decode("utf-8", errors="replace")


def _clean_gh_url(owner: str, repo: str) -> str:
    repo = repo.rstrip(".,;:)\"'>]").removesuffix(".git")
    return f"https://github.com/{owner}/{repo}"


def _heuristic_score(source: str, has_desc: bool, is_mcp_or_skill: bool, is_light: bool) -> dict[str, int]:
    """Anti-hype honest baseline rubric (0 points for GitHub stars/forks!)."""
    return {
        "agent_relevance": 21 if is_mcp_or_skill else 17,
        "capability_impact": 16 if is_mcp_or_skill else 14,
        "integration_feasibility": 13 if is_light else 9,
        "reliability_maintenance": 10 if source in ("npm_mcp", "github_api", "huggingface") else 9,
        "documentation_examples": 8 if has_desc else 5,
        "security_privacy": 7,  # unverified until static scan / quarantine review
        "license_cost_fit": 4,
    }


def _infer_type_and_ram(name: str, desc: str, source: str) -> tuple[str, int]:
    low = f"{name} {desc}".lower()
    if any(k in low for k in ("docker", "kubernetes", "vllm", "win11 vm", "qemu", "pytorch", "cuda", "transformers")):
        return ("heavy_runtime", 2048)
    if any(k in low for k in ("electron", "desktop app", "tauri", ".exe", ".dmg")):
        return ("desktop_app", 512)
    if "skill.md" in low or "agent skill" in low or "awesome-" in low or "free-llm" in low:
        return ("skill", 0)
    if source == "npm_mcp" or ("mcp" in low and ("npx" in low or "server" in low or "remote" in low)):
        if "remote" in low or "http" in low and "stdio" not in low:
            return ("remote_mcp", 0)
        return ("mcp_stdio", 48)
    if source == "huggingface":
        return ("cloud_model", 0)
    if "cli" in low:
        return ("cli_wrapper", 0)
    return ("repo", 0)


def harvest_hn_show(query: str, limit: int = 8) -> list[dict]:
    q = urllib.parse.quote_plus(query or "AI agent OR MCP")
    url = f"https://hn.algolia.com/api/v1/search_by_date?tags=show_hn&query={q}&hitsPerPage={max(1, min(limit, 25))}"
    data = _get_json(url)
    out = []
    for h in (data.get("hits") if isinstance(data, dict) else []) or []:
        link = (h.get("url") or "").strip()
        if not link.startswith("http"):
            continue
        title = (h.get("title") or "").strip()
        out.append({
            "source": "hn_show",
            "name": title[:90],
            "url": link,
            "desc": f"Show HN ({h.get('created_at', '')[:10]}) — {title}",
            "license": "unknown",
            "category": "Agents and orchestration",
            "branch": "community_fresh",
        })
    return out


def harvest_npm_mcp(query: str = "mcp server", limit: int = 10) -> list[dict]:
    q = urllib.parse.quote_plus(query)
    url = f"https://registry.npmjs.org/-/v1/search?text={q}&size={max(1, min(limit, 25))}"
    data = _get_json(url)
    out = []
    for obj in (data.get("objects") if isinstance(data, dict) else []) or []:
        pkg = obj.get("package") or {}
        links = pkg.get("links") or {}
        repo = (links.get("repository") or links.get("homepage") or links.get("npm") or "").strip()
        repo = re.sub(r"^git\+", "", repo).removesuffix(".git")
        if repo.startswith("ssh://git@github.com/"):
            repo = repo.replace("ssh://git@github.com/", "https://github.com/")
        if not repo.startswith("http"):
            continue
        name = pkg.get("name") or repo
        desc = (pkg.get("description") or "").strip()
        date = (pkg.get("date") or "")[:10]
        out.append({
            "source": "npm_mcp",
            "name": name,
            "url": repo,
            "desc": f"npm MCP ({date}): {desc}"[:280],
            "license": "unknown",
            "category": "MCP and tool ecosystems",
            "branch": "mcp_packages",
        })
    return out


def harvest_huggingface(query: str = "", limit: int = 8) -> list[dict]:
    params = f"sort=likes7d&direction=-1&limit={max(1, min(limit, 20))}"
    if query:
        params = f"search={urllib.parse.quote_plus(query)}&{params}"
    url = f"https://huggingface.co/api/models?{params}"
    data = _get_json(url)
    out = []
    for m in (data if isinstance(data, list) else [])[:limit]:
        mid = m.get("id") or m.get("modelId") or ""
        if not mid:
            continue
        pipeline = m.get("pipeline_tag") or "model"
        out.append({
            "source": "huggingface",
            "name": mid,
            "url": f"https://huggingface.co/{mid}",
            "desc": f"Hugging Face trending ({pipeline}) — verify weight size before local download.",
            "license": "unknown",
            "category": "Models and data",
            "branch": "ai_hubs",
        })
    return out


def harvest_github_api(query: str, limit: int = 8) -> list[dict]:
    # Require a non-empty description and filter trivial profile/junk repos while keeping 0 star bias in rubric
    raw_q = query.strip()
    scoped_q = f"{raw_q} fork:false" if "fork:" not in raw_q else raw_q
    q = urllib.parse.quote_plus(scoped_q)
    url = f"https://api.github.com/search/repositories?q={q}&sort=updated&order=desc&per_page={max(1, min(limit * 2, 30))}"
    headers = {"Accept": "application/vnd.github+json"}
    token = os.environ.get("GITHUB_TOKEN") or ""
    if token:
        headers["Authorization"] = f"Bearer {token}"
    data = _get_json(url, headers=headers)
    out = []
    for it in (data.get("items") if isinstance(data, dict) else []) or []:
        link = (it.get("html_url") or "").strip()
        desc = (it.get("description") or "").strip()
        full_name = (it.get("full_name") or "").strip()
        owner, _, rname = full_name.partition("/")
        if not link or not desc or len(desc) < 18 or (owner and owner.lower() == rname.lower()):
            continue
        lic = ((it.get("license") or {}).get("spdx_id")) or "unknown"
        if lic == "NOASSERTION":
            lic = "unknown"
        pushed = (it.get("pushed_at") or "")[:10]
        out.append({
            "source": "github_api",
            "name": full_name or link,
            "url": link,
            "desc": f"GitHub API (pushed {pushed}): {desc}"[:280],
            "license": lic,
            "category": "Agents and orchestration",
            "branch": "gap_hunted",
        })
        if len(out) >= limit:
            break
    return out


def harvest_awesome_lists(limit_per_list: int = 12) -> list[dict]:
    out = []
    seen: set[str] = set()
    for label, raw_url in AWESOME_RAW_URLS:
        try:
            md = _get_text(raw_url)
        except Exception:
            continue
        count = 0
        for owner, repo in GITHUB_REPO_RE.findall(md):
            clean = _clean_gh_url(owner, repo)
            key = ds.canonical_key(clean)
            if key in seen or owner.lower() in ("github", "sponsors", "topics", "features", "settings"):
                continue
            seen.add(key)
            out.append({
                "source": f"awesome:{label}",
                "name": f"{owner}/{repo.removesuffix('.git')}",
                "url": clean,
                "desc": f"Extracted from curated list {label} (static README scan — inspect before executing).",
                "license": "unknown",
                "category": "Models and data",
                "branch": "llm_routing",
            })
            count += 1
            if count >= limit_per_list:
                break
    return out


def load_gap_queue() -> dict:
    if not GAP_QUEUE_PATH.is_file():
        return {"schema_version": 1, "updated_at": "", "gaps": {}}
    return json.loads(GAP_QUEUE_PATH.read_text(encoding="utf-8"))


def save_gap_queue(data: dict) -> None:
    data["updated_at"] = datetime.now(timezone.utc).isoformat()
    GAP_QUEUE_PATH.write_text(json.dumps(data, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")


def ingest_candidates(candidates: list[dict], dry_run: bool = False) -> dict:
    cat = json.loads(ds.CATALOGUE_PATH.read_text(encoding="utf-8")).get("projects", {})
    added, skipped_existing = [], []
    seen_batch: set[str] = set()
    for c in candidates:
        key = ds.canonical_key(c["url"])
        if key in cat or key in seen_batch:
            skipped_existing.append(key)
            continue
        seen_batch.add(key)
        itype, ram = _infer_type_and_ram(c["name"], c["desc"], c["source"])
        is_mcp_skill = itype in ("skill", "mcp_stdio", "remote_mcp", "cli_wrapper")
        scores = _heuristic_score(c["source"], bool(c["desc"]), is_mcp_skill, ram <= 64)
        entry = {
            "name": c["name"],
            "url": c["url"],
            "category": c["category"],
            "branch": c["branch"],
            "integration_type": itype,
            "ram_footprint_mb": ram,
            "age_label": "newly discovered",
            "integration_path": f"Auto-harvested via {c['source']} (unexecuted; verify README/license/permissions)",
            "license": c["license"],
            "action": "Study" if sum(scores.values()) < 78 else "Prototype/test",
            "scores": scores,
            "source_stream": c["source"],
            "notes": c["desc"],
        }
        if not dry_run:
            ds.upsert_project(entry)
        added.append({"id": key, "name": c["name"], "source": c["source"], "type": itype, "ram_mb": ram})
    return {"added_count": len(added), "skipped_existing": len(skipped_existing), "added": added}


def run_harvest(query: str = "", limit: int = 8, include_gaps: bool = True, awesome: bool = False, dry_run: bool = False) -> dict:
    errors: dict[str, str] = {}
    all_candidates: list[dict] = []
    queries = [query] if query else []

    gaps_consumed: list[str] = []
    if include_gaps and not query:
        gq = load_gap_queue()
        pending = [k for k, v in gq.get("gaps", {}).items() if v.get("status") == "pending"][:3]
        queries.extend(pending)
        gaps_consumed = pending

    if not queries:
        queries = ["AI agent OR MCP"]

    for q in queries:
        for label, fn in (
            ("hn_show", lambda qq=q: harvest_hn_show(qq, limit=limit)),
            ("npm_mcp", lambda qq=q: harvest_npm_mcp(f"mcp {qq}", limit=limit)),
            ("huggingface", lambda qq=q: harvest_huggingface(qq if query else "", limit=min(limit, 6))),
            ("github_api", lambda qq=q: harvest_github_api(qq, limit=limit)),
        ):
            try:
                all_candidates.extend(fn())
            except Exception as exc:
                errors[f"{label}:{q}"] = f"{type(exc).__name__}: {exc}"

    if awesome:
        try:
            all_candidates.extend(harvest_awesome_lists(limit_per_list=limit))
        except Exception as exc:
            errors["awesome_lists"] = f"{type(exc).__name__}: {exc}"

    result = ingest_candidates(all_candidates, dry_run=dry_run)
    tree_summary = None
    if not dry_run and result["added_count"] > 0:
        proc = subprocess.run(
            [sys.executable, str(SCRIPTS_DIR / "capability_tree.py"), "evaluate"],
            capture_output=True,
            text=True,
            timeout=30,
        )
        if proc.returncode == 0:
            try:
                tree_summary = json.loads(proc.stdout)
            except Exception:
                tree_summary = {"raw": proc.stdout[:300]}

    if not dry_run and gaps_consumed:
        gq = load_gap_queue()
        for g in gaps_consumed:
            if g in gq.get("gaps", {}):
                gq["gaps"][g]["status"] = "hunted"
                gq["gaps"][g]["last_hunted_at"] = datetime.now(timezone.utc).isoformat()
        save_gap_queue(gq)

    report = {
        "timestamp": datetime.now(timezone.utc).isoformat(),
        "queries": queries,
        "gaps_consumed": gaps_consumed,
        "fetched_raw": len(all_candidates),
        "result": result,
        "tree_summary": tree_summary,
        "errors": errors,
        "dry_run": dry_run,
    }
    if not dry_run:
        HARVEST_LOG_PATH.write_text(json.dumps(report, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    return report


def main(argv: list[str]) -> int:
    ap = argparse.ArgumentParser(description="Sprout-OS Multi-Source Zero-Key Harvester")
    ap.add_argument("--query", default="", help="Targeted hunt query (otherwise hunts pending gaps + fresh AI/MCP feeds)")
    ap.add_argument("--limit", type=int, default=8, help="Max items per source per query")
    ap.add_argument("--awesome", action="store_true", help="Also scan awesome-list READMEs for free LLM/MCP repos")
    ap.add_argument("--dry-run", action="store_true", help="Preview without modifying catalogue.json")
    args = ap.parse_args(argv[1:])

    report = run_harvest(query=args.query, limit=args.limit, awesome=args.awesome, dry_run=args.dry_run)
    print(json.dumps(report, indent=2, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv))
