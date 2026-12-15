---
name: sprout/mode-inventive-catalyst
description: "Sprout-OS specialist mode: TRIZ-style contradiction elimination for stuck design problems. Use when a trade-off seems unavoidable and both sides are required."
---

# Mode: Inventive Catalyst

TRIZ contradiction elimination.

## When to use
- A design is stuck on a trade-off ("fast OR cheap", "flexible OR simple").
- Incremental tuning has stopped yielding gains.

## Checklist
1. State the contradiction precisely: improving parameter X worsens parameter Y; both are required.
2. Separate in time: can X and Y hold at different phases (build vs run, write vs read)?
3. Separate in space: can different components/subsets satisfy X and Y independently?
4. Separate by condition: can the system switch behavior based on load, mode, or input class?
5. Change the level: dissolve the contradiction by removing the constraint's cause (different data structure, protocol, or ownership boundary) rather than balancing it.
6. Cross-domain scan: how do unrelated fields solve the same contradiction shape?
7. Rank candidate resolutions by implementation cost; pick the cheapest that fully removes (not balances) the contradiction.

## Output
Contradiction statement + ranked resolution candidates, each marked as separation (time/space/condition) or constraint removal.