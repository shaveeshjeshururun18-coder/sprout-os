"""Persistent catalogue and watchlist manager for the AI Agent Discovery Engine."""

from __future__ import annotations

import argparse
import json
from datetime import datetime, timezone
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent
CATALOGUE_PATH = BASE_DIR / "catalogue.json"
WATCHLIST_PATH = BASE_DIR / "watchlist.json"

RUBRIC_MAX = {
    "agent_relevance": 25,
    "capability_impact": 20,
    "integration_feasibility": 15,
    "reliability_maintenance": 15,
    "documentation_examples": 10,
    "security_privacy": 10,
    "license_cost_fit": 5,
}


def canonical_key(url: str) -> str:
    """Normalize a GitHub/project URL into a canonical lowercase deduplication key."""
    cleaned = url.strip().rstrip("/")
    for prefix in ("https://", "http://", "www."):
        if cleaned.lower().startswith(prefix):
            cleaned = cleaned[len(prefix) :]
    if cleaned.lower().endswith(".git"):
        cleaned = cleaned[:-4]
    return cleaned.lower()


def validate_scores(scores: dict[str, int]) -> int:
    """Validate 100-point rubric breakdown and return total score."""
    total = 0
    for dim, cap in RUBRIC_MAX.items():
        val = int(scores.get(dim, 0))
        if val < 0 or val > cap:
            raise ValueError(f"Score for {dim} must be between 0 and {cap}, got {val}")
        total += val
    return total


def _load_json(path: Path, default: dict) -> dict:
    if not path.exists():
        return dict(default)
    return json.loads(path.read_text(encoding="utf-8"))


def _save_json(path: Path, data: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")


def upsert_project(entry: dict, catalogue_path: Path = CATALOGUE_PATH) -> dict:
    """Insert or update a project in catalogue.json deduplicated by canonical URL."""
    url = entry.get("url") or ""
    if not url:
        raise ValueError("Project entry requires a non-empty 'url'")
    key = canonical_key(url)
    now = datetime.now(timezone.utc).strftime("%Y-%m-%d")

    data = _load_json(catalogue_path, {"schema_version": 1, "updated_at": now, "projects": {}})
    projects = data.setdefault("projects", {})
    existing = projects.get(key, {})

    scores = entry.get("scores")
    if isinstance(scores, dict):
        entry["total_score"] = validate_scores(scores)

    merged = {
        **existing,
        **entry,
        "canonical_id": key,
        "first_discovered": existing.get("first_discovered", entry.get("first_discovered", now)),
        "last_verified": entry.get("last_verified", now),
    }
    projects[key] = merged
    data["updated_at"] = now
    _save_json(catalogue_path, data)
    return merged


def upsert_watch(item: dict, watchlist_path: Path = WATCHLIST_PATH) -> dict:
    """Insert or update a watchlist item."""
    name = (item.get("name") or "").strip()
    if not name:
        raise ValueError("Watchlist item requires 'name'")
    key = canonical_key(item.get("url") or name)
    now = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    data = _load_json(watchlist_path, {"schema_version": 1, "updated_at": now, "items": {}})
    items = data.setdefault("items", {})
    existing = items.get(key, {})
    merged = {
        **existing,
        **item,
        "canonical_id": key,
        "first_seen": existing.get("first_seen", now),
        "last_checked": now,
    }
    items[key] = merged
    data["updated_at"] = now
    _save_json(watchlist_path, data)
    return merged


def main() -> None:
    parser = argparse.ArgumentParser(description="AI Agent Discovery Engine store CLI")
    sub = parser.add_subparsers(dest="cmd", required=True)
    sub.add_parser("stats", help="Show catalogue and watchlist counts")

    args = parser.parse_args()
    if args.cmd == "stats":
        cat = _load_json(CATALOGUE_PATH, {"projects": {}})
        wl = _load_json(WATCHLIST_PATH, {"items": {}})
        print(
            json.dumps(
                {
                    "catalogue_count": len(cat.get("projects", {})),
                    "watchlist_count": len(wl.get("items", {})),
                    "catalogue_path": str(CATALOGUE_PATH),
                    "watchlist_path": str(WATCHLIST_PATH),
                },
                indent=2,
            )
        )


if __name__ == "__main__":
    main()
