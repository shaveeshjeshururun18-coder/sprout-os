# Sprout-OS — Full Technical Audit, Competitor Research, Threat Model & Architecture Report

> **Research Date:** 2026-12-09
> **Repository Reference:** `https://github.com/shaveeshjeshururun18-coder/sprout-os`
> **Audit Standard:** Evidence-driven; facts, interpretations, and recommendations separated; zero fabricated benchmarks or unverified claims.

---

## 1. Executive Summary

Sprout-OS is a **self-growing, hardware-aware AI capability operating system for local and hybrid agent environments**. Rather than acting only as an MCP gateway or tool list, it unifies multi-source discovery, hardware-guarded capability evaluation (tuned for modest ~8 GB RAM / 2 GB VRAM hosts), static security scanning, digest-bound human approvals, atomic backup/rollback integration, canonical multi-model failover, and live security operations.

**Key Audit Findings (Facts):**
- **Test baseline:** All **86/86** automated tests pass locally (`65` TypeScript `node:test` specs + `7` MCP sidecar specs + `14` Python `unittest` specs), with clean `tsc --noEmit` and Vite production build (`npm run build`).
- **Supply-chain hygiene:** All **21/21** packages in `package.json` are exact-pinned (zero floating `^`/`~` ranges); GitHub Actions workflows use read-only default permissions, commit-SHA pinned actions, and PR-only autopilot updates.
- **Unavoidable runtime enforcement:** Default-deny tool tier authorization, trust revocations, secret-leak blocking, and prompt-injection output scrubbing are wired directly into both the Express `/api/mcp-rpc` proxy (`server.ts`) and the MCP sidecar (`plugins/chikkom-mission-control/server.mjs`).
- **Honest gaps remaining:** Real Windows 11 execution (`sync-host.ps1`, Windows CIM per-process RAM sampling, `sandbox-runtime` Windows setup) and remote GitHub Actions CI workflow execution on a pushed PR remain **NOT VERIFIED** inside this Linux workspace container and require verification on a Windows 11 host and GitHub repository.

---

## 2. Exact Repository Snapshot and Method

- **Inspection Date:** `2026-12-09`
- **Workspace Snapshot:** Audited directly against the live workspace filesystem (`/app/applet`). Note: `.git` metadata is not present in this sandbox container, so the live local branch/commit SHA could not be read via `git rev-parse`; prior external inspection referenced commit `2832d02a3b44555250dd01554b0476535218f103`.
- **Verification Method:**
  1. Static inspection of `server.ts`, `src/lib/*`, `src/components/*`, `gateway/*`, `plugins/chikkom-mission-control/*`, `scripts/*`, `.github/workflows/*`, `package.json`, and `README.md`.
  2. Live execution of `npm test`, `npm run lint` (`tsc --noEmit`), and `npm run build` (`vite build`).
  3. Live HTTP verification of local endpoints (`http://localhost:3000/api/*`) and zero-API-key external public APIs (`registry.modelcontextprotocol.io/v0.1/servers` and `api.deps.dev/v3`).
  4. Headless Chromium (`playwright-cli` at `1440×900`) end-to-end UI verification with console error inspection.
  5. Live web search verification (2026-12-09) of the 7 closest open-source competitor repositories.

---

## 3. Implemented Feature Inventory

| Feature | Status | Exact File / Function | Test Evidence | Runtime Evidence | Limitation | Confidence |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| Multi-source discovery (GitHub, YouTube, Web, Official MCP Registry v0.1) | **IMPLEMENTED** | `src/lib/githubDiscovery.ts`, `youtubeChannels.ts`, `webDiscovery.ts`, `openEcosystemApis.ts` (`fetchOfficialMcpRegistry`) | `sprout.test.ts`, `openEcosystemApis.test.ts` (pass) | Live HTTP 200 from `registry.modelcontextprotocol.io/v0.1/servers` | GitHub unauthenticated rate limits apply when no PAT is set | High |
| Hardware-aware capability evaluation & 5-stdio cap | **IMPLEMENTED** | `src/lib/capabilityTree.ts`, `src/lib/resourceAndMcpInfra.ts`, `server.ts` | `sprout.test.ts`, `test_capability_tree.py` (pass) | Verified in Mission Control & Security Ops (`3/5 max`) | Unspawned MCP RAM budgets remain labeled `estimated` | High |
| Guarded auto-grafter with backup, receipts & rollback | **IMPLEMENTED** | `server.ts` (`/api/receipts/:id/rollback`), Python grafter (`test_capability_tree.py`) | `test_capability_tree.py` tests backup, rollback & tampered-receipt rejection | Receipt inspection & rollback endpoints live | Host-side Windows file grafting needs Windows host test | High |
| Real BPE tokenizer (`o200k_base`) & measured/estimated separation | **IMPLEMENTED** | `src/lib/efficiencyEngine.ts` (`countTokensWithMethod`, `AdaptiveResponseCache`) | `efficiencyAndPolicy.test.ts`, `openEcosystemApis.test.ts` (pass) | `/api/efficiency/report` returns `bpe_o200k_base` & `measured` | Local models with non-OpenAI tokenizers are approximated by `o200k_base` | High |
| Spec-native MCP `ttlMs` caching & deterministic ordering | **IMPLEMENTED** | `src/lib/efficiencyEngine.ts` (`extractSpecListTtlMs`, `normalizeDeterministicListOrder`, `AdaptiveResponseCache`) | Concurrent stress + TTL + invalidation tests in `openEcosystemApis.test.ts` (pass) | Wired on `/api/mcp-rpc` in `server.ts` | In-memory LRU resets on server restart | High |
| Default-deny tool tiers & digest-bound HITL approval | **IMPLEMENTED** | `src/lib/runtimePolicyEngine.ts` (`evaluateToolCallPolicy`, `PendingApprovalStore`), `plugins/chikkom-mission-control/server.mjs` | `efficiencyAndPolicy.test.ts`, `server.test.mjs` (pass) | Enforced on live `/api/mcp-rpc` & MCP sidecar | Requires operator discipline not to bypass Sprout-OS gateway | High |
| Canonical multi-model failover policy (Python + TS) | **IMPLEMENTED** | `gateway/failover_policy.py`, `gateway/router.py`, `gateway/health.py`, `src/lib/routerEngine.ts` | `test_gateway_router.py`, `efficiencyAndPolicy.test.ts` (pass) | TS invokes canonical Python policy | Live Ollama/cloud latency depends on user local runtime | High |
| Supply Chain Guardian (`deps.dev` v3 Scorecard/SPDX/SLSA + OSV.dev + typosquat guard) | **IMPLEMENTED** | `src/lib/securityOpsEngine.ts`, `src/lib/openEcosystemApis.ts` | `secopsAndResourceInfra.test.ts`, `openEcosystemApis.test.ts` (pass) | Live HTTP 200 from `api.deps.dev/v3` (`expressjs/express` 8.5/10, SLSA counts) | Some newer MCP repos lack published OpenSSF Scorecards (honestly shown `n/a`) | High |
| Self-Healing monitor, diagnostic routines & auto-repair proposals | **IMPLEMENTED** | `src/lib/selfHealingEngine.ts`, `src/components/SelfHealingTab.tsx`, `server.ts` (`/api/secops/self-healing/*`) | `selfHealingEngine.test.ts` (pass) | Verified in headless Chromium (0 console errors) | Complex code patches stage for PR/human review rather than auto-editing source | High |
| Exportable secret-scrubbed Audit Bundle | **IMPLEMENTED** | `server.ts` (`GET /api/secops/audit-bundle`), `SecurityOpsView.tsx` | Verified HTTP 200 & zero secret leaks | Download button verified in Security Ops | Single-node JSON snapshot (not streamed SIEM) | High |
| Windows host sync, CIM RAM sampler & Doctor preflight | **PARTIAL / NOT VERIFIED ON WINDOWS** | `src/lib/hostSync.ts`, `src/lib/resourceAndMcpInfra.ts` (`parseWindowsLiveProcessTelemetry`), `scripts/sync-host.ps1` | Parser unit-tested on mock CIM JSON (`secopsAndResourceInfra.test.ts`) | Linux `ps` verified live; Windows CIM path **NOT VERIFIED** on real Windows 11 | Must be tested on an actual Windows 11 host | Medium |
| GitHub Actions CI & PR-only autopilot workflows | **IMPLEMENTED (LOCAL) / NOT VERIFIED REMOTE** | `.github/workflows/ci.yml`, `.github/workflows/sprout-autopilot.yml` | Static inspection confirms SHA pins, `contents: read`, PR-only autopilot | Remote GitHub Actions runner **NOT VERIFIED** | Requires push to GitHub to observe green PR run | Medium |

---

## 4. Architecture and Execution-Path Map

Sprout-OS operates as a **modular local monolith** (Express + TypeScript engine + React Mission Control UI + canonical Python failover module + local MCP sidecar):

```
Discovery Adapters (GitHub / YouTube / Official MCP Registry v0.1 / Web)
   │  [Untrusted Data Boundary: SSRF/DNS guard, HTTPS host allowlist, safe JSON/YAML parser]
   ▼
Normalisation & Capability Tree Evaluator (src/lib/capabilityTree.ts, knowledgeGraph.ts)
   │  [Hardware budget: RAM/VRAM/disk, 5-stdio cap, license & overlap checks]
   ▼
Offline Never-Execute Quarantine & Supply Chain Guardian (safeIntake.ts, securityOpsEngine.ts, openEcosystemApis.ts)
   │  [Obfuscated shell, Unicode invisibles, prompt injection, typosquatting, OSV.dev, deps.dev v3 Scorecard/SPDX/SLSA]
   ▼
Lockfile Pinning & Approval Gate (runtimePolicyEngine.ts, docs/discovery/intake_lockfile.json)
   │  [Local SKILL.md SHA-256 + upstream repo & commit SHA; digest-bound exact-action human approval]
   ▼
Guarded Integrator & Rollback Manager (server.ts, backup snapshots, tamper-checked receipts)
   │  [Atomic writes, vault:// secret enforcement, reversible receipts]
   ▼
Runtime Gateway & Canonical Failover Router (server.ts /api/mcp-rpc, plugins/chikkom-mission-control/server.mjs, gateway/failover_policy.py)
   │  [Default-deny tiers, Trust Revocation Engine, Secret Leak Prevention, spec-native ttlMs deterministic cache]
   ▼
Observability, Self-Healing & PR-Safe Evolution (SecurityOpsView.tsx, SelfHealingTab.tsx, EcosystemAndEvolutionTab.tsx)
   └─► Exportable secret-scrubbed Audit Bundle + Staged A/B plans + branch-isolated PR proposals (never auto-deletes)
```

---

## 5. Competitor Profiles (Verified 2026-12-09)

1. **Archestra** (`https://github.com/archestra-ai/archestra`)
   - *Target & Purpose:* Enterprise self-hosted AI/MCP platform and Kubernetes runtime for controlling and scaling MCP agents and LLM routing.
   - *License:* Dual-licensed (**AGPL-3.0-only** core + proprietary commercial `LicenseRef-Archestra-Enterprise` for `ee/`).
   - *Verified Strengths:* Unified MCP + LLM gateway, policy guardrails (`block_always`, `require_approval`), OIDC/workload identity, Terraform provider, audit logging.
   - *Overlap & Gap vs Sprout-OS:* High conceptual overlap in gateway/approvals/routing, but Archestra targets Kubernetes enterprise fleets rather than 8 GB Windows consumer hosts with hardware-gated local capability lifecycle & zero-infrastructure setup.

2. **IBM ContextForge** (`https://github.com/IBM/mcp-context-forge`)
   - *Target & Purpose:* Open-source MCP/A2A/REST/gRPC federation gateway and registry backed by Redis clusters.
   - *License:* Permissive open-source (strict non-copyleft compliance filters).
   - *Verified Strengths:* 40+ plugin architecture, REST/gRPC-to-MCP translation, fail-closed allowlists, SBOM generation, Snyk secret rules, granular `PermissionAuditLog`.
   - *Overlap & Gap:* Strong federation/protocol gateway, but not a local-first personal capability OS with hardware-budgeted auto-grafting, `SKILL.md` lockfile scanning, or 8 GB RAM staging.

3. **MCP Gateway & Registry** (`https://github.com/agentic-community/mcp-gateway-registry`)
   - *Target & Purpose:* Enterprise-governed server catalog and secure SSE proxy integrating OAuth/OIDC SSO (Keycloak, Microsoft Entra ID).
   - *License:* Open-source community project.
   - *Verified Strengths:* Clean separation between Registry control plane and Gateway data plane; eliminates unauthenticated shadow MCP endpoints via enterprise SSO.
   - *Overlap & Gap:* Enterprise auth/catalog focus; lacks local hardware evaluation, skill quarantine scanning, rollback receipts, and model failover.

4. **Docker MCP Gateway** (`https://github.com/docker/mcp-gateway`)
   - *Target & Purpose:* Official Docker CLI plugin (`docker mcp`) orchestrating containerized MCP servers for local AI clients.
   - *License:* **MIT License**.
   - *Verified Strengths:* Strong container isolation per MCP server, Docker Desktop secret management, OAuth flows, active GHSA security response.
   - *Overlap & Gap:* Superior container-level isolation when Docker is installed, but requires Docker Desktop overhead (heavy on 8 GB Windows machines) and does not manage non-MCP skills, local Ollama RAM gates, or autonomous discovery/A/B lifecycle.

5. **ToolHive** (`https://github.com/stacklok/toolhive`)
   - *Target & Purpose:* Stacklok's open-source platform for running, isolating, and scaling MCP servers locally (Docker/Podman) or on Kubernetes.
   - *License:* **Apache License 2.0**.
   - *Verified Strengths:* Virtual MCP (vMCP) aggregation, semantic tool search for token savings, Sigstore/SLSA provenance, SBOMs, OpenTelemetry tracing.
   - *Overlap & Gap:* Very strong supply-chain provenance and container isolation; targets DevOps/platform teams with container runtimes rather than lightweight Windows-first multi-asset (MCP + Skill + Model) hardware-aware lifecycle orchestration.

6. **MCPM** (`https://github.com/pathintegral-institute/mcpm.sh`)
   - *Target & Purpose:* Lightweight CLI package manager & FastMCP router syncing MCP profiles across Claude Desktop, Cursor, Windsurf, Cline, and Zed.
   - *License:* **MIT License**.
   - *Verified Strengths:* Fast local developer ergonomics, virtual profiles, multi-IDE config sync, optional authenticated tunneling.
   - *Overlap & Gap:* Closest local developer UX, but lacks built-in adversarial skill/tool firewalls, digest-bound HITL approvals, OpenSSF/OSV supply-chain scoring, and hardware-guarded auto-grafting/rollback.

7. **SkillHub** (`https://github.com/iflytek/skillhub`)
   - *Target & Purpose:* Self-hosted enterprise registry for versioning and distributing agent skills and MCP packages across teams.
   - *License:* **Apache License 2.0**.
   - *Verified Strengths:* Team RBAC namespaces, semantic versioning, S3/MinIO storage, audit logs, scoped API tokens.
   - *Overlap & Gap:* Team distribution registry; does not include local runtime gateway, hardware budgeting, or multi-model failover.

---

## 6. Evidence-Based Feature Comparison

Labels: `VERIFIED YES`, `PARTIAL`, `NO EVIDENCE`, `NOT APPLICABLE`, `NOT CHECKED`.

| Capability | Sprout-OS (Current) | Archestra | IBM ContextForge | MCP Gateway & Registry | Docker MCP Gateway | ToolHive | MCPM | SkillHub |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| External discovery / registry intake | VERIFIED YES | PARTIAL | VERIFIED YES | PARTIAL | PARTIAL | VERIFIED YES | VERIFIED YES | VERIFIED YES |
| License & provenance verification | VERIFIED YES (`deps.dev` v3 + lockfile) | NOT CHECKED | VERIFIED YES (SBOM/filters) | NOT CHECKED | PARTIAL | VERIFIED YES (Sigstore/SLSA) | NO EVIDENCE | PARTIAL |
| Hardware-aware RAM/VRAM/stdio budgeting (8 GB focus) | VERIFIED YES | NO EVIDENCE | NO EVIDENCE | NO EVIDENCE | NO EVIDENCE | NO EVIDENCE | NO EVIDENCE | NOT APPLICABLE |
| Guarded staging, backup, receipt & rollback | VERIFIED YES | NO EVIDENCE | NO EVIDENCE | NO EVIDENCE | PARTIAL | PARTIAL | NO EVIDENCE | PARTIAL |
| Adversarial static & runtime security scanning | VERIFIED YES (10 attack classes) | PARTIAL (policy rules) | PARTIAL (Snyk/audit) | PARTIAL (OAuth/SSO) | PARTIAL (container + GHSA) | VERIFIED YES | NO EVIDENCE | PARTIAL (SAST planned) |
| Exact-action human approval gate | VERIFIED YES (digest-bound) | VERIFIED YES (`require_approval`) | NO EVIDENCE | NO EVIDENCE | NO EVIDENCE | NOT CHECKED | NO EVIDENCE | NO EVIDENCE |
| Container / OS sandboxing | PARTIAL (`srt` profile; Win unverified) | VERIFIED YES (K8s) | PARTIAL | PARTIAL | VERIFIED YES (Docker) | VERIFIED YES (Docker/K8s) | NO EVIDENCE | NOT APPLICABLE |
| Unified MCP + Skill + Local Model management | VERIFIED YES | PARTIAL | PARTIAL (MCP/A2A/REST) | PARTIAL | NO EVIDENCE (MCP only) | PARTIAL | NO EVIDENCE (MCP only) | PARTIAL (Skills/MCP) |
| Multi-model failover router | VERIFIED YES (Python canonical) | VERIFIED YES | NO EVIDENCE | NO EVIDENCE | NO EVIDENCE | NO EVIDENCE | NO EVIDENCE | NOT APPLICABLE |
| Self-healing diagnostics & auto-repair proposals | VERIFIED YES | NO EVIDENCE | NO EVIDENCE | NO EVIDENCE | NO EVIDENCE | NO EVIDENCE | NO EVIDENCE | NO EVIDENCE |

---

## 7. Novelty & Differentiation Assessment

- **Common (non-unique) building blocks:** MCP proxying, skill registries, OSV/Scorecard lookups, and LLM failover routing already exist in mature projects.
- **Distinctive combination in Sprout-OS:**
  1. **Hardware-aware capability lifecycle for constrained local hosts (~8 GB RAM / 2 GB VRAM):** Automatically distinguishes zero-RAM remote MCPs from heavy local stdio processes, enforces a hard 5-server stdio cap, gates local Ollama inference at a 2.0 GB free-RAM floor, and separates `measured` vs `estimated` resource metrics.
  2. **Unified capability graph + guarded auto-grafting:** Evaluates MCP servers, `SKILL.md` files, local models, and dependencies through one policy engine with immutable upstream commit pinning, tamper-checked receipts, and rollback.
  3. **Zero-API-key, local-first SecOps & Self-Healing console:** Combines offline adversarial scanning, live zero-key OSV/`deps.dev`/MCP Registry intelligence, digest-bound HITL approvals, and approval-gated auto-repair configuration diffs without requiring Kubernetes, Docker Desktop, or paid SaaS subscriptions.
- *Disclaimer:* Public open-source comparison cannot prove that no private or internal equivalent exists, and makes no legal/patent claim.

---

## 8. Security Threat Model (21 Attack Surfaces)

| # | Threat Vector | Attack Surface | Impact | Prevention / Mitigation in Sprout-OS | Detection & Verification Test |
| :- | :--- | :--- | :--- | :--- | :--- |
| 1 | Prompt injection | README, SKILL.md, tool outputs, YouTube transcripts | Policy override, unauthorized tool execution | Treat external text strictly as data; `scanRuntimeToolOutput` + `evaluateToolOutputPolicy` scrub/block on live path | `efficiencyAndPolicy.test.ts`, `server.test.mjs` |
| 2 | Malicious MCP server / skill | Discovered npm/PyPI/GitHub packages | RCE, data exfiltration | Offline never-execute quarantine scanner + default-deny tool tiers + per-server sandbox profiles | `sprout.test.ts`, `test_capability_tree.py` |
| 3 | Dependency confusion | Unscoped/internal-prefix packages | Arbitrary package substitution | `detectDependencyConfusionAndTyposquatting` flags internal prefixes & scoped impersonation | `openEcosystemApis.test.ts` |
| 4 | Typosquatting & homoglyphs | Package names & MCP registry identifiers | Install of lookalike malware | Levenshtein edit-distance matching + non-ASCII/Punycode check | `openEcosystemApis.test.ts` |
| 5 | Obfuscated shell commands | `curl\|bash`, alternate encodings | Remote payload execution | Static firewall & quarantine regex + normalized de-obfuscation | `efficiencyAndPolicy.test.ts`, `test_capability_tree.py` |
| 6 | Base64 / split-string / env assembly | Skill bodies & scripts | Signature evasion | Explicit base64-decode pipe & split-variable reconstruction detectors | `efficiencyAndPolicy.test.ts` |
| 7 | Zero-width & invisible Unicode | `SKILL.md`, tool descriptions | Hidden prompt injection / Trojan Source | Zero-width/BiDi Unicode detector blocks stealth characters | `efficiencyAndPolicy.test.ts`, `server.test.mjs` |
| 8 | Path traversal | Skill slugs, receipt paths, config writes | Arbitrary file overwrite | Strict slug sanitization + resolved root containment checks | `test_capability_tree.py` |
| 9 | Symlink escape | Staged skill directories | Escape outside workspace root | Symlink & binary file rejection during skill tree validation | `test_capability_tree.py` |
| 10 | Unsafe archive extraction / oversized payloads | Untrusted JSON/YAML manifests | Zip-slip / DoS / YAML alias bomb / prototype pollution | `safeParseStructuredPayload` enforces byte cap, max depth, key cap, rejects `__proto__`/`constructor` and YAML anchors | `openEcosystemApis.test.ts` |
| 11 | Credential theft | `mcp_config.json`, receipts, logs, audit export | Leaked GitHub/cloud tokens | `vault://` placeholders enforced; `scanPayloadForSecretLeaks` blocks leaks; audit bundle scrubbed | `secopsAndResourceInfra.test.ts`, `server.test.mjs` |
| 12 | Overbroad tokens | Host MCP env configuration | Excess blast radius if compromised | Minimum token scopes documented and printed in `sync-host.ps1` | `efficiencyAndPolicy.test.ts` |
| 13 | Approval bypass | Alternate RPC or sidecar execution paths | Unapproved write/exec tool invocation | Shared default-deny policy enforced on both Express `/api/mcp-rpc` and MCP sidecar | `efficiencyAndPolicy.test.ts`, `server.test.mjs` |
| 14 | Confused deputy | LLM tricked into invoking high-tier tool | Destructive action under user's privileges | Tiered permissions + exact call/argument/digest human approval screen | `efficiencyAndPolicy.test.ts` |
| 15 | Resource exhaustion | Spawning too many stdio MCPs / heavy local models | System OOM / freeze on 8 GB PC | Hard 5-stdio server cap, 2.0 GB free-RAM Ollama gate, rate limiter & concurrency cap | `secopsAndResourceInfra.test.ts`, `selfHealingEngine.test.ts` |
| 16 | Cache poisoning | Tampered/untrusted `tools/list` responses | Persistent malicious tool schema | Tool SHA-256 hash pinning + drift lock + instant revocation cache invalidation | `sprout.test.ts`, `openEcosystemApis.test.ts` |
| 17 | Stale metadata | Cached tool lists outliving server TTL | Broken or revoked tools called | Spec-native `ttlMs` honored (`ttlMs: 0` disables caching) + lazy expiry | `openEcosystemApis.test.ts` |
| 18 | Source / upstream drift | Upstream repo changes after initial scan | Silent supply-chain compromise | Lockfile pins local SHA-256 + upstream repo & commit SHA; drift forces re-scan & re-approval | `efficiencyAndPolicy.test.ts` |
| 19 | Partial installation | Interrupted graft or malformed write | Corrupted config/skills | Atomic writes (`atomicWriteJson`) + pre-change backups | `test_capability_tree.py` |
| 20 | Rollback failure | Tampered receipt or corrupted backup archive | Inability to recover prior state | Checksum verification rejects tampered receipts/corrupted backups cleanly | `test_capability_tree.py` |
| 21 | CI / autopilot supply-chain abuse | Untrusted web intake committing to `main` | Repo compromise via scheduled job | Read-only default workflow permissions, SHA-pinned Actions, PR-only autopilot | Static audit of `.github/workflows/*.yml` |

*Engineering caution:* Static scanning never proves runtime safety. Runtime isolation, least-privilege tokens, default-deny approvals, and revocations remain mandatory.

---

## 9. Remaining Bugs, Inconsistencies & Technical Debt

1. **`server.ts` size (~9,300 lines):** Route handlers remain concentrated in a single Express entry file. Future refactoring should split routes into `src/routes/*.ts` modules without changing API contracts.
2. **Windows 11 host verification gap:** Windows CIM process telemetry (`Get-CimInstance Win32_Process`), `sync-host.ps1`, and `@anthropic-ai/sandbox-runtime` Windows elevation prerequisites are implemented and parser-tested, but have not yet executed on a live Windows 11 machine.
3. **Remote CI status:** Hardened GitHub Actions workflows have not yet been observed running on GitHub's hosted runner after pushing the latest commits.
4. **In-memory cache & approval queue:** `AdaptiveResponseCache` and `PendingApprovalStore` are fast in-memory structures; restarting the Node process clears pending approval prompts and cached tool schemas (safe fail-closed behavior, though persisting pending approvals could improve UX).

---

## 10. Recommended Target Architecture

Keep Sprout-OS as a **modular local monolith** (single Node/Express process + canonical Python failover module + local MCP sidecar) to stay lightweight on 8 GB Windows machines. Recommended next structural cleanup:
- Split `server.ts` route groups into focused routers (`discoveryRoutes.ts`, `secopsRoutes.ts`, `selfHealingRoutes.ts`, `mcpGatewayRoutes.ts`).
- Keep `docs/discovery/*.json` as clean versioned JSON stores with atomic writes and bounded retention.
- Maintain strict separation between `measured` telemetry (`bpe_o200k_base`, live OS RSS, live free RAM) and `estimated` budgets (unspawned MCP RAM estimates), reporting unavailable Windows counters honestly as `incomplete` rather than `0`.

---

## 11. Prioritized Roadmap (Remaining Next Actions)

| Priority | Task | Effort | User Approval Needed | Acceptance Criterion |
| :--- | :--- | :--- | :--- | :--- |
| **P0** | Run `scripts/sync-host.ps1 -Doctor` and Mission Control on a real 8 GB Windows 11 PC | S | Yes (on user's Windows host) | Non-empty Windows CIM process RAM list, verified `vault://` resolution, 5-stdio cap held |
| **P0** | Push latest branch to GitHub & verify `.github/workflows/ci.yml` + `sprout-autopilot.yml` pass | S | Yes (git push / PR) | Green CI workflow run log on PR; autopilot opens PR instead of pushing to `main` |
| **P1** | Modularize `server.ts` route handlers into `src/routes/*.ts` | M | Optional | Zero API regressions; 86/86+ tests pass |
| **P2** | Add automated Windows CI matrix job (`windows-latest`) to `ci.yml` | S | Yes (workflow change) | Windows PowerShell syntax & CIM parser verified on every PR |
| **P2** | Persist `PendingApprovalStore` with expiry TTL across server restarts | S | Optional | Pending approvals survive restart while still expiring fail-closed |

---

## 12. Acceptance Tests and Metrics

- **Automated Verification Commands (Verified 2026-12-09):**
  - `npm test` → **86/86 passing** (`65` TS + `7` MCP sidecar + `14` Python)
  - `npm run lint` (`tsc --noEmit`) → **0 errors**
  - `npm run build` (`vite build`) → **clean production bundle**
- **Acceptance Gate Status:**
  - Provenance & exact pinning: **PASS** (`21/21` exact-pinned packages in `package.json`, SHA-256 + upstream commit lockfile)
  - Adversarial security suite (10 attack classes): **PASS**
  - Live execution-path approval & revocation enforcement: **PASS**
  - Rollback & tamper-detection drill: **PASS**
  - Canonical TS/Python failover conformance: **PASS**
  - Concurrent cache TTL & invalidation stress test: **PASS**
  - Real Windows 11 host telemetry & remote GitHub Actions run: **PENDING USER HOST / GITHUB PUSH**

---

## 13. Truthful Product Positioning & README Guidance

- **Recommended Positioning:** *"Sprout-OS is a self-growing, hardware-aware AI capability operating system for local and hybrid agent environments."*
- **Short Description:** *"Discover, evaluate, stage, and safely manage AI capabilities across MCP servers, agent skills, local models, and tools—with hardware-aware decisions, explicit approval, self-healing diagnostics, and rollback."*
- **Claims Explicitly Avoided:** Never claim *"world's first"*, *"fully secure / unhackable"*, *"zero-risk auto-installation"*, or *"measured"* where a value is estimated.

---

## 14. Direct Source Links

- Sprout-OS: `https://github.com/shaveeshjeshururun18-coder/sprout-os`
- Archestra: `https://github.com/archestra-ai/archestra`
- IBM ContextForge: `https://github.com/IBM/mcp-context-forge`
- MCP Gateway & Registry: `https://github.com/agentic-community/mcp-gateway-registry`
- Docker MCP Gateway: `https://github.com/docker/mcp-gateway`
- ToolHive: `https://github.com/stacklok/toolhive`
- MCPM: `https://github.com/pathintegral-institute/mcpm.sh`
- SkillHub: `https://github.com/iflytek/skillhub`
- Official MCP Specification: `https://modelcontextprotocol.io/specification/latest`
- Official MCP Registry API v0.1: `https://registry.modelcontextprotocol.io/v0.1/servers`
- Google Open Source Insights (`deps.dev` v3): `https://api.deps.dev/v3`
- OSV.dev Vulnerability API: `https://api.osv.dev/v1/querybatch`
- OpenSSF Scorecard: `https://github.com/ossf/scorecard`
- Anthropic Sandbox Runtime: `https://github.com/anthropic-experimental/sandbox-runtime`

---

## 15. Uncertainties and Unanswered Questions

1. **Real-world 8 GB Windows 11 peak memory overhead:** Measured host RAM and process RSS have been verified on Linux; actual Windows 11 working-set overhead with 5 concurrent stdio MCP servers + browser + IDE remains to be measured on target hardware.
2. **Anthropic `sandbox-runtime` Windows native stability:** Windows sandbox elevation and process-isolation ergonomics require hands-on validation on Windows 11.
3. **Remote GitHub Actions permissions in the user's repository settings:** Confirm repository Settings → Actions → Workflow permissions allow pull request creation for `sprout-autopilot.yml` while keeping default branch protection enabled on `main`.
