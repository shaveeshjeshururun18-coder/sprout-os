---
name: sprout/code-data-search-hub
description: Zero-RAM guide for converting repositories to LLM digests, remote repo-doc MCPs, cross-repo code search, and cloud code datasets (Gitingest, Repomix, Context7, GitMCP, Sourcegraph, searchcode, grep.app).
---

# Code Data, Repo Packing & Search Hub (Zero Idle RAM)

Feed clean, minimal repository context into agents without cloning huge monorepos or wasting context tokens.

## Repo-to-Context Converters
- **Gitingest:** `https://gitingest.com/` — swap `github.com` to `gitingest.com` for an instant single-file digest with tree and token counts.
- **Repomix:** `https://github.com/yamadashy/repomix` — CLI/MCP packer using Tree-sitter compression (XML/Markdown/JSON). Run on demand with `npx repomix`.
- **Context7:** `https://context7.com/` (`https://mcp.context7.com/mcp`) — live version-specific library docs over zero-RAM remote HTTPS MCP.
- **GitMCP:** `https://gitmcp.io/` — swap `github.com` to `gitmcp.io` to turn a public repo's README and docs into a remote MCP endpoint.

## Cross-Repository Code Search
- **Sourcegraph:** `https://sourcegraph.com/code-search` — regex, symbol, and diff search across GitHub, GitLab, Bitbucket, and Gerrit.
- **searchcode.com:** `https://searchcode.com/` — REST API across 10+ public Git hosts and 240+ languages.
- **Grep by Vercel:** `https://grep.app/` — fast regex search across public GitHub repos (`grep.app/owner/repo`).

## Archival & Bulk Datasets (Cloud Only)
- **Software Heritage:** `https://www.softwareheritage.org/` — provenance & archival code API (400M+ repos).
- **BigCode The Stack v2:** `https://huggingface.co/datasets/bigcode/the-stack-v2` — stream only; never download locally (67.5 TB).
- **Kaggle GitHub Repos:** `https://www.kaggle.com/datasets/github/github-repos` — query via SQL/BigQuery only.
