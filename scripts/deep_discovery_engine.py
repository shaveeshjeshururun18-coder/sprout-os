#!/usr/bin/env python3
"""Universal Deep Discovery & Intelligence Engine (All-Domain, Zero-Key, Zero-RAM) — v2.

Implements the 18-axis Keyword Expansion, multi-source public intelligence
gathering (arXiv, Wikipedia, Hacker News, GitHub, npm, Hugging Face),
8-layer research tagging, honest provenance ledger (never fabricates), and
the lean v2 Intelligence Report (6 sections) with explicit verification
levels: VERIFIED (page opened) / REPORTED (API metadata or snippet only) /
UNVERIFIED (single source, no corroboration). This headless engine queries
APIs only, so its findings are REPORTED until an agent opens the URLs.

Works for ANY domain (renewable energy, medicine, robotics, finance, AI agents, etc.).
"""

from __future__ import annotations

import argparse
import json
import os
import re
import sys
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from datetime import datetime, timezone
from pathlib import Path

SPROUT_DIR = Path(__file__).resolve().parent.parent
REPORTS_DIR = SPROUT_DIR / "docs" / "discovery" / "reports"
UA = "sprout-universal-deep-discovery/2.0 (zero-key; evidence-first)"

DOMAIN_SYNONYMS = {
    "renewable energy": [
        "clean energy", "sustainable power", "energy harvesting", "solar photovoltaic",
        "wind energy", "tidal energy", "wave energy", "osmotic power", "geothermal",
        "grid optimization", "energy storage", "perovskite solar", "solid state battery",
    ],
    "ai agent": [
        "autonomous agent", "agentic workflow", "multi-agent system", "tool calling",
        "model context protocol", "computer use agent", "browser automation",
        "memory architecture", "self-improving agent", "eval harness",
    ],
    "robotics": [
        "embodied ai", "slam", "sim-to-real", "manipulation", "actuator",
        "ros2", "humanoid", "swarm robotics", "motion planning",
    ],
}

EXPANSION_AXES = [
    ("exact", "{t}"),
    ("synonyms", "{t} alternative"),
    ("technical", "{t} architecture"),
    ("scientific", "{t} research paper"),
    ("industry", "{t} production benchmark"),
    ("academic", "{t} survey arxiv"),
    ("open_source", "{t} open source github"),
    ("tools", "{t} framework library"),
    ("emerging", "{t} next generation breakthrough"),
    ("historical", "{t} history evolution"),
    ("efficiency", "{t} efficiency optimization low cost"),
    ("competing", "{t} vs alternative comparison"),
    ("experimental", "{t} experimental prototype"),
    ("unusual", "{t} novel unconventional approach"),
    ("materials_or_core", "{t} fundamentals principles"),
    ("safety_limits", "{t} limitations risks failure"),
    ("future", "{t} future roadmap 2026"),
    ("cross_domain", "{t} hybrid interdisciplinary"),
]


def expand_keywords(topic: str) -> dict[str, list[str]]:
    clean = topic.strip()
    low = clean.lower()
    expanded: dict[str, list[str]] = {}
    for axis, tmpl in EXPANSION_AXES:
        expanded[axis] = [tmpl.format(t=clean)]
    for seed, syns in DOMAIN_SYNONYMS.items():
        if seed in low or any(w in low for w in seed.split() if len(w) > 3):
            expanded["domain_vocab"] = list(syns)
            break
    return expanded


def _get_text(url: str, timeout: float = 10.0, headers: dict | None = None) -> str:
    h = {"User-Agent": UA}
    if headers:
        h.update(headers)
    req = urllib.request.Request(url, headers=h)
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.read(300_000).decode("utf-8", errors="replace")


def _get_json(url: str, timeout: float = 10.0, headers: dict | None = None):
    return json.loads(_get_text(url, timeout=timeout, headers=headers))


def search_wikipedia(topic: str, limit: int = 5) -> list[dict]:
    q = urllib.parse.quote_plus(topic)
    url = f"https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch={q}&srlimit={limit}&format=json"
    data = _get_json(url)
    out = []
    for it in (data.get("query", {}).get("search", []))[:limit]:
        title = it.get("title", "")
        snippet = re.sub(r"<[^>]+>", "", it.get("snippet", ""))
        out.append({
            "source": "Wikipedia",
            "layer": "Layer 1 — Fundamentals",
            "title": title,
            "url": f"https://en.wikipedia.org/wiki/{urllib.parse.quote(title.replace(' ', '_'))}",
            "date": (it.get("timestamp") or "")[:10],
            "summary": snippet,
            "verification": "Metadata + excerpt verified via Wikipedia API",
        })
    return out


def search_arxiv(topic: str, limit: int = 6) -> list[dict]:
    q = urllib.parse.quote_plus(f"all:{topic}")
    url = f"http://export.arxiv.org/api/query?search_query={q}&sortBy=submittedDate&sortOrder=descending&max_results={limit}"
    xml_text = _get_text(url)
    root = ET.fromstring(xml_text)
    ns = {"a": "http://www.w3.org/2005/Atom"}
    out = []
    for entry in root.findall("a:entry", ns)[:limit]:
        title = re.sub(r"\s+", " ", (entry.findtext("a:title", "", ns) or "")).strip()
        summary = re.sub(r"\s+", " ", (entry.findtext("a:summary", "", ns) or "")).strip()[:280]
        link = (entry.findtext("a:id", "", ns) or "").strip()
        pub = (entry.findtext("a:published", "", ns) or "")[:10]
        out.append({
            "source": "arXiv",
            "layer": "Layer 4 — Innovations",
            "title": title,
            "url": link,
            "date": pub,
            "summary": summary,
            "verification": "Metadata + abstract verified via arXiv Atom API",
        })
    return out


def search_hn(topic: str, limit: int = 6) -> list[dict]:
    q = urllib.parse.quote_plus(topic)
    url = f"https://hn.algolia.com/api/v1/search?query={q}&hitsPerPage={limit}"
    data = _get_json(url)
    out = []
    for h in (data.get("hits") or [])[:limit]:
        title = (h.get("title") or "").strip()
        link = (h.get("url") or f"https://news.ycombinator.com/item?id={h.get('objectID')}").strip()
        if not title:
            continue
        out.append({
            "source": "Hacker News",
            "layer": "Layer 5 — Related Discoveries",
            "title": title,
            "url": link,
            "date": (h.get("created_at") or "")[:10],
            "summary": f"HN discussion (points={h.get('points', 0)}, comments={h.get('num_comments', 0)})",
            "verification": "Metadata verified via HN Algolia API",
        })
    return out


def search_github(topic: str, limit: int = 6) -> list[dict]:
    q = urllib.parse.quote_plus(f"{topic} fork:false")
    url = f"https://api.github.com/search/repositories?q={q}&sort=updated&order=desc&per_page={limit * 2}"
    headers = {"Accept": "application/vnd.github+json"}
    token = os.environ.get("GITHUB_TOKEN") or ""
    if token:
        headers["Authorization"] = f"Bearer {token}"
    data = _get_json(url, headers=headers)
    out = []
    for it in (data.get("items") or []):
        desc = (it.get("description") or "").strip()
        if not desc:
            continue
        lic = ((it.get("license") or {}).get("spdx_id")) or "unknown"
        out.append({
            "source": "GitHub",
            "layer": "Layer 6 — Implementation",
            "title": it.get("full_name", ""),
            "url": it.get("html_url", ""),
            "date": (it.get("pushed_at") or "")[:10],
            "summary": f"{desc[:220]} (lang={it.get('language') or 'n/a'}, license={lic})",
            "verification": "Metadata verified via GitHub REST API (repo unexecuted)",
        })
        if len(out) >= limit:
            break
    return out


def search_npm(topic: str, limit: int = 5) -> list[dict]:
    q = urllib.parse.quote_plus(topic)
    url = f"https://registry.npmjs.org/-/v1/search?text={q}&size={limit}"
    data = _get_json(url)
    out = []
    for obj in (data.get("objects") or [])[:limit]:
        pkg = obj.get("package") or {}
        links = pkg.get("links") or {}
        link = links.get("repository") or links.get("npm") or ""
        out.append({
            "source": "npm",
            "layer": "Layer 2 — Existing Solutions",
            "title": pkg.get("name", ""),
            "url": link,
            "date": (pkg.get("date") or "")[:10],
            "summary": (pkg.get("description") or "")[:220],
            "verification": "Metadata verified via npm registry API",
        })
    return out


def search_huggingface(topic: str, limit: int = 5) -> list[dict]:
    q = urllib.parse.quote_plus(topic)
    url = f"https://huggingface.co/api/models?search={q}&sort=likes7d&direction=-1&limit={limit}"
    data = _get_json(url)
    out = []
    for m in (data if isinstance(data, list) else [])[:limit]:
        mid = m.get("id") or ""
        if not mid:
            continue
        out.append({
            "source": "Hugging Face",
            "layer": "Layer 3 — Advanced Solutions",
            "title": mid,
            "url": f"https://huggingface.co/{mid}",
            "date": (m.get("lastModified") or "")[:10],
            "summary": f"Model ({m.get('pipeline_tag') or 'general'}) — verify weight size before local download.",
            "verification": "Metadata verified via Hugging Face Hub API",
        })
    return out


def _render_findings(items: list[dict]) -> str:
    if not items:
        return "_No hits returned in this live pass (see Limitations & Research Gaps)._\n"
    lines = []
    for i, it in enumerate(items, 1):
        dt = it.get("date") or "undated"
        lines.append(
            f"{i}. **[{it['title']}]({it['url']})** — *{it['source']}*, {dt} — **{it['level']}**\n"
            f"   - Evidence: {it['summary']}\n"
            f"   - Provenance: {it['verification']}"
        )
    return "\n".join(lines) + "\n"


def run_deep_discovery(topic: str, limit: int = 5, write_report: bool = True) -> dict:
    keywords = expand_keywords(topic)
    hits: dict[str, list[dict]] = {}
    errors: dict[str, str] = {}
    seen_urls: set[str] = set()

    for label, fn in (
        ("wikipedia", lambda: search_wikipedia(topic, limit=limit)),
        ("arxiv", lambda: search_arxiv(topic, limit=limit)),
        ("hacker_news", lambda: search_hn(topic, limit=limit)),
        ("github", lambda: search_github(topic, limit=limit)),
        ("npm", lambda: search_npm(topic, limit=min(limit, 5))),
        ("huggingface", lambda: search_huggingface(topic, limit=min(limit, 5))),
    ):
        try:
            deduped = []
            for item in fn():
                u = (item.get("url") or "").rstrip("/").lower()
                if u and u not in seen_urls:
                    seen_urls.add(u)
                    # v2 verification levels: this engine reads API metadata only,
                    # never opens pages — every hit is REPORTED until an agent
                    # opens the URL and promotes it to VERIFIED.
                    item["level"] = "REPORTED"
                    deduped.append(item)
            hits[label] = deduped
        except Exception as exc:
            hits[label] = []
            errors[label] = f"{type(exc).__name__}: {exc}"

    total_hits = sum(len(v) for v in hits.values())
    now = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M UTC")
    slug = re.sub(r"[^a-z0-9]+", "-", topic.lower()).strip("-")[:48] or "topic"
    report_path = REPORTS_DIR / f"{slug}-intelligence-report.md"

    all_items = [x for group in hits.values() for x in group]
    level_counts: dict[str, int] = {}
    for it in all_items:
        level_counts[it["level"]] = level_counts.get(it["level"], 0) + 1
    undated = sum(1 for it in all_items if not it.get("date"))
    source_rows = [
        f"| {it['title'][:60]} | {it['url']} | {it.get('date') or 'undated'} | {it['level']} |"
        for it in all_items
    ]
    solution_items = hits.get("github", []) + hits.get("npm", []) + hits.get("huggingface", [])
    solution_rows = [
        f"| {it['title'][:60]} | {it['source']} | {it.get('date') or 'undated'} | {it['summary'][:120].replace('|', '/')} | {it['url']} |"
        for it in solution_items
    ]
    innovation_items = hits.get("arxiv", []) + hits.get("hacker_news", [])

    md = "\n".join([
        f"# Deep Discovery Intelligence Report (v2): {topic}",
        f"*Generated: {now} | Unique sources: {total_hits} | Budget: limit {limit}/source across 6 zero-key APIs | Coverage: researched within budget — not exhaustive*",
        "",
        "## 1. Executive Summary",
        f"Live metadata pass across **Wikipedia, arXiv, Hacker News, GitHub, npm, and Hugging Face** returned **{total_hits} unique records** for **{topic}**. All findings are **REPORTED** (verified API metadata; pages not opened). Verification levels: **VERIFIED** = page opened and read; **REPORTED** = API metadata or snippet only; **UNVERIFIED** = single source, no corroboration. Open the top URLs to promote findings to VERIFIED before adoption decisions.",
        "",
        "## 2. Key Findings",
        _render_findings(all_items),
        "## 3. Existing Solutions & Similar Projects",
        *(
            ["| Name | Source | Date | Notes | URL |", "| --- | --- | --- | --- | --- |", *solution_rows, ""]
            if solution_rows
            else ["_No solution candidates returned in this live pass._", ""]
        ),
        "## 4. Innovations & Opportunities",
        _render_findings(innovation_items),
        f"- Research directions (speculation, not findings): Which top arXiv method has an active GitHub prototype? Which HN critique exposes real-world failure modes for **{topic}**?",
        "",
        "## 5. Limitations & Research Gaps",
        "- This headless pass reads API metadata only; no page was opened, so nothing is VERIFIED yet.",
        f"- Undated sources flagged: {undated}.",
        "- Full-text paywalled journals (IEEE / Elsevier / Google Scholar PDFs) not fetched.",
        "- YouTube audio/visual content not accessed; this pass never claims to have watched videos.",
        f"- Errors during live pass: {json.dumps(errors) if errors else 'none'}.",
        "",
        "## 6. Sources",
        "| Title | URL | Date | Level |",
        "| --- | --- | --- | --- |",
        *source_rows,
        "",
    ])

    if write_report:
        REPORTS_DIR.mkdir(parents=True, exist_ok=True)
        report_path.write_text(md, encoding="utf-8")

    return {
        "topic": topic,
        "total_unique_sources": total_hits,
        "counts_by_source": {k: len(v) for k, v in hits.items()},
        "verification_levels": level_counts,
        "keyword_axes": len(keywords),
        "report_path": str(report_path) if write_report else "",
        "errors": errors,
        "top_hits": all_items[:12],
    }


def main(argv: list[str]) -> int:
    ap = argparse.ArgumentParser(description="Universal All-Domain Deep Discovery Engine")
    ap.add_argument("topic", nargs="+", help="Any topic, idea, technology, or question")
    ap.add_argument("--limit", type=int, default=5)
    ap.add_argument("--no-write", action="store_true")
    args = ap.parse_args(argv[1:])
    print(json.dumps(run_deep_discovery(" ".join(args.topic), limit=args.limit, write_report=not args.no_write), indent=2, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv))
