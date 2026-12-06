# Self-Growing Capability Tree Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build an autonomous **Self-Growing Capability Tree** over `d:\chikkom\docs\discovery\`, add local Ollama (`127.0.0.1:11434`) failover + `E:\OllamaModels` support to `gateway/router.py`, surface the live tree in `chikkom-mission-control`, and run the first guarded growth pass across all verified repos/skills/MCPs.

**Architecture:** Extend `discovery_store.py` with `capability_tree.py` containing a deterministic Usability Judge (evaluating Windows, `7.88 GB` RAM, `MX130 2 GB` VRAM, disk, plugin overlap, license, and static safety), a guarded Auto-Grafter with backup snapshots + JSON receipts + rollback, and an on-demand `mcp-profile` switcher for `mcp_config.json`. Wire `ollama` into `gateway/router.py` so `:8090` unifies Free Gemini (`:8001`), Kilo, FCC, and local Ollama (`:11434`), and display live tree metrics inside `chikkom-mission-control`.

**Tech Stack:** Python 3.12 (`stdlib`: `json`, `pathlib`, `subprocess`, `shutil`, `urllib`, `argparse`, `unittest`), Node.js 22+ (`node:test`, ESM), `git -c http.sslBackend=openssl`, `uvx`, `D:\Ollama\ollama.exe`.

**Spec:** [2026-12-06-capability-tree-design.md](file:///d:/chikkom/docs/superpowers/specs/2026-12-06-capability-tree-design.md)

## Global Constraints

- Target machine: Windows 11, `7.88 GB` physical RAM (`~1.8 GB` idle free), `NVIDIA GeForce MX130` (`2 GB` VRAM), free storage `E:\` (`119.9 GB`).
- Active local stdio MCP servers in default `core` profile capped `<= 5`; dense local models `> 4B` or `GLM-5.2` (`16–24 GB` min RAM) MUST resolve to `REJECT_HW_OR_RISK`.
- New Ollama/Colibri weights store under `E:\OllamaModels` / `E:\colibri-models`; existing `%USERPROFILE%\.ollama\models` stays intact unless explicitly migrated.
- Single CDP UI injector rule (`agy-powertools` only); duplicate UI injectors MUST resolve to `SKIP_OVERLAP`.
- All `git clone` subprocesses pass `-c http.sslBackend=openssl`.
- Every `AUTO_GRAFT` creates pre-change backups + immutable JSON receipt in `d:\chikkom\docs\discovery\receipts\` and supports `rollback <receipt_id>`; static validation only (no symlink escape, no binary `.exe`/`.dll` inside grafted skills, no unattended `postinstall` execution).
- `gateway/router.py` binds loopback only (`127.0.0.1`, `localhost`, `::1`).

## Review Focus

- Cloned skill repo contains symlink pointing outside root or unexpected executable binary (`.exe`/`.dll`/`.bat`): static scanner must reject graft cleanly before copying any file to `~/.gemini/config/skills/` (`tests/test_capability_tree.py::test_validate_skill_tree_rejects_symlinks_and_binaries`).
- `mcp-profile` switch or `rollback` on malformed or partially updated `mcp_config.json`: profile switch preserves untouched disabled servers cleanly and `rollback` restores byte-identical original `mcp_config.json` (`tests/test_capability_tree.py::test_mcp_profile_switch_and_rollback`).
- Hardware judge given oversized local model (`744B GLM-5.2`, `qwen3.5:9b`, `gemma4:12b`) or duplicate CDP UI injector: must return `REJECT_HW_OR_RISK` / `SKIP_OVERLAP`, never `AUTO_GRAFT` (`tests/test_capability_tree.py::test_evaluate_hardware_limits_and_overlaps`).
- Ollama (`127.0.0.1:11434`) offline or returning empty model list during `gateway/router.py` startup or failover: `Catalogs.refresh()` must keep an empty set without crashing and preserve `gemini`/`kilo` routing (`tests/test_gateway_router.py::test_router_handles_offline_ollama_and_failover`).
- `chikkom-mission-control` (`collectChikkomStatus()`) when `tree.json` is absent or invalid JSON: must return a safe empty `capabilityTree` object without throwing (`tests/server.test.mjs`).

---

### Task 1: Usability Judge & Seeded Tree Evaluator

**Files:**
- Modify: `d:\chikkom\docs\discovery\scripts\discovery_store.py` (keep helpers reusable; export `save_json`/`load_json` if needed cleanly)
- Create: `d:\chikkom\docs\discovery\scripts\capability_tree.py`
- Test: `d:\chikkom\tests\test_capability_tree.py`

**Interfaces:**
- Consumes: `discovery_store.canonical_key`, `discovery_store.validate_scores`, `discovery_store.CATALOGUE_PATH`
- Produces:
  - `CapabilityEnv(total_ram_gb: float, free_ram_gb: float, vram_gb: float, disk_e_free_gb: float, installed_plugins: set[str], installed_skills: set[str], active_mcps: set[str], disabled_mcps: set[str])`
  - `judge_candidate(entry: dict, env: CapabilityEnv) -> dict` returning `{canonical_id, name, branch, integration_type, ram_footprint_mb, verdict, verdict_reason, action_hint}`
  - `evaluate_catalogue(catalogue_path: Path, tree_path: Path, tree_md_path: Path, env: CapabilityEnv | None = None) -> dict`
  - CLI subcommand: `python d:\chikkom\docs\discovery\scripts\capability_tree.py evaluate`

- [ ] **Step 1: Write failing tests for usability verdicts and TREE.md/tree.json generation**

Write `tests/test_capability_tree.py` testing:
- `test_evaluate_hardware_limits_and_overlaps`: verifies `GLM-5.2 (744B)` (`ram_min_gb: 16`) -> `REJECT_HW_OR_RISK`; `obsidian-prism` (`overlaps_plugin: "agy-powertools"`) -> `SKIP_OVERLAP`; `safishamsi/graphify` (`integration_type: "skill"`, `license: "MIT"`, score `92`, `ram_footprint_mb: 0`) -> `AUTO_GRAFT`; `context7` (`integration_type: "stdio_mcp"`, `ram_footprint_mb: 120`) -> `STAGE_ON_DEMAND`; `21st` (`integration_type: "remote_mcp"`, `ram_footprint_mb: 0`) -> `AUTO_GRAFT`.
- `test_evaluate_writes_tree_json_and_tree_md`: runs `evaluate_catalogue(...)` against a temp `catalogue.json` and verifies `tree.json` counts + `TREE.md` sections exist (`ALREADY_LIVE`, `AUTO_GRAFT`, `STAGE_ON_DEMAND`, `SKIP_OVERLAP`, `REJECT_HW_OR_RISK`).

- [ ] **Step 2: Run test to verify it fails**

Run: `python -m unittest tests.test_capability_tree -v`
Expected: FAIL (`ModuleNotFoundError: No module named 'capability_tree'`)

- [ ] **Step 3: Implement `CapabilityEnv`, `detect_env()`, `judge_candidate()`, `evaluate_catalogue()`, `render_tree_md()` in `d:\chikkom\docs\discovery\scripts\capability_tree.py`**

Implement deterministic rule order:
1. Already installed plugin/skill/active MCP/gateway -> `ALREADY_LIVE`
2. Explicit overlap (`overlaps_plugin in env.installed_plugins` or `overlaps_tool`) -> `SKIP_OVERLAP`
3. Hardware/Risk violations (`ram_min_gb > env.total_ram_gb`, `integration_type == "desktop_app"`, `saas_only == True`, `risk_flag == True`) -> `REJECT_HW_OR_RISK`
4. Safe zero-RAM / thin integrations (`integration_type in {"skill", "cli_wrapper", "remote_mcp", "router_backend"}` with `total_score >= 80` and safe license `MIT`/`Apache-2.0`/`BSD-3-Clause` or local config) -> `AUTO_GRAFT`
5. Heavy local runtimes (`stdio_mcp`, `local_model` `<= 4B`, `workspace_repo` requiring `npm install`/`pip`) -> `STAGE_ON_DEMAND`
Fallback: `STAGE_ON_DEMAND` or `SKIP_OVERLAP`. Write `tree.json` atomically (temp write + `os.replace`) and render grouped `TREE.md`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `python -m unittest tests.test_capability_tree -v`
Expected: PASS

---

### Task 2: Safe Auto-Grafter, Static Safety Scanner, Receipt & Rollback Engine

**Files:**
- Modify: `d:\chikkom\docs\discovery\scripts\capability_tree.py`
- Modify: `d:\chikkom\tests\test_capability_tree.py`

**Interfaces:**
- Consumes: `evaluate_catalogue`, `judge_candidate`
- Produces:
  - `validate_skill_tree(source_dir: Path) -> list[str]` (returns error list; empty list means safe)
  - `create_backup(paths: list[Path], backup_dir: Path) -> dict[str, str]`
  - `graft_skill_from_dir(slug: str, source_dir: Path, skills_root: Path, receipt_dir: Path) -> dict`
  - `graft_cli_wrapper_skill(slug: str, skill_md: str, skills_root: Path, receipt_dir: Path) -> dict`
  - `grow_tree(catalogue_path: Path, tree_path: Path, tree_md_path: Path, skills_root: Path, mcp_config_path: Path, receipt_dir: Path, dry_run: bool = False, only_id: str = "", fetcher=None) -> dict`
  - `rollback_receipt(receipt_path: Path) -> dict`
  - CLI subcommands: `grow [--dry-run] [--only <id>]`, `approve <id>`, `rollback <receipt_id>`

- [ ] **Step 1: Write failing tests for static safety check, graft receipt, dry-run, and rollback**

Add to `tests/test_capability_tree.py`:
- `test_validate_skill_tree_rejects_symlinks_and_binaries`: creates temp dir with an `.exe` file and missing/invalid `SKILL.md` frontmatter, asserts `validate_skill_tree()` returns non-empty error list (and checks symlink rejection where OS permits).
- `test_graft_and_rollback_skill_and_config`: grafts a valid skill dir (`SKILL.md` with YAML `name` + `description`) and CLI wrapper skill into a temp `skills_root`, asserts receipt JSON created in `receipts/`, skill copied cleanly, then runs `rollback_receipt(receipt_path)` and asserts grafted directory is removed cleanly.
- `test_grow_dry_run_makes_no_writes`: runs `grow_tree(..., dry_run=True)` and asserts zero files written into temp `skills_root` or `receipts/`.

- [ ] **Step 2: Run tests to verify failure**

Run: `python -m unittest tests.test_capability_tree -v`
Expected: FAIL (`AttributeError` / missing functions)

- [ ] **Step 3: Implement static validator, `git clone -c http.sslBackend=openssl --depth 1` fetcher, receipt writer, `grow_tree`, `approve`, and `rollback_receipt`**

Ensure:
- `validate_skill_tree(source_dir)` verifies `SKILL.md` starts with valid YAML frontmatter containing `name:` and `description:`, rejects symlinks (`is_symlink()` or `realpath` escaping `source_dir`), and blocks `.exe`, `.dll`, `.bat`, `.cmd`, `.ps1`, `.vbs`, `.msi` binaries.
- GitHub repo grafts check candidate root or `skills/` / `.agents/skills/` inside cloned repo; extract only the verified skill folder (`SKILL.md` + optional `references/`/`scripts/` passing validation) into `skills_root/<slug>/`, then delete temp clone dir.
- Receipts store `receipt_id`, `timestamp`, `canonical_id`, `action`, `installed_paths`, `backups` (`{original_path: backup_path}`), `checks_passed`, and `status`.

- [ ] **Step 4: Run tests to verify pass**

Run: `python -m unittest tests.test_capability_tree -v`
Expected: PASS

---

### Task 3: Zero-RAM-Bloat MCP Profile Switcher

**Files:**
- Modify: `d:\chikkom\docs\discovery\scripts\capability_tree.py`
- Modify: `d:\chikkom\tests\test_capability_tree.py`

**Interfaces:**
- Produces:
  - `MCP_PROFILES`:
    - `"core"`: `{"github", "git", "firecrawl", "21st"}` (`21st` is remote HTTP `0 MB` local RAM)
    - `"ui-21st"`: `{"github", "git", "firecrawl", "21st", "context7"}`
    - `"web-research"`: `{"github", "git", "firecrawl", "21st", "web-search", "api-anything"}`
    - `"swarm-ruflo"`: `{"github", "git", "firecrawl", "21st", "ruflo", "memory", "sequential-thinking"}`
  - `apply_mcp_profile(profile_name: str, mcp_config_path: Path, receipt_dir: Path, dry_run: bool = False) -> dict`
  - CLI subcommand: `mcp-profile <core|ui-21st|web-research|swarm-ruflo|status>`

- [ ] **Step 1: Write failing test for profile switch and byte-identical rollback**

Add `test_mcp_profile_switch_and_rollback` to `tests/test_capability_tree.py`: creates temp `mcp_config.json` mirroring `mcpServers` + `mcpServersDisabled` (including `21st`, `context7`, `ruflo`, `arxiv`, `github`, `git`, `firecrawl`), switches to `ui-21st`, asserts `21st` and `context7` moved to `mcpServers`, untouched servers like `arxiv` remain in `mcpServersDisabled`, total `stdio` active count `<= 5`, backup + receipt written, then calls `rollback_receipt(...)` and asserts `mcp_config.json` bytes match original 100%.

- [ ] **Step 2: Run test to verify failure**

Run: `python -m unittest tests.test_capability_tree.TestCapabilityTree.test_mcp_profile_switch_and_rollback -v`
Expected: FAIL

- [ ] **Step 3: Implement `apply_mcp_profile()` and `stage` CLI view**

Use atomic JSON write after backing up `mcp_config.json`; never drop custom keys (`env`, `headers`, `serverUrl`, `command`, `args`); enforce active stdio server count `<= 5`.

- [ ] **Step 4: Run full capability tree test file**

Run: `python -m unittest tests.test_capability_tree -v`
Expected: PASS

---

### Task 4: Unified Router Ollama Failover (`gateway/router.py`) + `E:\OllamaModels` Prep

**Files:**
- Modify: `d:\chikkom\gateway\router.py:48-54`, `:106-163`, `:611-650`
- Test: `d:\chikkom\tests\test_gateway_router.py`

**Interfaces:**
- Consumes: `gateway.router.Backend`, `gateway.router.Catalogs`, `gateway.router.Router`, `gateway.health.HealthRegistry`
- Produces:
  - `ORDER = ("gemini", "kilo", "fcc", "ollama")`
  - `FALLBACK_MODEL["ollama"] = "qwen3.5:0.8b"` (overridable via `--ollama-model`)
  - CLI flags `--ollama-url` (default `"http://127.0.0.1:11434/v1"`), `--no-ollama`

- [ ] **Step 1: Write failing tests for Ollama catalog merge, owner routing, and offline resilience**

Write `tests/test_gateway_router.py` with a local `ThreadingHTTPServer` mock backend (`mock_gemini`, `mock_ollama` returning `/v1/models` and `/v1/chat/completions`, plus an unreachable closed loopback port for offline test):
- `test_router_routes_explicit_ollama_model_and_fails_over_to_ollama`: verifies requests for `"qwen3.5:0.8b"` route to `ollama`; verifies requests when primary backend returns 503 fail over cleanly to `ollama` (`qwen3.5:0.8b`) via both `/v1/chat/completions` and `/v1/messages`.
- `test_router_handles_offline_ollama_and_failover`: verifies `Catalogs.refresh()` when `ollama` points to a closed loopback port leaves `sets["ollama"] == set()` without raising and continues serving `gemini`.

- [ ] **Step 2: Run test to verify failure**

Run: `python -m unittest tests.test_gateway_router -v`
Expected: FAIL (`ollama` not in `ORDER` / `FALLBACK_MODEL`)

- [ ] **Step 3: Update `d:\chikkom\gateway\router.py`**

Add `"ollama"` to `FALLBACK_MODEL` and `ORDER`, register `--ollama-url` and `--no-ollama` + `--ollama-model` in `main()`, add `backends["ollama"] = Backend("ollama", args.ollama_url, "openai", timeout=180)` when enabled, and verify loopback guard remains intact. Also add a safe helper or entry in `capability_tree.py` to create `E:\OllamaModels` (`119.9 GB` free) and record `OLLAMA_MODELS` env setup cleanly.

- [ ] **Step 4: Run router tests to verify pass**

Run: `python -m unittest tests.test_gateway_router -v`
Expected: PASS

---

### Task 5: Mission Control Visual Tree Panel + Discovery Skill/Automation Update

**Files:**
- Modify: `C:\Users\HP\.gemini\config\plugins\chikkom-mission-control\dist\server.mjs:68-95`
- Modify: `C:\Users\HP\.gemini\config\plugins\chikkom-mission-control\dist\panel.html:41-89`
- Modify: `C:\Users\HP\.gemini\config\plugins\chikkom-mission-control\tests\server.test.mjs`
- Modify: `C:\Users\HP\.gemini\config\skills\ai-agent-discovery-engine\SKILL.md:43-74`
- Modify: `d:\chikkom\docs\discovery\AUTOMATION_SETUP.md:12-27`

**Interfaces:**
- Produces:
  - `collectChikkomStatus(options?: { treePath?: string })` returning `capabilityTree: { available: boolean, updatedAt: string, counts: object, nodes: Array<{id, name, branch, verdict}> }`

- [ ] **Step 1: Write failing JS test for `capabilityTree` in `chikkom-mission-control/tests/server.test.mjs`**

Test:
- Missing `treePath` -> `status.capabilityTree.available === false`, `nodes.length === 0` (never throws).
- Valid temp `tree.json` -> `status.capabilityTree.available === true` and returns verdict counts + nodes.

- [ ] **Step 2: Run JS test to verify failure**

Run: `node --test "C:\Users\HP\.gemini\config\plugins\chikkom-mission-control\tests\server.test.mjs"`
Expected: FAIL (`capabilityTree` undefined)

- [ ] **Step 3: Update `server.mjs`, `panel.html`, `ai-agent-discovery-engine/SKILL.md`, and `AUTOMATION_SETUP.md`**

- `server.mjs`: read `options.treePath || process.env.CHIKKOM_TREE_JSON || 'd:/chikkom/docs/discovery/tree.json'` with `readJsonSafe`.
- `panel.html`: render a compact **Capability Tree Branches** list with color pills (`ALREADY_LIVE`, `AUTO_GRAFT`, `STAGE_ON_DEMAND`, `SKIP_OVERLAP`, `REJECT_HW_OR_RISK`).
- `SKILL.md` & `AUTOMATION_SETUP.md`: document `capability_tree.py evaluate` + `grow` guarded auto-integration rule (`AUTO_GRAFT` only; never unattended heavy stdio MCPs or `.exe` binaries).

- [ ] **Step 4: Run JS tests to verify pass**

Run: `node --test "C:\Users\HP\.gemini\config\plugins\chikkom-mission-control\tests\server.test.mjs"`
Expected: PASS

---

### Task 6: Seed All Verified Capabilities, Run Live Growth Pass & End-to-End Verification

**Files:**
- Modify: `d:\chikkom\docs\discovery\catalogue.json` (seed all verified repos/tools/models from Dec 5–6 research with usability metadata)
- Generate/Update via CLI: `d:\chikkom\docs\discovery\tree.json`, `d:\chikkom\docs\discovery\TREE.md`, `d:\chikkom\docs\discovery\receipts\*.json`
- Graft into `~/.gemini/config/skills/` + enable `21st` remote HTTP MCP via `mcp-profile` + create `E:\OllamaModels`

- [ ] **Step 1: Update `catalogue.json` with all researched repos/Shorts/models (`graphify`, `ui-ux-pro-max-skill`, `react-bits`, `markitdown`, `api-anything`, `CLI-Anything`, `openui`, `n8n-io/nod`, `colibri` models, `Ollama` models, `21st`, `free-gemini-api`, `jcode`)**

- [ ] **Step 2: Run `capability_tree.py evaluate` and `capability_tree.py grow --dry-run` first to inspect plan**

Run:
`python d:\chikkom\docs\discovery\scripts\capability_tree.py evaluate`
`python d:\chikkom\docs\discovery\scripts\capability_tree.py grow --dry-run`
Expected: Prints clean verdict breakdown, zero unintended overwrites.

- [ ] **Step 3: Run live `capability_tree.py grow`, prepare `E:\OllamaModels`, apply `core` MCP profile (with `21st` remote HTTP enabled, `<= 3` stdio MCPs), and verify `gateway/router.py` live**

Run:
- `python d:\chikkom\docs\discovery\scripts\capability_tree.py grow`
- Verify installed skills contain valid `SKILL.md` (`graphify`, `ui-ux-pro-max`, `react-bits`, `markitdown-cli`, `api-anything-cli`)
- Test `gateway/router.py` startup on loopback (`http://127.0.0.1:8090/healthz` & `/v1/models` showing BOTH Gemini + Ollama `qwen3.5:0.8b`, `phi4-mini:latest`, `gemma4:e2b`!)

- [ ] **Step 4: Run full verification suite**

Run:
- `python -m unittest tests.test_capability_tree tests.test_gateway_router -v`
- `node --test "C:\Users\HP\.gemini\config\plugins\chikkom-mission-control\tests\server.test.mjs"`
- `python d:\chikkom\docs\discovery\scripts\discovery_store.py stats`
- Run `safelatch_audit` on plugins/skills/MCP config.
Expected: All tests exit `0`, zero security failures, `TREE.md` and `tree.json` complete and verified.

---

## Self-Review Checklist
1. **Spec coverage:** Every spec section (3.1 data files, 3.2 judge/grafter/rollback/mcp-profile, 3.3 `router.py` Ollama backend, 3.4 `E:\OllamaModels`, 3.5 Mission Control + Skill/Automation, 4 full capability map, 5 verification) maps cleanly to Tasks 1–6.
2. **Step clarity:** All function names, paths, schemas, and commands are concrete (`no TBD`).
3. **Consistency:** `CapabilityEnv`, `judge_candidate`, `evaluate_catalogue`, `validate_skill_tree`, `grow_tree`, `rollback_receipt`, `apply_mcp_profile`, `collectChikkomStatus` match across Tasks 1–6.
4. **Review Focus:** All 5 failure modes have named pinning tests in Tasks 1–5.
