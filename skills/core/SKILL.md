---
name: sprout/core
description: Guarded zero-RAM skill reference for home-assistant/core.
---

# home-assistant/core

- **Source:** https://github.com/home-assistant/core
- **Type:** cli_wrapper | **Branch:** agent_harness | **License:** Apache-2.0
- **Hardware Gate:** Zero/negligible RAM footprint, clear license/safety, high agent value.

## Safe Usage Protocol
- Zero idle RAM reference card (do not install daemons or run remote scripts blindly).
- Inspect README, permissions, and license statically before running code.
- Keep any API keys behind vault:// placeholders.
