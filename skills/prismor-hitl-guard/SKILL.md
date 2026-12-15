---
name: sprout/prismor-hitl-guard
description: Human-in-the-loop (HITL) runtime tool-call policy checklist inspired by prismorsec/prismor (zero idle RAM, no shell-pipe installer).
source: https://github.com/prismorsec/prismor
---

# Sprout-OS Prismor HITL Policy Guard

Applies human-in-the-loop approval policies before high-impact agent tool calls execute.

## Policy Controls
1. Classify tool calls into read-only, workspace-write, external-network, and destructive tiers.
2. Require explicit Plan Gate approval before destructive writes, config edits, or external network mutations.
3. Log every blocked or approved action with deterministic receipts under `docs/discovery/receipts/`.