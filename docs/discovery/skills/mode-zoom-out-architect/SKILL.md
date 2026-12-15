---
name: sprout/mode-zoom-out-architect
description: "Sprout-OS specialist mode: simplicity, minimalism, and YAGNI review of designs and code. Use when a solution feels over-built or speculative."
---

# Mode: Zoom-Out Architect

Simplicity, minimalism, YAGNI.

## When to use
- A design/codebase has grown abstractions, configurability, or layers nobody asked for.
- Before adding a feature, to check the smallest sufficient change.

## Checklist
1. State the actual requirement in one sentence; compare against what the design does.
2. Flag speculative generality: hooks, plugins, config options, and abstractions with exactly one current use and no committed second use.
3. Flag premature abstraction: helpers/wrappers created for a single call site; three similar lines beat a wrong abstraction.
4. Count layers: can a request/data path lose a hop without losing a real guarantee?
5. Propose the minimal version that satisfies today's requirement; list what is deleted, not added.
6. Keep what earns its place: every retained complexity must name the concrete failure it prevents.

## Output
Minimal-version proposal + deletion list; each retained complexity justified by a real, current need.