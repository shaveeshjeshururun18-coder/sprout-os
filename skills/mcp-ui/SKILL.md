---
name: sprout/mcp-ui
description: "Interactive UI-over-MCP SDK reference for inline cards, graphs, and widgets inside AI clients."
---

# MCP-UI-Org/mcp-ui

- **Source:** https://github.com/MCP-UI-Org/mcp-ui
- **README Snapshot:** https://raw.githubusercontent.com/MCP-UI-Org/mcp-ui/main/README.md
- **License:** Apache-2.0 | **Synthesized:** 2026-12-15

## Overview
** mcp-ui ** pioneered the concept of interactive UI over MCP, enabling rich web interfaces for AI tools. Alongside Apps SDK, the patterns developed here directly influenced the MCP Apps specification, which standardized

The @mcp-ui/* packages implement the MCP Apps standard. @mcp-ui/client is the recommended SDK for MCP Apps Hosts.
*The @mcp-ui/* packages are fully compliant with the MCP Apps specification and ready for production use.*

## Key Highlights
- ** @mcp-ui/server (TypeScript)**: Create UI resources with createUIResource . Works with registerAppTool and registerAppResource from @model
- ** @mcp-ui/client (TypeScript)**: Render tool UIs with AppRenderer (MCP Apps) or UIResourceRenderer (legacy MCP-UI hosts).
- ** mcp_ui_server (Ruby)**: Create UI resources in Ruby.
- ** mcp-ui-server (Python)**: Create UI resources in Python.
- ** uri **: Unique identifier using ui:// scheme
- ** mimeType **: text/html profile=mcp-app — the MCP Apps standard MIME type

## Documented Sections
📦 Model Context Protocol UI SDK, 💡 What's mcp-ui ?, ✨ Core Concepts, MCP Apps Pattern (Recommended), UIResource (Wire Format), Client Components, AppRenderer (MCP Apps), UIResourceRenderer (Legacy MCP-UI)

## Safe Usage Protocol
- Synthesized statically from README without executing repository code.
- Review source code, license, and permissions before running locally.
- Keep all API keys behind vault:// placeholders and stay within 5 active stdio MCPs.
