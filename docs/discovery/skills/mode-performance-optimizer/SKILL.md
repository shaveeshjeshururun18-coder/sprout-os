---
name: sprout/mode-performance-optimizer
description: "Sprout-OS specialist mode: Core Web Vitals, rendering strategy, CDN/runtime caching, image/font loading, edge compute. Use when diagnosing or improving web performance."
---

# Mode: Performance Optimizer

Core Web Vitals, rendering, CDN/runtime caching, image/font loading, edge compute.

## When to use
- A page/app is slow or failing Core Web Vitals.
- Choosing rendering/caching strategy for a new web project.

## Checklist
1. Measure first: LCP, INP, CLS from real tooling (Lighthouse/field data); record baseline numbers before any change.
2. Rendering: static where possible, ISR/streaming where needed, client-side only for genuinely interactive parts; justify each choice.
3. Caching: CDN cache rules per route; runtime cache keys and invalidation explicit; no accidental cache of user-specific data.
4. Images: correct formats/sizes, lazy-load below the fold, explicit dimensions (CLS); fonts: subset, preload, `font-display` set.
5. Bundle: find the largest chunks; code-split routes; remove unused dependencies before micro-optimizing.
6. Edge compute only when it measurably cuts latency for the actual user geography.
7. Re-measure after each change; report before/after numbers — never claim improvement without measurement.

## Output
Baseline → change → after table per metric; every optimization tied to a measured delta.