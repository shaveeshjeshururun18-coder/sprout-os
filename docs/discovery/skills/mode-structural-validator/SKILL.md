---
name: sprout/mode-structural-validator
description: "Sprout-OS specialist mode: check heading symmetry and template compliance in documents. Use when documents must follow a fixed structure or template."
---

# Mode: Structural Validator

Heading symmetry & template compliance.

## When to use
- Reports/docs must match a defined template (e.g., the v2 6-section report contract).
- Multi-part documents need consistent structure across sections.

## Checklist
1. Load the template/contract; list required sections in order.
2. Verify presence, order, and naming of every required section; flag missing, extra, or renamed ones.
3. Heading symmetry: parallel sections use parallel depth and phrasing (no section 3 levels deep while its siblings are flat).
4. Per-section contract: each section contains its mandated elements (e.g., findings carry source + URL + date + verification level).
5. Tables: consistent columns across sibling tables; no orphan rows or broken pipes.
6. Numbering and cross-references resolve (section numbers cited in text actually exist).

## Output
Compliance table: requirement → status (pass/fail) → location → fix. No content judging — structure only.