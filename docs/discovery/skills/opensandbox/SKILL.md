---
name: sprout/opensandbox
description: "Guarded zero-RAM skill reference for opensandbox-group/OpenSandbox."
---

# opensandbox-group/OpenSandbox

- **Source:** https://github.com/opensandbox-group/OpenSandbox
- **Type:** skill | **Branch:** sandboxes | **License:** Apache-2.0
- **Hardware Gate:** Zero/negligible RAM footprint, clear license/safety, high agent value.

## Safe Usage Protocol
- Zero idle RAM reference card (do not install daemons or run remote scripts blindly).
- Inspect README, permissions, and license statically before running code.
- Keep any API keys behind vault:// placeholders.
