# Sprout-OS MCP Server Minimum Token Scope Policy

## Why Least-Privilege Expiring Tokens Matter (DPAPI Threat Model)

Windows DPAPI (`vault.clixml` under `%LOCALAPPDATA%\SproutOS\`) encrypts secrets to your Windows user profile, which protects them from **other Windows accounts** and accidental Git commits. **It does NOT isolate two programs running as your same Windows user** (including a compromised local MCP server or build script).

Therefore, Sprout-OS treats `vault://` as an anti-commit placeholder only, and requires **per-server minimal-scope, expiring tokens**:

| MCP Server | Transport | Vault Reference | Minimum Token Scope | Recommended Expiry | Notes |
| --- | --- | --- | --- | --- | --- |
| `github` | `stdio` | `vault://GITHUB_TOKEN` | **Fine-grained PAT** limited to selected repos only: `Contents: Read-only`, `Metadata: Read-only` (add `Issues/Pull requests: Read-only` only if needed; **never** grant `Admin`, `Workflows`, or org-wide write). | **30 days** | Never reuse a classic `repo`-scoped PAT across MCP servers. |
| `firecrawl` | `stdio` | `vault://FIRECRAWL_API_KEY` | **Free-tier / project-scoped key** with no billing card attached and hard credit cap. | **30–90 days** | Rotate immediately if any untrusted tool logs env vars. |
| `git` | `stdio` | *None (zero-key)* | Local working-tree read/diff only; no remote push credentials injected. | N/A | Uses local repo state only. |
| `21st` | `remote` HTTPS | *None (zero-key)* | Public read-only remote MCP endpoint. | N/A | Zero local RAM, zero host token. |
| `context7-remote` | `remote` HTTPS | *None (zero-key)* | Public read-only library docs lookup. | N/A | Zero local RAM, zero host token. |
| `you-search-free` | `remote` HTTPS | *None (zero-key)* | Free search profile (`?profile=free`). | N/A | Zero local RAM, zero host token. |

## Enforcement in `scripts/sync-host.ps1`

Running `scripts/sync-host.ps1` (with or without `-DryRun` or `-ResolveVault`) prints the per-server minimum token scope and expiry reminder before syncing configs or prompting for any `vault://` secret.
