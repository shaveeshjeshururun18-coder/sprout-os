---
name: sprout/sandbox-runtime-srt
description: "OS-level confinement wrapper using pinned @anthropic-ai/sandbox-runtime (srt) to isolate stdio MCP servers with zero idle RAM."
source: https://github.com/anthropic-experimental/sandbox-runtime
pinned_package: "@anthropic-ai/sandbox-runtime@0.0.83"
---

# Sprout-OS Sandbox Runtime (srt) Wrapper

Use the pinned local `srt` CLI from `@anthropic-ai/sandbox-runtime@0.0.83` to confine any untrusted stdio MCP server trial before host activation.

## Safe Usage Rules
1. Always run third-party stdio MCP trials without host secrets or environment tokens.
2. Restrict filesystem writes to a disposable temporary directory and deny outbound network egress during schema inspection.
3. Keep active stdio servers at or below the 5-server laptop budget.