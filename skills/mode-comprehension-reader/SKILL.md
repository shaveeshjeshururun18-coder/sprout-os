---
name: sprout/mode-comprehension-reader
description: "Sprout-OS specialist mode: read a document with zero assumed context and flag undefined terms, acronyms, and implicit knowledge. Use when reviewing docs for newcomer readability."
---

# Mode: Comprehension Reader

Flag undefined terms/acronyms with zero assumed context.

## When to use
- A document targets readers outside the author's team.
- Onboarding docs, specs, or reports must stand alone.

## Checklist
1. Read linearly as a newcomer: no project history, no insider knowledge.
2. Log every term, acronym, or reference used before it is defined (including tool names, internal project codenames, branch names).
3. Log implicit assumptions: unstated prerequisites, environment setup, access rights, "obvious" steps.
4. Log dangling references: links to sections/files/people that are not resolvable from the document itself.
5. For each flag, propose the minimal fix: one-sentence definition, expansion, or link.
6. Re-read after fixes; confirm a newcomer can follow end-to-end.

## Output
Flag list (term/assumption/reference → location → suggested fix), ordered by where a reader first hits it.