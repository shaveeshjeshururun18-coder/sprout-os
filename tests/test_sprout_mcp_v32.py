import gzip
import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "scripts"))
import sprout_mcp_server as srv  # type: ignore


class SproutMcpV32Tests(unittest.TestCase):
    def _setup_sandbox(self, root: Path):
        cat = root / "catalogue.json"
        tree = root / "tree.json"
        gaps = root / "gap_queue.json"
        usage = root / "usage_ledger.json"
        skills = root / "skills"
        fh_hot = root / "firehose" / "box1_mirror" / "hot_candidates.jsonl"
        fh_shards = root / "firehose" / "shards" / "2026-12-15"
        receipts = root / "receipts"
        skills.mkdir(parents=True)
        fh_hot.parent.mkdir(parents=True)
        fh_shards.mkdir(parents=True)
        receipts.mkdir(parents=True)

        (skills / "diagram-design").mkdir()
        (skills / "diagram-design" / "SKILL.md").write_text(
            '---\nname: sprout/diagram-design\ndescription: "Interactive SVG diagram and flowchart layouts"\n---\nbody\n',
            encoding="utf-8",
        )
        (skills / "heavy-laggy-skill").mkdir()
        (skills / "heavy-laggy-skill" / "SKILL.md").write_text(
            '---\nname: sprout/heavy-laggy-skill\ndescription: "Diagram builder that lagged"\n---\nbody\n',
            encoding="utf-8",
        )

        cat.write_text(json.dumps({
            "schema_version": 1,
            "projects": {
                "github.com/fast/light-diagram": {
                    "canonical_id": "github.com/fast/light-diagram",
                    "name": "light-diagram",
                    "url": "https://github.com/fast/light-diagram",
                    "category": "Visualization",
                    "branch": "viz",
                    "ram_footprint_mb": 0,
                    "total_score": 78,
                    "notes": "Zero-RAM diagram tool",
                },
                "github.com/huge/heavy-monster": {
                    "canonical_id": "github.com/huge/heavy-monster",
                    "name": "heavy-monster-diagram",
                    "url": "https://github.com/huge/heavy-monster",
                    "category": "Visualization",
                    "branch": "viz",
                    "ram_footprint_mb": 2048,
                    "total_score": 95,
                    "notes": "Heavy diagram engine",
                },
                "github.com/broken/laggy-diagram": {
                    "canonical_id": "github.com/broken/laggy-diagram",
                    "name": "laggy-diagram",
                    "url": "https://github.com/broken/laggy-diagram",
                    "category": "Visualization",
                    "branch": "viz",
                    "ram_footprint_mb": 16,
                    "total_score": 90,
                    "notes": "Slow diagram tool",
                },
            },
        }), encoding="utf-8")
        tree.write_text(json.dumps({"nodes": []}), encoding="utf-8")
        gaps.write_text(json.dumps({
            "schema_version": 1,
            "gaps": {"graphql security scanner": {"query": "graphql security scanner", "status": "pending", "count": 2}},
        }), encoding="utf-8")
        usage.write_text(json.dumps({"schema_version": 1, "entries": {}}), encoding="utf-8")

        fh_hot.write_text(
            json.dumps({
                "canonical_id": "github.com/sec/graphql-audit-cli",
                "name": "sec/graphql-audit-cli",
                "url": "https://github.com/sec/graphql-audit-cli",
                "source": "npm",
                "category": "Security and sandboxes",
                "score": 82,
                "license": "MIT",
                "description": "Fast lightweight CLI graphql security scanner for APIs.",
            }) + "\n",
            encoding="utf-8",
        )
        with gzip.open(fh_shards / "test.jsonl.gz", "wt", encoding="utf-8") as gz:
            gz.write(json.dumps({
                "canonical_id": "github.com/heavy/docker-graphql",
                "name": "heavy/docker-graphql",
                "url": "https://github.com/heavy/docker-graphql",
                "source": "gharchive",
                "category": "Security",
                "score": 99,
                "license": "MIT",
                "description": "Requires docker kubernetes cluster for graphql security scanner.",
            }) + "\n")

        return mock.patch.multiple(
            srv,
            CATALOGUE_PATH=cat,
            TREE_PATH=tree,
            GAP_QUEUE_PATH=gaps,
            USAGE_LEDGER_PATH=usage,
            FTS_DB_PATH=root / "missing.sqlite",
            SKILLS_DIR=skills,
            FIREHOSE_HOT_PATH=fh_hot,
            FIREHOSE_SHARDS_DIR=fh_shards.parent,
            RECEIPTS_DIR=receipts,
        ), cat, gaps, receipts

    def test_anti_lag_outcome_demotion_task_kit_and_evolve(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            patcher, cat, gaps, receipts = self._setup_sandbox(Path(td))
            with patcher:
                # 1. Record real outcomes: 2 slow calls (>5s) auto-demote laggy-diagram and heavy-laggy-skill
                srv.tool_record_outcome({"target": "github.com/broken/laggy-diagram", "outcome": "slow", "latency_ms": 8200})
                srv.tool_record_outcome({"target": "github.com/broken/laggy-diagram", "outcome": "hit", "latency_ms": 7100})
                srv.tool_record_outcome({"target": "heavy-laggy-skill", "outcome": "fail"})
                srv.tool_record_outcome({"target": "heavy-laggy-skill", "outcome": "fail"})
                srv.tool_record_outcome({"target": "github.com/fast/light-diagram", "outcome": "win", "latency_ms": 120})

                # 2. Default task kit filters out >512MB heavy-monster AND demoted laggy-diagram AND demoted skill
                kit = srv.tool_task_kit({"task": "build an interactive diagram flowchart", "max_repos": 5, "max_skills": 3})
                skill_slugs = [s["slug"] for s in kit["skills"]]
                repo_ids = [r["canonical_id"] for r in kit["repos"]]
                self.assertEqual(skill_slugs, ["diagram-design"])
                self.assertEqual(repo_ids, ["github.com/fast/light-diagram"])
                self.assertNotIn("github.com/huge/heavy-monster", repo_ids)
                self.assertNotIn("github.com/broken/laggy-diagram", repo_ids)

                # 3. Firehose Tier-2 fallback finds lightweight CLI when Tier 1 misses
                kit2 = srv.tool_task_kit({"task": "run a graphql security scanner", "max_repos": 3})
                self.assertTrue(kit2["firehose_fallback_used"])
                self.assertEqual([r["canonical_id"] for r in kit2["repos"]], ["github.com/sec/graphql-audit-cli"])

                # 4. Evolve demotes laggy tools, resolves gap from firehose, excludes docker heavy repo, writes receipt
                ev = srv.tool_evolve({"max_promotions": 5})
                self.assertGreaterEqual(ev["demoted_count"], 2)
                self.assertEqual(ev["promoted_count"], 1)
                self.assertEqual(ev["promoted"][0]["canonical_id"], "github.com/sec/graphql-audit-cli")
                self.assertIn("graphql security scanner", ev["gaps_resolved"])
                self.assertTrue(Path(ev["receipt_path"]).is_file())
                updated_cat = json.loads(cat.read_text(encoding="utf-8"))["projects"]
                self.assertIn("github.com/sec/graphql-audit-cli", updated_cat)
                self.assertNotIn("github.com/heavy/docker-graphql", updated_cat)
                updated_gaps = json.loads(gaps.read_text(encoding="utf-8"))["gaps"]
                self.assertEqual(updated_gaps["graphql security scanner"]["status"], "resolved_via_firehose")

    def test_mcp_lists_15_tools_and_v32(self) -> None:
        init = srv.handle_message({"jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {}})
        self.assertEqual(init["result"]["serverInfo"]["version"], "3.2.0")
        lst = srv.handle_message({"jsonrpc": "2.0", "id": 2, "method": "tools/list", "params": {}})
        names = {t["name"] for t in lst["result"]["tools"]}
        self.assertEqual(len(names), 15)
        self.assertIn("sprout_task_kit", names)
        self.assertIn("sprout_evolve", names)


if __name__ == "__main__":
    unittest.main()
