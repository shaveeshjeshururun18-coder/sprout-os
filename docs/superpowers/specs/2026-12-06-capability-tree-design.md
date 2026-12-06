# Self-Growing Capability Tree Engine — Design Spec

**Date:** 2026-12-06  
**Workspace:** `d:\chikkom` + `C:\Users\HP\.gemini`  
**Chosen Approach:** **Approach A — Guarded Auto-Growing Tree** (approved by user over Approach B unattended full-auto and Approach C recommend-only)  
**Target Environment:** Windows 11, `7.88 GB` RAM, `NVIDIA GeForce MX130` (`2 GB` VRAM), free storage `E:\` (`119.9 GB`), Python 3.12 (`uvx`), Node.js 22+, Git (`-c http.sslBackend=openssl`), SafeLatch (`safelatch_guard`).

---

## 1. Intent & Why

Turn `ai-agent-discovery-engine` and `d:\chikkom\docs\discovery\` from a static research ledger into an autonomous **Capability Tree** that:
1. **Evaluates** any candidate GitHub repo, MCP server, skill, CLI tool, or open-weight local model against real local hardware, conflict, security, and license constraints and outputs a clear verdict (`AUTO_GRAFT`, `STAGE_ON_DEMAND`, `SKIP_OVERLAP`, `REJECT_HW_OR_RISK`).
2. **Automatically integrates ("grows") safe, zero-bloat branches** into Antigravity & Mega Agent (`SKILL.md` skills, `0 MB`-idle CLIs, remote HTTP MCPs, `<= 4B` Ollama models on `E:\`, and `gateway/router.py` routes), saving pre-change snapshots and per-branch receipts with 1-command rollback.
3. **Stages heavy/risky capabilities** (RAM-consuming always-on stdio MCPs, multi-hundred-MB desktop Electron apps, conflicting CDP injectors, and `> 4B` dense models) into a 1-command toggle queue instead of silently freezing a `7.88 GB` RAM laptop.
4. **Renders all usable capabilities** as a live Markdown + JSON tree (`TREE.md` / `tree.json`) and surfaces them in `chikkom-mission-control`.

### Goals
- Deterministic, explainable usability grading for every item in `catalogue.json` + newly dropped URLs/Shorts/repos.
- Automatic, reversible integration for `AUTO_GRAFT` items with backup snapshots and JSON receipts.
- Unified local + cloud failover by adding Ollama (`http://127.0.0.1:11434/v1`) into `d:\chikkom\gateway\router.py` (`127.0.0.1:8090`), alongside model weights stored on `E:\OllamaModels`.
- Zero-RAM-bloat MCP Profile Switcher for toggling `mcp_config.json` presets (`core`, `ui-21st`, `web-research`, `swarm-ruflo`) without exceeding RAM bounds.

### Non-Goals & Anti-Goals
- **Non-Goal:** Automatically enabling 20+ always-on `npx`/`uvx` stdio MCP servers at startup or auto-downloading 20–400 GB model files.
- **Non-Goal:** Installing duplicate/conflicting CDP UI injectors (`obsidian-prism` alongside `agy-powertools`) or overwriting IDE UI binaries.
- **Anti-Goal:** Any unattended execution that drops free RAM dangerously low or leaves unrecoverable config mutations without a backup receipt.

---

## 2. Constraints & Compatibility Rules

| Constraint | Value / Source | Rule Applied by Usability Judge |
|---|---|---|
| Total System RAM | `7.88 GB` (`~1.8 GB` idle free) | Stdio MCPs capped at small active profile (`<= 5` active); dense local LLMs `> 4B` (`> 5 GB` peak RAM) -> `REJECT_HW_OR_RISK` (route to cloud/swarm instead) |
| GPU VRAM | `MX130` (`2 GB`) | Only `0.8B–4B` Ollama Q4 / `bonsai-4b`–`9b` Colibri (`<= 4B` preferred when IDE is open) fit smoothly |
| Disk Space | `C:\` `25.9 GB`, `D:\` `28.1 GB`, `E:\` `119.9 GB` | Set `OLLAMA_MODELS=E:\OllamaModels` and Colibri `--dir E:\colibri-models`; cloned repos kept lightweight (`--depth 1`) |
| Single CDP UI Injector | `agy-powertools` active (`v2.19.17`) | Reject any second Electron/CDP injector plugin (`SKIP_OVERLAP` / conflict) |
| Git TLS on Windows | `schannel: SEC_E_UNTRUSTED_ROOT` | All `git clone` subprocesses pass `-c http.sslBackend=openssl` |
| Security & Receipt Hygiene | `safelatch` + Nightshift receipt model | Every `AUTO_GRAFT` takes a target-config backup snapshot first, runs target verification check (`SKILL.md` frontmatter / CLI `--help` / health endpoint), and supports `tree.py rollback <id>` |

---

## 3. Architecture & Components

### 3.1 Data Files (`d:\chikkom\docs\discovery\`)
1. `catalogue.json` (existing) — extended cleanly with optional integration fields per project:
   - `integration_type`: `"skill" | "cli" | "remote_mcp" | "stdio_mcp" | "plugin" | "local_model" | "gateway" | "desktop_app" | "saas"`
   - `branch`: `"models_router" | "ui_frontend" | "code_intel" | "docs_web" | "automation_workflows" | "cloud_swarm" | "agent_harness"`
   - `ram_footprint_mb`: integer estimate (`0` for skills/CLIs/remote MCPs, `>= 80` for stdio MCPs, `>= 2500` for local LLMs)
   - `verdict`: `"ALREADY_LIVE" | "AUTO_GRAFT" | "STAGE_ON_DEMAND" | "SKIP_OVERLAP" | "REJECT_HW_OR_RISK"`
   - `verdict_reason`: concise explanation tied to local hardware/conflict state
2. `tree.json` (new, atomic JSON write) — live Capability Tree state tracking every grafted/staged/rejected node, timestamp, target path, verification result, and backup snapshot pointer.
3. `TREE.md` (new, auto-generated) — human-readable ASCII + categorized summary of all usable capabilities across branches (Trunk -> Branches -> Live / Auto-Grafted / Staged / Skipped).
4. `receipts/<YYYYMMDD>-<slug>.json` (new) — immutable receipt for each graft or rollback (`action`, `source_url`, `installed_paths`, `backups`, `checks_passed`, `status`).

### 3.2 Usability Judge & Tree Engine (`d:\chikkom\docs\discovery\scripts\capability_tree.py`)
Reuses `canonical_key`, `validate_scores`, `_load_json`, `_save_json` from `discovery_store.py` (keeps `discovery_store.py` backward-compatible).

Subcommands:
- `evaluate` — Re-evaluates all entries in `catalogue.json` (plus any candidate JSON/URL input) against live system metrics (`os`, total/free RAM, `E:` free GB, installed `~/.gemini/config/plugins`, active/disabled `mcp_config.json`, installed skills `~/.gemini/config/skills`, running ports `:8001`/`:8090`/`:11434`), updates `tree.json` and regenerates `TREE.md`.
- `grow [--dry-run] [--only <id>]` — Executes **`AUTO_GRAFT`** steps automatically (unless `--dry-run`):
  - **Skill / GitHub `SKILL.md` graft:** Clones shallow (`-c http.sslBackend=openssl --depth 1`) to temporary staging, scans files via Python safety check (rejects symlinks outside root, binary `.exe`/`.dll`, suspicious hooks) + records target hash, copies skill directory into `~/.gemini/config/skills/<name>/`, verifies valid YAML `SKILL.md` frontmatter (`name`, `description`).
  - **Python / Node CLI graft (`0 MB` idle RAM):** Verifies tool via `uv tool install` / `uvx` / `npm` dry check or generates a lean wrapper skill `~/.gemini/config/skills/<name>/SKILL.md` documenting verified CLI flags (e.g., `markitdown`, `api-anything`, `graphify`).
  - **Remote MCP graft:** Validates HTTPS URL & auth header schema, adds to `mcp_config.json` after creating timestamped backup in `receipts/backups/`.
  - **Gateway / Ollama wiring:** Ensures `router.py` includes Ollama (`127.0.0.1:11434/v1`) and verifies `/healthz` + `/v1/models` on `127.0.0.1:8090`.
- `stage` — Lists all **`STAGE_ON_DEMAND`** capabilities with estimated RAM cost and 1-command activation (`approve <id>` or `mcp-profile <profile>`).
- `approve <id>` — Explicitly moves a `STAGE_ON_DEMAND` item (e.g., `21st` MCP, `context7` MCP, `openui` workspace install, `CLI-Anything` install, `qwen3.5:2b` pull to `E:\OllamaModels`) into active state with backup + receipt.
- `rollback <receipt_id>` — Restores backed-up config files (`mcp_config.json`, etc.) and removes grafted directories created by that receipt.
- `mcp-profile <core|ui-21st|web-research|swarm-ruflo|status>` — Swaps named presets between `mcpServers` and `mcpServersDisabled` in `C:\Users\HP\.gemini\config\mcp_config.json` (default `core` keeps `github`, `git`, `firecrawl`, `<= 4` stdio servers to stay safe on `7.88 GB` RAM; remote HTTP MCPs like `21st` consume `0 MB` local RAM).

### 3.3 Unified Router Upgrade (`d:\chikkom\gateway\router.py`)
- Add `"ollama"` (`Backend("ollama", args.ollama_url, "openai", timeout=180)`) with CLI flags `--ollama-url` (default `http://127.0.0.1:11434/v1`) and `--no-ollama`.
- Update `ORDER = ("gemini", "kilo", "ollama", "fcc")` (or `"gemini", "kilo", "fcc", "ollama"` with `FALLBACK_MODEL["ollama"] = "qwen3.5:0.8b"` — *builder call:* pick `gemini -> kilo -> fcc -> ollama` so local Ollama handles explicit `qwen3.5:0.8b`/`phi4-mini:latest`/`gemma4:e2b` requests directly as owner **and** acts as zero-internet last-resort failover when cloud backends fail!).
- Handle empty `/v1/models` gracefully when Ollama has no models loaded or is stopped.

### 3.4 Storage Offload for Local Models (`E:\OllamaModels`)
- Set user environment variable `OLLAMA_MODELS=E:\OllamaModels` (creating `E:\OllamaModels`) and migrate or keep existing `%USERPROFILE%\.ollama\models` accessible without overflowing `C:` (`25.9 GB` free). *Builder note:* Do not delete `%USERPROFILE%\.ollama\models` automatically unless copied and verified or handled via directory junction / explicit move. Safe default: copy/symlink or set `OLLAMA_MODELS` only after user runs/confirms move, OR keep `E:\OllamaModels` ready for all new pulls. Let's make the setup script support `OLLAMA_MODELS=E:\OllamaModels` cleanly with a non-destructive junction/migration helper.

### 3.5 Antigravity Skill + Automation + Mission Control Surface
- Update `C:\Users\HP\.gemini\config\skills\ai-agent-discovery-engine\SKILL.md` + `d:\chikkom\docs\discovery\AUTOMATION_SETUP.md` so the daily pass invokes `capability_tree.py evaluate` + `capability_tree.py grow` for **`AUTO_GRAFT`** branches (`SKILL.md`, CLI tools, remote MCPs) while keeping heavy stdio MCPs/desktop apps in `STAGE_ON_DEMAND`.
- Add read-only `capabilityTree` summary block to `chikkom-mission-control` (`dist/server.mjs` + `dist/panel.html`) reading `d:\chikkom\docs\discovery\tree.json` so live/sprouted/staged/skipped branches are visible inside Antigravity.

---

## 4. Complete Verified Usability Map (Seeded Tree v1)

| Branch | Capability | Verdict | Why |
|---|---|---|---|
| **Models & Router** | `free-gemini-api` (`:8001`), `jcode` (`v1.4.0`), `Ollama` (`qwen3.5:0.8b`, `phi4-mini`, `gemma4:e2b` on `:11434`), Cloud Swarm (`instabox` / `box1..box16`) | `ALREADY_LIVE` | Running locally or active via swarm |
| **Models & Router** | Wire `ollama` backend into `d:\chikkom\gateway\router.py` (`:8090`) + `E:\OllamaModels` | `AUTO_GRAFT` | Enables unified OpenAI + Anthropic fallback to offline Ollama |
| **Models & Router** | Ollama `qwen3.5:2b` / `qwen3.5:4b` / `nomic-embed-text`; Colibri `bonsai-4b` / `bonsai-9b` on `E:\` | `STAGE_ON_DEMAND` | Large downloads (`1.2–4 GB`); pull on explicit command to `E:` |
| **Models & Router** | `decolua/9router`, `free LLM API`; `Colibri` `GLM-5.2 (744B)` / `12B+` dense LLMs | `SKIP_OVERLAP` / `REJECT_HW_OR_RISK` | Proxy overlaps `router.py`; `744B` needs `16–24 GB` min RAM (`> 7.88 GB` physical RAM) |
| **UI & Frontend** | `agy-powertools` (`v2.19.17` + Neon Obsidian `custom.css`), `modern-web-guidance-plugin` | `ALREADY_LIVE` | Installed in `~/.gemini/config/plugins/` |
| **UI & Frontend** | `nextlevelbuilder/ui-ux-pro-max-skill`, `davidhdev/react-bits` skill notes + `21st` remote HTTP MCP (`https://21st.dev/api/mcp`) | `AUTO_GRAFT` / `MCP_REMOTE` | Skills = `0 MB` idle RAM; `21st` is remote HTTP MCP (`0 MB` RAM) with API key already in `mcp_config.json` |
| **UI & Frontend** | `thesysdev/openui` (`d:\chikkom\openui` `npm install`) | `STAGE_ON_DEMAND` | Requires `npm install` + dev server when building a React GenUI app |
| **Code Intel** | `agy-fast`, `agy-memory`, `safelatch`, `context-mode`, `context-dock`, `agent-dock`, `nightshift`, `github`, `git` | `ALREADY_LIVE` | Active Antigravity plugins/MCPs |
| **Code Intel** | `safishamsi/graphify` (`uvx graphifyy` / CLI skill) | `AUTO_GRAFT` | Cuts token waste via codebase knowledge graphs (`0 MB` idle RAM) |
| **Code Intel** | `serena`, `context7`, `ruflo`, `sequential-thinking`, `memory` stdio MCPs | `STAGE_ON_DEMAND` | Local processes consume RAM; activate per task via `mcp-profile` |
| **Docs & Web Data** | `firecrawl` MCP, `last30days` skill, `api-anything` CLI, `markitdown` (`uvx`) | `ALREADY_LIVE` / `AUTO_GRAFT` | Wire `api-anything` & `markitdown` wrapper skills (`0 MB` idle RAM) |
| **Docs & Web Data** | `HKUDS/CLI-Anything` (`cli-anything-hub`) | `STAGE_ON_DEMAND` | Clone/install when wrapping a specific desktop GUI app |
| **Automation / SaaS** | `n8n-io/nod` (heavy desktop app), `boxes.dev` (paid), `Jellysite` (SaaS), `ais-dev` URL | `REJECT_HW_OR_RISK` / `SKIP_OVERLAP` | Heavy duplicate of Antigravity+`instabox`, SaaS-only, or raw URL creds |

---

## 5. Testing & Verification Plan

1. **Unit tests (`pytest` / `unittest` under `d:\chikkom\tests\test_capability_tree.py`):**
   - Rubric scoring, RAM/disk/conflict usability rules (`> 4B` or `GLM-5.2` rejected for `7.88 GB`, overlapping CDP UI rejected, skill/remote MCP promoted to `AUTO_GRAFT`).
   - Safe backup + `grow --dry-run` + real temp-dir `grow` + receipt creation + `rollback` restoration.
   - `mcp-profile` preset switching preserves disabled keys safely and creates rollback backup.
   - `router.py` tests: `ollama` backend catalog merge, owner selection, and failover from offline backend to `ollama`.
2. **Mission Control JS test (`chikkom-mission-control/tests/server.test.mjs`):**
   - Verifies `collectChikkomStatus()` safely reads `tree.json` (or handles missing file cleanly).
3. **Live end-to-end verification:**
   - Run `capability_tree.py evaluate` + `capability_tree.py grow` to generate `tree.json`, `TREE.md`, and graft the initial `AUTO_GRAFT` batch (`graphify` skill, `ui-ux-pro-max-skill`, `markitdown`/`api-anything` CLI skills, optional `21st` remote MCP toggle, `router.py` Ollama backend).
   - Start/ping `router.py` (`/healthz` + `/v1/models`) and confirm local Ollama models appear alongside Free Gemini.

---

## 6. Builder Check (Self-Review Against `brainstorming` Criteria)

- **Are all external inputs / schemas concrete?** Yes: `catalogue.json`, `tree.json`, `TREE.md`, `receipts/<id>.json`, `mcp_config.json`, `router.py` CLI args, and `chikkom-mission-control` payload fields are defined.
- **Ambiguities resolved as explicit builder calls:**
  - `router.py` failover `ORDER`: `gemini -> kilo -> fcc -> ollama` (local Ollama serves explicit local model names directly and acts as offline fallback last-resort).
  - `21st` MCP (`https://21st.dev/api/mcp`): HTTP remote MCP (`0 MB` local RAM footprint), safe to treat as remote connector rather than stdio bloat.
  - Non-destructive `E:\OllamaModels` wiring: do not forcefully delete user's existing `C:\Users\HP\.ollama\models` automatically; provide clean `OLLAMA_MODELS` configuration & safe migration command.
  - Only static security/symlink/license checks run automatically on grafted skills before copying into `~/.gemini/config/skills/` — no arbitrary untrusted `postinstall` scripts run unattended.
