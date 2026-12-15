---
name: sprout/toolprint-drift-lock
description: "Deterministic MCP tool schema and skill bundle SHA-256 fingerprinting via pinned toolprint@0.4.1."
source: https://github.com/jestatsio/toolprint
pinned_package: "toolprint@0.4.1"
---

# Sprout-OS Toolprint Drift Lock

Use the pinned local `toolprint@0.4.1` package inside a sandboxed trial to hash MCP tool descriptions and skill manifests into `docs/discovery/intake_lockfile.json`.

## Safe Usage Rules
1. Never invoke `toolprint` against an unsandboxed third-party stdio server.
2. Re-verify SHA-256 digests on every sync and halt activation if any tool description drifts.
3. Require explicit human diff review before updating any lockfile pin.