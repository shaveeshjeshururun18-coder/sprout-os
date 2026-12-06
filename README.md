# Sprout-OS

Self-growing AI capability tree, hardware-guarded skill/MCP auto-integrator, and unified multi-model failover router for **Antigravity** and local/cloud agent swarms.

## How It Works

```mermaid
flowchart TD
    IN["1. Discovery Inputs: GitHub Repos, YouTube Shorts, MCPs, Ollama Models"] --> JUDGE["2. Usability Judge (capability_tree.py)"]
    JUDGE -->|"Checks RAM, VRAM, Disk, Plugin Overlap, License, Static Scan"| SPLIT{"Verdict"}

    SPLIT -->|"Live Today"| LIVE["ALREADY_LIVE"]
    SPLIT -->|"Zero-Bloat Safe"| GRAFT["Static Symlink/Binary/YAML Check -> Backup -> Graft -> Receipt"]
    SPLIT -->|"RAM-Heavy / Manual"| STAGE["STAGE_ON_DEMAND (mcp-profile / approve)"]
    SPLIT -->|"Duplicate Tool"| SKIP["SKIP_OVERLAP"]
    SPLIT -->|"Too Heavy / Risky"| REJECT["REJECT_HW_OR_RISK"]

    GRAFT -->|"Flips to Live + TREE.md"| LIVE
    LIVE --> ROUTER["Unified Failover Router (127.0.0.1:8090): Gemini -> Kilo -> FCC -> Ollama"]
    LIVE --> UI["Mission Control Tree Panel + Antigravity Skills"]
```

## Components

- **`docs/discovery/scripts/capability_tree.py`** — Usability Judge (`evaluate`), Guarded Auto-Grafter (`grow`), Static Symlink/Binary/YAML Validator, Rollback Receipts (`rollback <id>`), and Zero-RAM MCP Profile Switcher (`mcp-profile`).
- **`gateway/router.py` & `gateway/health.py`** — Loopback-only unified OpenAI (`/v1/chat/completions`) + Anthropic (`/v1/messages` SSE) failover router across Free Gemini (`:8001`), Kilo, FCC (`:8082`), and local Ollama (`:11434`).
- **`plugins/chikkom-mission-control/`** — Antigravity MCP App sidecar displaying live plugins, RAM headroom, plan gate, and Capability Tree branches.
- **`skills/ai-agent-discovery-engine/SKILL.md`** — Two-track (Fresh + Evergreen) discovery and guarded auto-growth skill.
- **`docs/discovery/`** — Live [TREE.md](docs/discovery/TREE.md), [catalogue.json](docs/discovery/catalogue.json), [Capability_Tree_Architecture_Guide.pdf](docs/discovery/Capability_Tree_Architecture_Guide.pdf), and design/plan specs.

## Quick Start

```bash
# 1. Evaluate local hardware & capabilities
python docs/discovery/scripts/capability_tree.py evaluate

# 2. Preview or run guarded auto-growth (skills, CLI wrappers, remote MCPs)
python docs/discovery/scripts/capability_tree.py grow --dry-run
python docs/discovery/scripts/capability_tree.py grow

# 3. Switch MCP profiles without bloating RAM
python docs/discovery/scripts/capability_tree.py mcp-profile core
python docs/discovery/scripts/capability_tree.py mcp-profile ui-21st

# 4. Start Unified Failover Router (Gemini + Kilo + Local Ollama)
python gateway/router.py --port 8090 --no-fcc
```

## Verification

```bash
python -m unittest discover -s tests -v
node --test plugins/chikkom-mission-control/tests/server.test.mjs
```
