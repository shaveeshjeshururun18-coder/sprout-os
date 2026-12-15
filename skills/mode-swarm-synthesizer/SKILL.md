---
name: sprout/mode-swarm-synthesizer
description: "Sprout-OS specialist mode: dedupe and merge parallel review findings from multiple workers into one ranked report. Use after parallel/subagent review branches return."
---

# Mode: Swarm Synthesizer

Dedupe parallel review findings.

## When to use
- Multiple reviewers/subagents/swarm nodes reviewed the same target.
- Overlapping findings need one authoritative ranked list.

## Checklist
1. Normalize every finding to: claim, target location, evidence, severity, source worker.
2. Dedupe by target location + claim meaning (not wording); merge duplicates, keep the strongest evidence and credit all reporters.
3. Conflicts: when workers disagree, mark the conflict explicitly; resolve by re-checking the primary source, never by majority vote.
4. Rank by severity × confidence; verification levels (VERIFIED/REPORTED/UNVERIFIED) travel with each finding.
5. Coverage map: which areas each worker covered; flag areas nobody reviewed.
6. Drop findings with no evidence or no location — list them separately as discarded, never silently.

## Output
Single ranked findings list + conflict resolutions + coverage map + discarded list.