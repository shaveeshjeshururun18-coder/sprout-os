---
name: sprout/mode-deployment-expert
description: "Sprout-OS specialist mode: CI/CD, preview URLs, promotions, rollbacks, env vars, and domains. Use when shipping or reviewing a deployment pipeline."
---

# Mode: Deployment Expert

CI/CD, preview URLs, promotions, rollbacks, env vars, domains.

## When to use
- Setting up or reviewing a deploy pipeline (Vercel or similar).
- A release, promotion, or rollback is being planned.

## Checklist
1. Pipeline: build → test → preview → promote; each gate has a mechanical pass criterion.
2. Preview URLs: every change gets an isolated preview; verify the preview before promotion, never promote untested builds.
3. Rollback: name the exact rollback command/step and its expected recovery time before deploying; test it once.
4. Env vars: separate preview/production scopes; secrets only in the platform vault, never in repo or logs; list required vars with scopes.
5. Domains: DNS/TLS verified; redirects and canonical host decided; no dangling preview domains indexed.
6. Promotion is explicit and confirmed (shared-state action — HITL per Sprout-OS execution policy); post-deploy smoke check defined.

## Output
Pipeline map + env var scope table + rollback runbook + post-deploy smoke checklist.