---
name: sprout/free-coding-cli-stack
description: Zero-cost coding CLI routing, curated free LLM API indexes, Craft Anything, and honest hardware limits for open-weight 1T+ MoE models (Kimi, Amazon Ergo) on 8 GB RAM laptops.
---

# Free Coding CLI & Open-Weight Routing Stack

Route heavy reasoning to free-tier cloud APIs or cluster backends, and gate local weights to fit an 8 GB RAM / 2 GB MX130 laptop.

## Curated Free-Tier LLM Indexes (Pair With `gateway/router.py`)
- `https://github.com/cheahjs/free-llm-api-resources`
- `https://github.com/mnfst/awesome-free-llm-apis`
- `https://github.com/open-free-llm-api/awesome-freellm-apis` (`sprout/free-llm-api-index`)
- Free-tier providers to cross-check (store keys behind `vault://`): NVIDIA NIM (`build.nvidia.com`), Groq (`console.groq.com`), OpenRouter `:free` (`openrouter.ai`), Google AI Studio (`aistudio.google.com`), GitHub Models (`github.com/marketplace/models`), Mistral AI (`console.mistral.ai`), Cerebras (`cloud.cerebras.ai`), Cohere (`dashboard.cohere.com`), Cloudflare Workers AI (`developers.cloudflare.com/workers-ai`), Kilo (`kilocode.ai`).

## Coding CLIs & Tools
- **Kimi Code CLI:** `https://github.com/MoonshotAI/kimi-code` — free open-source CLI (requires Git Bash on Windows); Kimi Code membership is paid, or configure `~/.kimi-code/config.toml` for third-party APIs.
- **FreeLLMAPI (`Prototype/test`):** `https://github.com/tashfeenahmed/freellmapi` — note that UI labels may still display "Opus" even when third-party free models serve inference; audit privacy/security before pasting secrets.
- **Craft Anything (alpha):** `https://github.com/storytold/craft-anything` — 100% Rust, `MIT OR Apache-2.0`; verify IP/educational scope before rebuilding external apps.
- **Prompts.chat:** `https://prompts.chat/` — already active via `prompts-chat` MCP (do not duplicate).

## Honest Local Hardware Limits (8 GB RAM / 2 GB MX130)
- **Amazon Ergo-1.0 (`Amazon-FMR/Ergo`):** 1.1T total / 55B active MoE (~550+ GB MXFP4). Cloud Bedrock only (`global.amazon.ergo-1.0`, paid per token; not on Kiro Free tier; set `max_output_tokens >= 8192`).
- **Kimi K2.6 / K3 (`moonshotai/Kimi-K2.6`):** 1T–2.8T total MoE (~500 GB–1.4 TB+ at 4-bit). Cloud free-tier APIs only (OpenRouter / NVIDIA NIM / Kimi Web).
- **Local Ollama:** Gate below `2.0 GB` free RAM; use small quantized models (`qwen3.5:0.8b`, `phi4-mini`, `gemma4:e2b`) when RAM permits.
- **Unverified watch item:** `Magnitude` 35B MoE Short (`https://youtube.com/shorts/u8BpmhF0iU0`) has no repo URL in description; verify exact repo and real throughput before trusting.
