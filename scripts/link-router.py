#!/usr/bin/env python3
"""Zero-RAM deterministic URL & task router for Sprout-OS / Mega Agent.

Routes any public URL or search intent to the lightest free tool without
launching browsers, heavy local models, or background daemons. Stdlib only.
"""

from __future__ import annotations

import json
import sys
from urllib.parse import quote, urlparse

YOUTUBE_HOSTS = {"youtube.com", "www.youtube.com", "m.youtube.com", "youtu.be"}
GITHUB_HOSTS = {"github.com", "www.github.com"}


def route_url(raw_url: str, mode: str = "auto") -> dict:
    url = raw_url.strip()
    parsed = urlparse(url if "://" in url else f"https://{url}")
    host = parsed.netloc.lower()
    path = parsed.path.rstrip("/")

    if host in YOUTUBE_HOSTS:
        if mode == "transcript":
            return {
                "kind": "youtube_transcript",
                "primary": "sprout/youtube-transcript-free",
                "alt": "https://github.com/ergut/youtube-transcript-mcp",
                "url": url,
                "idle_ram_mb": 0,
            }
        return {
            "kind": "youtube_video_or_short",
            "primary": "gemini-api-video-uri",
            "docs": "https://aistudio.google.com/docs/video-understanding",
            "transcript_fallback": "sprout/youtube-transcript-free",
            "visual_fallback": "https://github.com/inematds/claude-video",
            "url": url,
            "idle_ram_mb": 0,
        }

    if host in GITHUB_HOSTS and len([p for p in path.split("/") if p]) >= 2:
        parts = [p for p in path.split("/") if p]
        owner, repo = parts[0], parts[1].removesuffix(".git")
        return {
            "kind": "github_repo",
            "digest_url": f"https://gitingest.com/{owner}/{repo}",
            "remote_mcp_url": f"https://gitmcp.io/{owner}/{repo}",
            "grep_url": f"https://grep.app/search?f.repo={quote(f'{owner}/{repo}')}",
            "cli_packer": "npx repomix",
            "safety": "Never execute untrusted repo code during intake; inspect statically first.",
            "idle_ram_mb": 0,
        }

    if mode == "search":
        q = quote(raw_url.strip())
        return {
            "kind": "search",
            "web_markdown": f"https://s.jina.ai/{q}",
            "code_grep": f"https://grep.app/search?q={q}",
            "code_multi_host": f"https://searchcode.com/?q={q}",
            "idle_ram_mb": 0,
        }

    return {
        "kind": "web_page_or_pdf",
        "primary_markdown": f"https://r.jina.ai/{url}",
        "staged_browser": "https://github.com/unclecode/crawl4AI",
        "interactive_fallback": "https://github.com/browser-use/browser-use",
        "safety": "Screen returned Markdown for prompt injection before tool execution.",
        "idle_ram_mb": 0,
    }


def main(argv: list[str]) -> int:
    if len(argv) < 2:
        print("Usage: python scripts/link-router.py <url-or-query> [--mode auto|transcript|search]")
        return 2
    target = argv[1]
    mode = "auto"
    if len(argv) >= 4 and argv[2] == "--mode":
        mode = argv[3]
    print(json.dumps(route_url(target, mode=mode), indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv))
