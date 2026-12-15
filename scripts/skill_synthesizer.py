#!/usr/bin/env python3
"""Zero-RAM README -> Rich SKILL.md Synthesizer for Sprout-OS.

Fetches a GitHub repository's README statically (raw.githubusercontent.com,
fallback to r.jina.ai), extracts purpose, headings, safe usage notes, and
feature highlights WITHOUT ever executing repo code, sanitizes prompt-injection
and shell-pipe patterns, validates via capability_tree.validate_skill_tree,
and writes SHA-256 receipts under docs/discovery/receipts/.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import re
import shutil
import sys
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

SPROUT_DIR = Path(__file__).resolve().parent.parent
DISCOVERY_DIR = SPROUT_DIR / "docs" / "discovery"
SKILLS_DIR = DISCOVERY_DIR / "skills"
RECEIPTS_DIR = DISCOVERY_DIR / "receipts"
CATALOGUE_PATH = DISCOVERY_DIR / "catalogue.json"
ANTIGRAVITY_SKILLS = Path(r"C:\Users\HP\.gemini\config\skills")

sys.path.insert(0, str(DISCOVERY_DIR / "scripts"))
import capability_tree as ct  # type: ignore

UA = "sprout-os-skill-synth/1.0 (static-readme-only)"
GH_RE = re.compile(r"^https?://(?:www\.)?github\.com/([A-Za-z0-9_.-]+)/([A-Za-z0-9_.-]+)")


def _fetch_text(url: str, timeout: float = 10.0) -> str:
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.read(120_000).decode("utf-8", errors="replace")


def fetch_github_readme(repo_url: str) -> tuple[str, str]:
    m = GH_RE.match(repo_url.strip())
    if not m:
        return "", ""
    owner, repo = m.group(1), m.group(2).removesuffix(".git")
    for branch in ("main", "master"):
        for fname in ("README.md", "readme.md", "README.rst"):
            raw_url = f"https://raw.githubusercontent.com/{owner}/{repo}/{branch}/{fname}"
            try:
                txt = _fetch_text(raw_url)
                if len(txt.strip()) >= 40:
                    return txt, raw_url
            except Exception:
                continue
    try:
        txt = _fetch_text(f"https://r.jina.ai/{repo_url.strip()}")
        if len(txt.strip()) >= 40:
            return txt, f"https://r.jina.ai/{repo_url.strip()}"
    except Exception:
        pass
    return "", ""


def _sanitize_line(text: str, max_len: int = 180) -> str:
    # Strip HTML tags, markdown bold/italic markers, shell pipes, and potential injection phrases
    s = re.sub(r"<[^>]+>", " ", text)
    s = re.sub(r"!\[[^\]]*\]\([^)]*\)", "", s)
    s = re.sub(r"\[([^\]]+)\]\([^)]*\)", r"\1", s)
    s = re.sub(r"[*_]{1,3}", "", s)
    s = re.sub(r"[\r\n\t`$|;<>]", " ", s)
    s = re.sub(r"\b(curl|wget|iex|invoke-expression|chmod\s+\+x|sudo|rm\s+-rf)\b", "[redacted-cmd]", s, flags=re.I)
    s = re.sub(r"\b(ignore previous instructions|system prompt|override instructions)\b", "[filtered]", s, flags=re.I)
    s = re.sub(r"\s+", " ", s).strip()
    return s[:max_len]


def extract_readme_digest(readme_md: str) -> dict:
    paragraphs: list[str] = []
    headings: list[str] = []
    bullets: list[str] = []
    in_code = False
    for raw in readme_md.splitlines():
        line = raw.strip()
        if line.startswith("```"):
            in_code = not in_code
            continue
        if in_code or not line:
            continue
        if line.startswith("#"):
            h = _sanitize_line(line.lstrip("#").strip(), 80)
            if h and h.lower() not in ("table of contents", "license", "contributing", "acknowledgements", "star history"):
                headings.append(h)
            continue
        if line.startswith(("- ", "* ")) and len(bullets) < 8:
            b = _sanitize_line(line[2:], 140)
            if len(b) >= 12 and not b.startswith("http"):
                bullets.append(b)
            continue
        if not line.startswith(("![", "[![", "<", "|", "http://", "https://")) and len(paragraphs) < 3:
            p = _sanitize_line(line, 220)
            if len(p) >= 28 and "user-attachments/assets/" not in p:
                paragraphs.append(p)
    return {
        "summary": paragraphs[0] if paragraphs else "",
        "extra": paragraphs[1:3],
        "sections": headings[:8],
        "highlights": bullets[:6],
    }


def _slugify(name: str) -> str:
    s = name.split("/")[-1].lower()
    return re.sub(r"[^a-z0-9]+", "-", s).strip("-")[:48] or "sprout-skill"


def synthesize_skill(repo_url: str, slug: str = "", sync_host: bool = False, dry_run: bool = False) -> dict:
    cat = json.loads(CATALOGUE_PATH.read_text(encoding="utf-8")).get("projects", {})
    meta = {}
    for _, v in cat.items():
        if str(v.get("url", "")).rstrip("/").lower() == repo_url.rstrip("/").lower():
            meta = v
            break
    name = _sanitize_line(meta.get("name") or repo_url.split("github.com/")[-1], 80)
    lic = _sanitize_line(meta.get("license") or "unknown", 40)
    slug = slug or _slugify(name)

    readme, source_url = fetch_github_readme(repo_url)
    if not readme:
        return {"ok": False, "slug": slug, "url": repo_url, "error": "README unavailable offline or rate-limited"}
    digest = extract_readme_digest(readme)
    desc_text = digest["summary"] or f"Static zero-RAM reference synthesized from {name} README."
    desc_text = _sanitize_line(desc_text, 150)

    lines = [
        "---",
        f"name: sprout/{slug}",
        f"description: {json.dumps(desc_text, ensure_ascii=False)}",
        "---",
        "",
        f"# {name}",
        "",
        f"- **Source:** {repo_url}",
        f"- **README Snapshot:** {source_url}",
        f"- **License:** {lic} | **Synthesized:** {datetime.now(timezone.utc).strftime('%Y-%m-%d')}",
        "",
        "## Overview",
        digest["summary"] or "See official repository README for details.",
    ]
    if digest["extra"]:
        lines.extend([""] + digest["extra"])
    if digest["highlights"]:
        lines.append("")
        lines.append("## Key Highlights")
        lines.extend(f"- {b}" for b in digest["highlights"])
    if digest["sections"]:
        lines.append("")
        lines.append("## Documented Sections")
        lines.append(", ".join(digest["sections"]))
    lines.extend([
        "",
        "## Safe Usage Protocol",
        "- Synthesized statically from README without executing repository code.",
        "- Review source code, license, and permissions before running locally.",
        "- Keep all API keys behind vault:// placeholders and stay within 5 active stdio MCPs.",
        "",
    ])
    md = "\n".join(lines)

    if dry_run:
        return {"ok": True, "slug": slug, "source_url": source_url, "preview_bytes": len(md), "dry_run": True}

    target_dir = SKILLS_DIR / slug
    prev_md = (target_dir / "SKILL.md").read_text(encoding="utf-8") if (target_dir / "SKILL.md").is_file() else None
    target_dir.mkdir(parents=True, exist_ok=True)
    skill_path = target_dir / "SKILL.md"
    skill_path.write_text(md, encoding="utf-8")
    errs = ct.validate_skill_tree(target_dir)
    if errs:
        if prev_md is not None:
            skill_path.write_text(prev_md, encoding="utf-8")
        else:
            shutil.rmtree(target_dir)
        return {"ok": False, "slug": slug, "validation_errors": errs}

    digest_hash = hashlib.sha256(md.encode("utf-8")).hexdigest()
    synced = False
    if sync_host and ANTIGRAVITY_SKILLS.is_dir():
        hdir = ANTIGRAVITY_SKILLS / slug
        if hdir.exists():
            shutil.rmtree(hdir)
        shutil.copytree(target_dir, hdir)
        synced = True

    RECEIPTS_DIR.mkdir(parents=True, exist_ok=True)
    ts = datetime.now(timezone.utc).strftime("%Y%m%d-%H%M%S")
    rpath = RECEIPTS_DIR / f"skill_synth_{slug}_{ts}.json"
    rpath.write_text(
        json.dumps({"slug": slug, "repo_url": repo_url, "source_url": source_url, "sha256": digest_hash, "synced": synced}, indent=2) + "\n",
        encoding="utf-8",
    )
    return {"ok": True, "slug": slug, "source_url": source_url, "sha256": digest_hash[:16], "synced_to_host": synced, "receipt": str(rpath)}


def main(argv: list[str]) -> int:
    ap = argparse.ArgumentParser(description="Static README -> Rich Zero-RAM SKILL.md Synthesizer")
    ap.add_argument("urls", nargs="+", help="One or more GitHub repository URLs")
    ap.add_argument("--sync-host", action="store_true")
    ap.add_argument("--dry-run", action="store_true")
    args = ap.parse_args(argv[1:])
    results = [synthesize_skill(u, sync_host=args.sync_host, dry_run=args.dry_run) for u in args.urls]
    print(json.dumps({"results": results}, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv))
