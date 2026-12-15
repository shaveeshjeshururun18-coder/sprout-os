---
name: sprout/cli-anything-wrapper
description: Zero-RAM desktop/GUI-to-CLI skill pattern inspired by HKUDS/CLI-Anything (sanitized ASCII, zero resident daemons).
source: https://github.com/HKUDS/CLI-Anything
---

# Sprout-OS CLI-Anything Zero-RAM Pattern

Replace memory-heavy resident stdio MCP servers with stateless, on-demand CLI wrappers and concise `SKILL.md` contracts.

## Guidelines
1. Prefer one-shot CLI invocations over persistent background processes to stay within the 8 GB RAM budget.
2. Emit structured JSON output for deterministic agent parsing and zero prompt bloat.
3. Verify every generated `SKILL.md` through the offline Safe Intake Gate before syncing to IDEs.