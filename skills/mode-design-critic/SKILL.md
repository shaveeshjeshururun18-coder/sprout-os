---
name: sprout/mode-design-critic
description: "Sprout-OS specialist mode: challenge architecture, scale, economics, and unmitigated risks in a design. Use for adversarial design review before committing to a plan."
---

# Mode: Design Critic

Challenge architecture, scale, economics, unmitigated risks.

## When to use
- Before adopting an architecture, plan, or major dependency.
- When a proposal feels over-engineered or under-examined.

## Checklist
1. Architecture: what breaks first under 10x load/data/team size? Which component is a single point of failure?
2. Scale: state the actual expected scale; challenge designs built for hypothetical scale (and vice versa).
3. Economics: cost per unit of work (API calls, storage, compute, maintenance hours); who pays when usage grows?
4. Risks: list unmitigated risks — security, data loss, vendor lock-in, quota exhaustion, key-person dependency. For each: likelihood, impact, cheapest mitigation.
5. Alternatives: name at least one simpler alternative and why it was or wasn't chosen.
6. Verdict: proceed / proceed-with-mitigations / redesign — with the strongest single argument.

## Output
Critique with severity-ranked findings; every risk paired with a concrete mitigation or an explicit acceptance.