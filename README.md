# Sprout-OS

**Sprout-OS is a local-first, hardware-aware AI capability lifecycle manager for constrained Windows and hybrid agent environments.**

Discover, evaluate, quarantine, and manage MCP servers, agent skills, CLI wrappers, and multi-model failover routes under explicit hardware budgets, digest-bound human approval, and SHA-256-verified rollback receipts.

## What Sprout-OS Is Not

- Not an enterprise Kubernetes/cloud MCP federation cluster (see Archestra, IBM ContextForge, or MCP Gateway & Registry).
- Not a guaranteed-safe automatic installer—static scanning cannot prove runtime safety, and untrusted repositories are never executed during intake.
- Not a replacement for full OS/container virtualization when running high-risk untrusted binaries.

## Feature Status

| Capability | Status | Key Files |
|---|---|---|
| Mission Control web dashboard & unified runtime gateway | **Experimental (Tested)** | `server.ts`, `src/` |
| Capability tree evaluator & hardware verdicts (`ALREADY_LIVE` / `AUTO_GRAFT` / `STAGE_ON_DEMAND` / `SKIP_OVERLAP` / `REJECT_HW_OR_RISK`) | **Experimental (Tested)** | `docs/discovery/scripts/capability_tree.py`, `src/lib/` |
| Multi-model failover router & canonical ranking (`gemini` / `kilo` / `fcc` / `ollama`) | **Experimental (Tested)** | `gateway/failover_policy.py`, `gateway/router.py`, `gateway/health.py`, `src/lib/routerEngine.ts` |
| Unified execution-path gate (revocation, secret-leak block, default-deny tiering, rate limits, expiring persistent HITL approvals, output firewall) | **Experimental (Tested)** | `server.ts`, `src/lib/runtimePolicyEngine.ts`, `src/lib/securityOpsEngine.ts`, `plugins/chikkom-mission-control/runtime/server.mjs` |
| Safe Intake Quarantine & upstream commit + local SHA-256 lockfile | **Experimental (Tested)** | `docs/discovery/intake_lockfile.json`, `src/lib/safeIntake.ts` |
| Process RAM telemetry & heuristic token accounting | **POSIX Verified / Windows CIM Implemented (Pending Real Windows Run)** | `src/lib/efficiencyEngine.ts`, `src/lib/resourceAndMcpInfra.ts` |
| PR-safe Evolution Engine (Observe -> Learn -> Staged A/B -> Isolated PR Proposal) | **Experimental (Tested)** | `src/lib/evolutionEngine.ts` |
| Windows Host Sync, Secret Scopes & Doctor Preflight | **Alpha (Requires Real Windows 11 Verification)** | `scripts/sync-host.ps1`, `scripts/doctor-host.ps1`, `docs/discovery/SECRET_SCOPES.md` |
| Hardened 6-hour Autopilot PR sync & PR Verification CI | **Experimental** | `.github/workflows/sprout-autopilot.yml`, `.github/workflows/ci.yml` |

## Security Model & Guardrails

- **Unavoidable Runtime Gate:** `POST /api/mcp-rpc`, stateless `POST /mcp`, `POST /api/code-mode/run`, and the standalone stdio sidecar (`plugins/chikkom-mission-control/runtime/server.mjs`) enforce revocations, secret-leak blocking, default-deny tool tiering, and output injection screening.
- **Persistent Expiring Approvals:** Exact tool name + canonical JSON arguments are bound to a SHA-256 digest in `docs/discovery/hitl_approvals.json` with a 15-minute expiry TTL.
- **Quarantine & Integrity Receipts:** Grafting requires `human_approved_diff`, static validation, symlink/path-containment checks, and SHA-256 checksums on backups and receipts before rollback.
- **Secret Hygiene:** Keep secrets behind `vault://` placeholders and minimal per-server token scopes documented in `docs/discovery/SECRET_SCOPES.md`.
- **Constrained-Hardware Budget:** Enforces a 5-active-stdio MCP server cap, gates local Ollama models below 2.0 GB free RAM, separates measured vs. heuristic-estimated token counts, and reports unavailable telemetry as `incomplete` rather than `0`.

## Quick Start

```bash
# Install dependencies
bun install --frozen-lockfile

# Run Mission Control locally on http://localhost:3000
npm run dev
```

### Windows Host Preflight & Sync (Run in PowerShell on Windows 11)

```powershell
# Preflight hardware, RAM, tool versions, and srt alpha prerequisite check
pwsh scripts/doctor-host.ps1

# Sync backed-up IDE configs with minimal-scope token guidance
pwsh scripts/sync-host.ps1 -Doctor
```

> **Windows Sandbox Prerequisite:** `@anthropic-ai/sandbox-runtime@0.0.83` Windows support is alpha and requires a one-time elevated Administrator PowerShell command: `npx --yes @anthropic-ai/sandbox-runtime@0.0.83 windows-install`.

## Running Tests & Verification

```bash
# TypeScript typecheck
npm run lint

# Complete test suite (TypeScript + Sidecar + Python unittest)
npm test

# Production build
npm run build
```

## Key Architecture Paths

- `server.ts` — Express control plane, unified execution gate, MCP 2026-07-28 endpoints, quarantine, and SecOps APIs.
- `docs/discovery/scripts/capability_tree.py` — Hardware-aware capability evaluator, skill validator, and SHA-256-verified rollback manager.
- `gateway/failover_policy.py` — Canonical multi-model failover ranking policy invoked by both Python and TypeScript.
- `gateway/router.py` & `gateway/health.py` — OpenAI/Anthropic loopback failover proxy and circuit breaker.
- `plugins/chikkom-mission-control/runtime/server.mjs` — MCP 2026-07-28 stdio & stateless sidecar with revocation, secret-leak, and injection checks.
- `skills/ai-agent-discovery-engine/SKILL.md` — Discovery skill definition.
- `docs/discovery/TREE.md`, `docs/discovery/catalogue.json`, `docs/discovery/intake_lockfile.json`, `docs/discovery/SECRET_SCOPES.md`, `docs/discovery/Capability_Tree_Architecture_Guide.pdf` — Discovery artifacts, lockfile, and architecture documentation.
