---
name: ai-agent-discovery-engine
description: Daily AI Agent Project Discovery and Integration Research Engine (Field Guide v1.0). Use when researching GitHub, YouTube long-form, YouTube Shorts, official docs, MCP ecosystems, and communities across Fresh + Evergreen tracks to evaluate, score (100-pt rubric), deduplicate, and report capabilities to integrate into Antigravity/chikkom.
---

# AI Agent Discovery Engine (Field Guide v1.0)

**Central Rule:** Do not search only for what is trending today. Search for what will make the agent better. A project can be two weeks old or ten years old: include it when it is relevant, reliable, safe enough to consider, and genuinely useful.

**Not a Top-Five Newsletter:** Never apply an arbitrary top-5 or top-10 cap. Include every candidate that meets the quality threshold, and never pad with weak items.

## 1. Two-Track Search Strategy

Always run **both** independent tracks:
- **Track A — Fresh Discovery:** New projects, releases, meaningful commits, new integrations, new docs, recent tutorials, and rising adoption. Record actual dates.
- **Track B — Evergreen Discovery:** Older repositories, mature frameworks, foundational libraries, stable MCP servers, dependable APIs, and proven utilities of ANY age. Quiet is not the same as abandoned.

**Freshness Labels (separate from score):** `newly released` | `recently updated` | `newly trending` | `older but newly relevant` | `evergreen/established` | `mature/stable` | `legacy/abandoned`.

## 2. Sources & Video-to-Resource Extraction

Search across: **GitHub**, **YouTube long-form**, **YouTube Shorts** (never silently skip Shorts), **Official documentation**, **Developer communities**, **AI ecosystems**, and **Visual/game resources**.

For every YouTube video or Short, record:
- Exact title, creator, upload date (if visible), direct URL
- **Access level** (be strictly honest): `Watched/visually inspected` | `Captions/transcript available` | `Description only` | `Metadata only`
- **Extracted resources** (repo, API, MCP server, package, model, dataset, docs)
- **Match status**: `Verified link` | `Likely match` | `Mentioned - not verified` | `No repository link found`

## 3. 100-Point Evaluation Rubric & Action Labels

Score every candidate on:
1. **Agent relevance (25)** — Solves a real agent capability gap
2. **Capability impact (20)** — Quality, autonomy, reach, or reliability gain
3. **Integration feasibility (15)** — Documented MCP/API/SDK/CLI and runtime fit
4. **Reliability & maintenance (15)** — Stability, releases, compatibility (not raw commit recency alone)
5. **Documentation & examples (10)** — Clear setup, API reference, troubleshooting
6. **Security & privacy (10)** — Least privilege, secret hygiene, no unsafe install/telemetry
7. **License & cost fit (5)** — Clear license and acceptable cost/resource footprint

**Action labels:** `Integrate soon` | `Prototype/test` | `Study` | `Watch` | `Skip/high risk`.

## 4. Persistent Knowledge Store, Growing Tree & Deduplication

Before reporting, check and update the persistent store in `d:/chikkom/docs/discovery/`:
- Catalogue: `d:/chikkom/docs/discovery/catalogue.json`
- Watchlist: `d:/chikkom/docs/discovery/watchlist.json`
- Capability Tree state & Markdown view: `d:/chikkom/docs/discovery/tree.json`, `d:/chikkom/docs/discovery/TREE.md`
- Daily reports: `d:/chikkom/docs/discovery/reports/YYYY-MM-DD-discovery-report.md`
- Store & Tree CLIs:
  - `python d:/chikkom/docs/discovery/scripts/discovery_store.py ...`
  - `python d:/chikkom/docs/discovery/scripts/capability_tree.py evaluate`
  - `python d:/chikkom/docs/discovery/scripts/capability_tree.py grow` (guarded `AUTO_GRAFT` only)
  - `python d:/chikkom/docs/discovery/scripts/capability_tree.py mcp-profile <core|ui-21st|web-research|swarm-ruflo|status>`

Deduplicate by canonical URL/repo (`owner/repo`), not name alone. Revisit unchanged projects only on meaningful updates or new use cases.

## 5. Mandatory Report Structure (Sections A–M)

Every full report MUST include:
- **A. Coverage and summary** (date, window, sources checked, trends, access limits)
- **B. Agent capability opportunities**
- **C. Full project catalogue** (grouped by category, using standard Project Card fields)
- **D. MCP / API / SDK radar**
- **E. GitHub repository intelligence** (Fresh + Evergreen)
- **F. YouTube long-form**
- **G. YouTube Shorts**
- **H. Video-to-resource ledger**
- **I. Docs, papers, models and datasets**
- **J. Visual and game resources**
- **K. Integration proposals** (Quick wins / Medium-effort prototypes / Advanced experiments)
- **L. Watchlist**
- **M. Verification gaps** (what could not be accessed or confirmed)

## 6. Guarded Growing Tree & Integrity Boundary

- Never fabricate URLs, stars, versions, endpoints, or tool names. Mark unknowns as `unknown`.
- Never claim to have watched a video or read a transcript when only title/description was accessible.
- **Guarded Auto-Growth Only:** `capability_tree.py grow` may automatically integrate **`AUTO_GRAFT`** items ONLY (`SKILL.md` skills passing static symlink/binary validation, zero-RAM CLI wrappers, `remote_mcp` HTTPS entries, and `gateway/router.py` routes) with backup snapshots + receipts in `d:/chikkom/docs/discovery/receipts/`.
- **Stage Heavy / Risky Items:** Always keep local stdio MCPs exceeding RAM budget, full desktop apps, duplicate CDP injectors, and `> 4B` dense local models in `STAGE_ON_DEMAND` / `SKIP_OVERLAP` / `REJECT_HW_OR_RISK` for explicit user approval (`capability_tree.py approve <id>`).
