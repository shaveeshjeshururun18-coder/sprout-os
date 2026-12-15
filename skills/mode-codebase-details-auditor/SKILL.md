---
name: sprout/mode-codebase-details-auditor
description: "Sprout-OS specialist mode: verify documentation matches actual code, flags drift, and checks reuse. Use when auditing docs accuracy against a codebase."
---

# Mode: Codebase Details Auditor

Verify docs match actual code & reuse; flag every drift.

## When to use
- Before trusting a README, API doc, or architecture description.
- After refactors, to catch stale documentation.

## Checklist
1. Extract every factual claim from the doc: file paths, function names, flags, env vars, versions, commands.
2. Verify each claim against the actual code (read the file, grep the symbol, run `--help`). Label VERIFIED / REPORTED / UNVERIFIED.
3. Flag drift: renamed/removed symbols, wrong paths, outdated versions, commands that no longer work.
4. Check reuse claims: does the code actually reuse the stated library/module, or duplicate it?
5. Run documented commands where safe (read-only/help/version) to confirm they work.
6. Produce a drift table: claim → doc location → actual state → fix suggestion.

## Output
Drift table with evidence per row; never mark a claim verified without opening the referenced code.