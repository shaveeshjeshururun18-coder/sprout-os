import gzip
import io
import json
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "scripts"))
import unbounded_harvester as uh  # type: ignore


class UnboundedHarvesterTests(unittest.TestCase):
    def test_clean_gh_repo_url_filters_noise(self) -> None:
        self.assertIsNone(uh.clean_gh_repo_url("github", "docs"))
        self.assertIsNone(uh.clean_gh_repo_url("alice", "alice"))  # profile README
        self.assertIsNone(uh.clean_gh_repo_url("org", "releases"))
        self.assertEqual(
            uh.clean_gh_repo_url("openai", "swarm.git"),
            ("openai/swarm", "https://github.com/openai/swarm"),
        )

    def test_full_markdown_extraction_past_300kb(self) -> None:
        filler = "x" * 350_000
        md = f"https://github.com/alpha/first-mcp-server\n{filler}\nhttps://github.com/beta/late-agent-tool\n"
        items = uh.extract_github_links_from_markdown(md, "awesome:test")
        names = {i["name"] for i in items}
        self.assertIn("alpha/first-mcp-server", names)
        self.assertIn("beta/late-agent-tool", names)
        self.assertEqual(len(items), 2)

    def test_streaming_gharchive_parser(self) -> None:
        events = [
            {"type": "CreateEvent", "repo": {"name": "dev/cool-mcp-agent"}, "payload": {"ref_type": "repository", "description": "Lightweight MCP agent router"}, "created_at": "2026-12-14T23:01:00Z"},
            {"type": "CreateEvent", "repo": {"name": "dev/branch-only"}, "payload": {"ref_type": "branch"}, "created_at": "2026-12-14T23:02:00Z"},
            {"type": "ReleaseEvent", "repo": {"name": "org/viz-engine"}, "payload": {"release": {"name": "v2.0 fast graph viz"}}, "created_at": "2026-12-14T23:03:00Z"},
            {"type": "PushEvent", "repo": {"name": "dev/ignore-push"}, "payload": {}, "created_at": "2026-12-14T23:04:00Z"},
        ]
        buf = io.BytesIO()
        with gzip.GzipFile(fileobj=buf, mode="w") as gz:
            for ev in events:
                gz.write((json.dumps(ev) + "\n").encode("utf-8"))
        buf.seek(0)
        with gzip.GzipFile(fileobj=buf, mode="r") as gz:
            parsed_all = uh.parse_gharchive_stream(gz, domain="all")
        self.assertEqual({p["name"] for p in parsed_all}, {"dev/cool-mcp-agent", "org/viz-engine"})

        buf.seek(0)
        with gzip.GzipFile(fileobj=buf, mode="r") as gz:
            parsed_ai = uh.parse_gharchive_stream(gz, domain="ai")
        self.assertEqual({p["name"] for p in parsed_ai}, {"dev/cool-mcp-agent"})

    def test_store_wal_fts5_cursors_shards_and_budget(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            store = uh.FirehoseStore(Path(td), max_db_mb=64)
            try:
                res1 = store.upsert_batch([
                    {"name": "acme/mcp-bridge", "url": "https://github.com/acme/mcp-bridge", "source": "awesome:test", "description": "Fast MCP bridge for local agents", "license": "MIT"},
                    {"name": "acme/mcp-bridge", "url": "https://github.com/acme/mcp-bridge.git", "source": "gharchive", "description": "short"},
                    {"name": "bob/plain-repo", "url": "https://github.com/bob/plain-repo", "source": "gharchive", "description": ""},
                ], "test_feed")
                self.assertEqual(res1["inserted"], 2)
                self.assertEqual(res1["updated"], 0)

                hits = store.search("mcp bridge")
                self.assertEqual(len(hits), 1)
                self.assertEqual(hits[0]["quality_tier"], "HOT")

                store.set_cursor("gharchive", {"last_hour_utc": "2026-12-14-23"})
                self.assertEqual(store.get_cursor("gharchive")["last_hour_utc"], "2026-12-14-23")

                hot_n = store.export_hot_candidates(limit=10)
                self.assertEqual(hot_n, 1)

                st = store.status()
                self.assertEqual(st["total_repos"], 2)
                self.assertEqual(st["shard_count"], 1)

                # Hard disk budget guard simulation
                store.max_db_bytes = 1
                res2 = store.upsert_batch([
                    {"name": "x/y", "url": "https://github.com/x/y", "source": "gharchive", "description": "blocked by budget"}
                ], "test_feed")
                self.assertEqual(res2["inserted"], 0)
                self.assertEqual(res2["skipped_budget"], 1)
            finally:
                store.close()


if __name__ == "__main__":
    unittest.main()
