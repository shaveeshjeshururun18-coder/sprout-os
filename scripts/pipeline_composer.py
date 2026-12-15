#!/usr/bin/env python3
"""Minimal-RAM Multi-Tool Pipeline Composer for Sprout-OS.

Given any project goal, automatically composes an ordered zero/low-RAM tool
chain across Sprout-OS's catalogue, synced skills, local MX130 Ollama, and
cloud swarm — honoring the 5-active-stdio MCP cap and 2 GB VRAM limit.
"""

from __future__ import annotations

import argparse
import json
import re
import sys

PIPELINE_PATTERNS = [
    (
        "youtube_to_code",
        re.compile(r"\b(youtube|youtu\.be|short|video|transcript|watch)\b", re.I),
        [
            {"step": "1. Extract Video/Audio", "tool": "gemini-api-video-uri / sprout/youtube-transcript-free", "ram_mb": 0, "stdio_slot": False},
            {"step": "2. Pull Referenced Repos", "tool": "gitingest.com / npx repomix (sprout/code-data-search-hub)", "ram_mb": 0, "stdio_slot": False},
            {"step": "3. Synthesize & Code", "tool": "router :8090 (gemini-4-hydrogen -> kilo -> ollama qwen3.5:0.8b)", "ram_mb": 0, "stdio_slot": False},
            {"step": "4. Verify", "tool": "py_compile / targeted unit tests / capability_tree.py", "ram_mb": 0, "stdio_slot": False},
        ],
    ),
    (
        "deep_research_any_domain",
        re.compile(r"\b(research|investigate|discover|paper|arxiv|innovat|compare|report|literature|patent|renewable|energy|medical|bio|science)\b", re.I),
        [
            {"step": "1. Expand Keywords (18 axes)", "tool": "scripts/deep_discovery_engine.py (sprout/universal-deep-discovery)", "ram_mb": 0, "stdio_slot": False},
            {"step": "2. Multi-Source Harvest", "tool": "arXiv + Wikipedia + Show HN + GitHub + npm + Hugging Face", "ram_mb": 0, "stdio_slot": False},
            {"step": "3. Deep Page Extraction", "tool": "r.jina.ai / firecrawl_scrape", "ram_mb": 0, "stdio_slot": False},
            {"step": "4. Emit 20-Section Report", "tool": "docs/discovery/reports/<topic>-intelligence-report.md", "ram_mb": 0, "stdio_slot": False},
        ],
    ),
    (
        "browser_or_desktop_automation",
        re.compile(r"\b(automate|browser|click|desktop|gui|form|login|scrape|crawl|website|computer[- ]use)\b", re.I),
        [
            {"step": "1. Structured API First", "tool": "api-anything / r.jina.ai (skip browser if JSON/MD works)", "ram_mb": 0, "stdio_slot": False},
            {"step": "2. Low-RAM Semantic Driver", "tool": "vercel-labs/agent-desktop or Jeomon/Windows-Use (staged)", "ram_mb": 48, "stdio_slot": False},
            {"step": "3. Heavy Fallback (Offload)", "tool": "box1..box12 / E2B Desktop / Daytona / Cua Spaces", "ram_mb": 0, "stdio_slot": False},
            {"step": "4. Safety Gate", "tool": "Sandbox + HITL confirmation + prompt-injection scan", "ram_mb": 0, "stdio_slot": False},
        ],
    ),
    (
        "repo_audit_and_build",
        re.compile(r"\b(repo|github|codebase|build|refactor|fix|bug|app|clone|audit|test|mcp|skill)\b", re.I),
        [
            {"step": "1. Discover Existing Tools", "tool": "sprout-os MCP (sprout_search_repos / sprout_get_repo)", "ram_mb": 16, "stdio_slot": True},
            {"step": "2. Pack Context Cleanly", "tool": "Gitingest / Repomix / Context7 / GitMCP", "ram_mb": 0, "stdio_slot": False},
            {"step": "3. Execute (Lightest Tier)", "tool": "ArgonNeon (:8001) -> Kimi Frontier -> box-swarm -> MX130 Ollama (513 MB VRAM)", "ram_mb": 0, "stdio_slot": False},
            {"step": "4. 3-Gate Verification", "tool": "Peer critique -> AST/syntax check -> targeted tests", "ram_mb": 0, "stdio_slot": False},
        ],
    ),
]


def compose_pipeline(goal: str) -> dict:
    selected_name = "general_minimal_ram"
    steps = [
        {"step": "1. Route Goal", "tool": "sprout-os MCP (sprout_search_repos + sprout_route_url)", "ram_mb": 16, "stdio_slot": True},
        {"step": "2. Research / Context", "tool": "scripts/deep_discovery_engine.py + r.jina.ai + gitingest.com", "ram_mb": 0, "stdio_slot": False},
        {"step": "3. Model Routing", "tool": "gateway/router.py (:8090) cloud-first, MX130 qwen3.5:0.8b offline", "ram_mb": 0, "stdio_slot": False},
        {"step": "4. Verify & Record", "tool": "sprout_record_outcome -> usage_ledger.json", "ram_mb": 0, "stdio_slot": False},
    ]
    for name, pat, candidate_steps in PIPELINE_PATTERNS:
        if pat.search(goal):
            selected_name = name
            steps = candidate_steps
            break

    total_ram = sum(s["ram_mb"] for s in steps)
    stdio_slots = sum(1 for s in steps if s["stdio_slot"])
    return {
        "goal": goal,
        "pipeline_id": selected_name,
        "estimated_extra_ram_mb": total_ram,
        "stdio_slots_used": stdio_slots,
        "stdio_cap": 5,
        "fits_8gb_mx130_host": total_ram <= 512 and stdio_slots <= 5,
        "steps": steps,
    }


def main(argv: list[str]) -> int:
    ap = argparse.ArgumentParser(description="Sprout-OS Minimal-RAM Pipeline Composer")
    ap.add_argument("goal", nargs="+", help="Natural language goal")
    args = ap.parse_args(argv[1:])
    print(json.dumps(compose_pipeline(" ".join(args.goal)), indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv))
