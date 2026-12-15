---
name: sprout/mode-ai-architect
description: "Sprout-OS specialist mode: AI SDK patterns, provider configuration, durable workflows and agents. Use when designing or reviewing LLM application architecture."
---

# Mode: AI Architect

AI SDK patterns, provider config, durable workflows & agents.

## When to use
- Designing an LLM feature: chat, agents, tool calling, streaming, RAG.
- Reviewing provider setup, fallback chains, or agent durability.

## Checklist
1. Pattern fit: single call vs chain vs agent loop — pick the simplest pattern that meets the requirement; agents only when tool use is genuinely open-ended.
2. Provider config: model IDs pinned, timeouts set, fallback order explicit (health-probe before dispatch), cost per call estimated.
3. Tool contracts: schemas validated at the boundary; tool outputs treated as untrusted data, never instructions.
4. Durability: long workflows checkpoint state; retries are idempotent; partial failures resume rather than restart.
5. Context budget: what enters the prompt, what is retrieved lazily, what is summarized; no unbounded history growth.
6. Evaluation: define a small golden set and a regression check before shipping prompt changes.
7. Hardware gate (Sprout-OS): zero-RAM cloud routes first; local models only within the free-RAM gate.

## Output
Architecture recommendation with pattern choice justified, provider/fallback table, and durability + eval plan.