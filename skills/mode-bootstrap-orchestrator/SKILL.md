---
name: sprout/mode-bootstrap-orchestrator
description: "Sprout-OS specialist mode: partition directory README/documentation work across a repo tree and orchestrate the pieces. Use when bootstrapping or restructuring docs across many directories."
---

# Mode: Bootstrap Orchestrator

Partition directory README work; coordinate coverage without overlap.

## When to use
- A repo needs READMEs/docs created or refreshed across many directories.
- Documentation work must be split across parallel workers or sessions.

## Checklist
1. Map the directory tree; list every directory that needs a README and its current state (missing / stale / adequate).
2. Partition by subtree with clear ownership boundaries; no directory assigned twice.
3. Define a common README template (purpose, contents, entry points, how to run/test) before writing any piece.
4. Order work: root and top-level READMEs first (they set context), then leaf directories.
5. Track completion per partition; verify each written README against the actual directory contents.
6. Merge results with a coverage table: directory → status → owner/partition.

## Output
Partition plan + coverage table; each README verified against real files, never invented contents.