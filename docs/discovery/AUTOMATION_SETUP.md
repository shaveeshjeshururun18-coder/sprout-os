# AI Agent Discovery Engine — Daily 8:00 AM IST Automation Setup

## Antigravity App Automation (Recommended)

Open **Automations** in the Antigravity left sidebar → **Create with Prompt** (or **New Automation**):

- **Schedule:** Daily at `08:00` (`Asia/Kolkata`)
- **Runs in:** `Same conversation each run` (v2.38.0+) or `New conversation each run`
- **Model tier:** `Pro` (or `Flash` for lower quota)
- **Prompt:**

```text
Use the `ai-agent-discovery-engine` skill to run today's two-track (Fresh + Evergreen) AI Agent Discovery pass across GitHub, YouTube long-form, YouTube Shorts, official documentation, and MCP ecosystems for improving Antigravity and `d:/chikkom`.

1. Read `d:/chikkom/docs/discovery/catalogue.json` and `d:/chikkom/docs/discovery/watchlist.json` first to deduplicate unchanged projects.
2. Search Fresh and Evergreen tracks separately, extract video-to-resource links honestly (stating exact access level), and score all qualifying candidates using the 100-point rubric.
3. Save the full Section A–M report to `d:/chikkom/docs/discovery/reports/YYYY-MM-DD-discovery-report.md` and update `catalogue.json` and `watchlist.json` via `python d:/chikkom/docs/discovery/scripts/discovery_store.py`.
4. Run `python d:/chikkom/docs/discovery/scripts/capability_tree.py evaluate` and `python d:/chikkom/docs/discovery/scripts/capability_tree.py grow` to auto-graft safe `AUTO_GRAFT` skills/CLI wrappers/remote MCPs with receipts, while keeping heavy stdio MCPs, desktop apps, and `> 4B` models staged in `TREE.md` for explicit approval.
```

## CLI Session Timer Equivalent

Inside an active session, you can also run:

```text
/schedule "0 8 * * *" Use ai-agent-discovery-engine to run today's Fresh + Evergreen discovery pass and save the Section A-M report to d:/chikkom/docs/discovery/reports/.
```
