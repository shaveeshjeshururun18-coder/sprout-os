# Sprout-OS Master Blueprint & Integration Status

> **Truthfulness Notice**: This document summarizes what is implemented and verified in this workspace versus what remains external or pending physical host execution. It is **not** a claim that all 32 shortlisted external repositories are installed or that a physical Windows 11 workstation has been verified from this Linux environment.

## 1. Architecture Map (Modular Monolith + Isolated Workers)

| Plane | Status | Implementation Anchors |
| --- | --- | --- |
| **1. Self-Inspection** | Implemented & Unit-Tested | `src/lib/selfInspection.ts` (`buildArchitectureManifest`), `src/routes/blueprintRoutes.ts` (`GET /api/blueprint/overview`) |
| **2. Supply-Chain Evidence & License Gate** | Implemented & Unit-Tested | `src/lib/supplyChainGate.ts` (`generateCycloneDxSbom`, `evaluateLicenseGate`, `scoreCandidateAdmission`, `appendCandidateObservation`, `scanArtifactsForSecrets`) |
| **3. Verification Lab (Evals, OTel, MCP)** | Implemented & Unit-Tested | `src/lib/verificationLab.ts` (`runVerificationEvalSuite`, `SproutOtelTracer`, `runMcpConformanceSuite`) |
| **4. 32-Repo Integration Register & Factory** | Implemented & Unit-Tested | `src/lib/integrationFactory.ts` (`INTEGRATION_BLUEPRINT_REGISTRY`, `buildIntegrationFactoryBundle`, `buildMarkItDownCliPlan`) |
| **5. Bounded 7-Role Specialist Workflow** | Implemented & Unit-Tested | `src/lib/integrationFactory.ts` (`runBoundedSpecialistReview` enforcing AT-26 no-op discipline) |
| **6. Durable Experiment & Failure Memory** | Implemented & Unit-Tested | `src/lib/integrationFactory.ts` + `docs/discovery/experiment_memory.json` (atomic temp-file persistence) |
| **7. Modular Domain Router Extraction** | Started (Phase 1) | `src/routes/blueprintRoutes.ts` extracted from `server.ts` under global control-plane auth guard |
| **8. Mission Control UI** | Implemented & Browser-Verified | `src/components/EvolutionBlueprintTab.tsx` inside `IntelligenceCoreView` -> **Blueprint & Lab** |

## 2. Non-Negotiable Constraints Preserved

- **Local-First & Zero-Idle-RAM Preference**: No Redis, Kubernetes, Qdrant, Temporal, or LangGraph daemons added. On-demand CLI wrapper contracts (`microsoft/markitdown`) enforce strict workspace path containment, extension allowlists, and `0 MB` idle footprint.
- **Default-Deny License & Admission Gates**: Unknown/missing SPDX expressions hard-reject; copyleft/restricted licenses (`AGPL-3.0`, `SSPL-1.0`, `BSL-1.1`) hold for explicit human review.
- **Redacting Telemetry with Off-Switch**: `SproutOtelTracer` defaults to `enabled: false` (zero idle overhead) and scrubs API keys, bearer tokens, prompt payloads, and tool arguments before span retention.
- **AT-26 No-Op Discipline**: The 7-role specialist workflow (`researcher`, `architect`, `implementer`, `security_reviewer`, `test_engineer`, `evaluator`, `supervisor`) rejects integration if measured benchmarks do not beat baseline or if security/license/compatibility gates fail.

## 3. Verification Commands

```bash
npm run lint
npm test
npm run build
```

## 4. Physical Windows 11 Host Verification Checklist (Separate from CI)

CI configuration (`.github/workflows/sprout-verify.yml`) includes `verify-windows`, which is **CI-configured** rather than **real user-host verified**. Complete and record these steps directly on the target Windows 11 workstation before marking host support verified:

1. Run `pwsh -NoProfile -ExecutionPolicy Bypass -File scripts/doctor-host.ps1` and verify prerequisite/sandbox checks.
2. Run `pwsh -NoProfile -ExecutionPolicy Bypass -File scripts/sync-host.ps1 -DryRun` against a path containing spaces and Unicode characters.
3. Verify live Windows CIM per-process memory sampling (`Get-CimInstance Win32_Process`) reports real working-set RSS without silently converting unavailable readings to `0`.
4. Confirm `127.0.0.1` loopback binding default and verify non-loopback startup fails closed without `SPROUT_CONTROL_TOKEN`.
5. Record the host OS build, RAM/VRAM capacity, date, and command output separately from GitHub Actions CI logs.
