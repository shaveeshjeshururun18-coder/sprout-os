# AI Agent Discovery Engine — Daily Report (2026-12-05)

## A. Coverage and Summary
- **Report Date:** 2026-12-05 (`Asia/Kolkata`)
- **Tracks Executed:** Track A (Fresh discoveries) + Track B (Evergreen / established projects)
- **Sources Checked:** GitHub (`search_repositories`, READMEs), Official Antigravity Docs (`antigravity.google/docs/*`), YouTube Long-Form & YouTube Shorts (`web-search` + `fetchWebContent`).
- **Source-Access Limits:** YouTube pages returned titles and search snippets/descriptions only (`Metadata / Description only`); full video playback and raw audio transcripts were not accessed, and no inaccessible content is claimed.

---

## B. Agent Capability Opportunities
1. **GUI-to-CLI Software Control (`HKUDS/CLI-Anything`):** Wrap desktop applications (Obsidian, LibreOffice, Shotcut, QGIS, etc.) into agent-native CLIs with `SKILL.md` skills without writing custom MCP servers.
2. **Context & Quota Compression (`agy-fast`, `context-mode`, `context-dock`):** Already integrated locally to reduce turn count, log bloat, and 8 GB RAM overhead.
3. **Workflow Automation Bridge (`czlonkowski/n8n-mcp`, `nerding-io/n8n-nodes-mcp`):** Allow Antigravity to build, validate, and debug n8n AI agent workflows directly via MCP.
4. **Diagramming via MCP (`DayuanJiang/next-ai-draw-io`):** Generate and edit architecture/flow diagrams directly from chat.

---

## C. Full Project Catalogue (Scored on 100-Point Rubric)

| Project | Category | Freshness | Integration Path | License | Score | Action |
|---|---|---|---|---|---|---|
| [INK-Q/agy-fast](https://github.com/INK-Q/agy-fast) | Engineering quality | Newly released | Antigravity Plugin (installed v0.3.4) | MIT | **99/100** | Integrate soon (Done) |
| [Domush/antigravity-plugin-context-mode](https://github.com/Domush/antigravity-plugin-context-mode) | Memory & knowledge | Recently updated | Antigravity Plugin (installed v2.0.2) | MIT | **95/100** | Integrate soon (Done) |
| [WhiteBr1ck/agy-powertools](https://github.com/WhiteBr1ck/agy-powertools) | Engineering quality | Newly released | Antigravity UI Plugin (installed v2.19.17) | MIT | **94/100** | Integrate soon (Done) |
| [microsoft/markitdown](https://github.com/microsoft/markitdown) | Memory & knowledge | Evergreen / established | MCP server (active in `mcp_config.json`) | MIT | **94/100** | Integrate soon (Active) |
| [HKUDS/CLI-Anything](https://github.com/HKUDS/CLI-Anything) | APIs & building blocks | Recently updated | CLI + `SKILL.md` (`CLI-Hub`) | Apache-2.0 | **93/100** | Prototype/test |
| [PrefectHQ/fastmcp](https://github.com/PrefectHQ/fastmcp) | MCP & tool ecosystems | Evergreen / established | Python SDK | Apache-2.0 | **92/100** | Study |
| [microsoft/playwright-mcp](https://github.com/microsoft/playwright-mcp) | Browser & computer use | Evergreen / established | MCP server | Apache-2.0 | **90/100** | Watch |
| [mvanhorn/last30days-skill](https://github.com/mvanhorn/last30days-skill) | Agents & orchestration | Recently updated | `SKILL.md` (installed v4.8.1) | MIT | **89/100** | Integrate soon (Active) |
| [czlonkowski/n8n-mcp](https://github.com/czlonkowski/n8n-mcp) | Agents & orchestration | Recently updated | MCP server | Unknown (verify) | **83/100** | Prototype/test |
| [DayuanJiang/next-ai-draw-io](https://github.com/DayuanJiang/next-ai-draw-io) | Design & visual systems | Recently updated | MCP server / Web app | Apache-2.0 | **83/100** | Prototype/test |
| [decolua/9router](https://github.com/decolua/9router) | Models & data | Recently updated | Local API Proxy | MIT | **78/100** | Study |

---

## D. MCP / API / SDK Radar
- **`microsoft/markitdown` (MIT, Evergreen):** Converts PDF, DOCX, PPTX, XLSX, images, audio, and YouTube URLs to LLM-friendly Markdown. *Local status:* Already wired in `mcp_config.json`.
- **`czlonkowski/n8n-mcp` (23,344★, TypeScript):** MCP server to build, validate, debug, and run workflows on any n8n instance.
- **`nerding-io/n8n-nodes-mcp` (3,042★, TypeScript):** n8n custom node for consuming MCP tools inside n8n workflows.
- **`PrefectHQ/fastmcp` (28,864★, Apache-2.0, Evergreen):** Standard Python SDK for building custom MCP servers.
- **`google-antigravity/antigravity-sdk-python` (4,406★):** Official Python SDK for programmatic Antigravity agents and hooks.

---

## E. GitHub Repository Intelligence (Fresh + Evergreen)
- **Fresh Track:** `HKUDS/CLI-Anything` (71,149★, updated 2026-12-05, Apache-2.0), `INK-Q/agy-fast` (3,976★), `WhiteBr1ck/agy-powertools` (4,637★), `gjellerup1857/antigravity-context-dock` (v1.6.2, MIT), `safelatch-dev/safelatch` (v0.3.1, MIT).
- **Evergreen Track:** `microsoft/markitdown` (MIT), `PrefectHQ/fastmcp` (28,864★), `microsoft/playwright-mcp` (40,549★), `activepieces/activepieces` (25,884★), `zylon-ai/private-gpt` (57,663★), `github/github-mcp-server` (34,989★).

---

## F. YouTube Long-Form
- *Inside Google Antigravity 2.0: The complete developer guide* (`https://www.youtube.com/watch?v=Dk4MD6TNiWE`) — Access: Title & description snippet. Takeaway: Antigravity 2.0 desktop architecture & Orchestrator walkthrough.
- *Antigravity Series — Part 4/5: Antigravity Customizations* (`https://www.youtube.com/watch?v=G5IJJNDJ6Mk`) — Access: Title & description snippet. Takeaway: `.agents/`, Rules, Skills, Plugins, Hooks, Sidecars, and MCP Apps.
- *Google Antigravity: Boost vs Swarm vs Teamwork Explained!* (`https://www.youtube.com/watch?v=E7aaL3zRigw`) — Access: Title & description snippet. Takeaway: Picking `/boost`, `/swarm`, or `/teamwork` to control quota burn.

---

## G. YouTube Shorts
1. **MCP Is Officially Cooked: This Repo Lets AI Use Any App on Your PC** (`https://www.youtube.com/shorts/cezmapkA6S0`) — Access: Title + search description snippet.
2. **Run Claude Code With Unlimited Usage for Free - 9Router** (`https://www.youtube.com/shorts/21LvkiDcMi0`) — Access: Title + URL.
3. **Free Claude AI Tool: Analyze YouTube, Reddit & X Without Paid APIs!** (`https://www.youtube.com/shorts/62SP1tLPyJA`) — Access: Title + search description snippet.
4. **The GitHub repo making old software callable by AI agents #Shorts** (`https://www.youtube.com/watch?v=8CaGNLxlJD4`) — Access: Title + search description snippet.

---

## H. Video-to-Resource Extraction Ledger

| Video / Short | Resource | Resource URL | Evidence Source | Match Status |
|---|---|---|---|---|
| `shorts/cezmapkA6S0` | `HKUDS/CLI-Anything` | https://github.com/HKUDS/CLI-Anything | Search description snippet + GitHub README | **Verified link** |
| `shorts/21LvkiDcMi0` | `decolua/9router` | https://github.com/decolua/9router | Video title + GitHub search | **Verified link** |
| `shorts/62SP1tLPyJA` | `mvanhorn/last30days-skill` | https://github.com/mvanhorn/last30days-skill | Description match (`YouTube, Reddit, X without paid APIs`) | **Likely match** |
| `watch?v=G5IJJNDJ6Mk` | Google Antigravity Docs (Plugins/Hooks/MCP Apps) | https://antigravity.google/docs/plugins | Description topics + official docs | **Verified link** |

---

## I. Docs, Papers, Models and Datasets
- **Official Antigravity Docs:** `antigravity.google/docs/features`, `docs/plugins`, `docs/mcp-apps`, `docs/hooks`, `docs/dynamic-workflows`, `docs/swarm/`, `docs/changelog` (v2.38.0, Dec 3, 2026).
- **Tech Report:** *CLI-Anything* (`https://arxiv.org/abs/2606.03854`).

---

## J. Visual and Game Resources
- `DayuanJiang/next-ai-draw-io` (Apache-2.0) for AI-authored draw.io architecture diagrams.

---

## K. Integration Proposals
- **Quick Win (Done locally):** `agy-fast`, `agy-memory`, `safelatch`, `context-mode`, `context-dock`, `agy-powertools`, `chikkom-mission-control`, `firecrawl` in `auto-tool-router`.
- **Medium-Effort Prototype:** Test `HKUDS/CLI-Anything` (`pip install cli-anything-hub`) on 1–2 local tools, or `czlonkowski/n8n-mcp` if running a local n8n instance.

---

## L. Watchlist
- **`Jellysite`:** Mentioned by user; GitHub search returned only 0-star personal repos (`JellySugar/Jellysite`, `DashedJelly/JellySite`). Status: `mentioned-not-verified` (clarify exact URL/spelling).
- **`umbertotancorre/youtube-mcp-cli`:** Watch for YouTube transcript MCP support on Windows.

---

## M. Verification Gaps
- Full YouTube video audio/transcripts were not directly accessible (`Metadata / Description only`).
- `czlonkowski/n8n-mcp` license field was not verified from its `LICENSE` file in this pass.
- `"Nod n8n agent repo"` mapped to `czlonkowski/n8n-mcp` / `nerding-io/n8n-nodes-mcp` / `firecrawl/n8n-nodes-firecrawl` / `pjawz/n8n-nodes-agent2agent`; confirm if a specific `nod`-prefixed repo was intended.
