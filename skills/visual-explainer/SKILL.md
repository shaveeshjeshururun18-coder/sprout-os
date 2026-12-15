---
name: sprout/visual-explainer
description: "Agent skill that turns terminal output, diffs, and recaps into styled self-contained HTML pages and slide decks."
---

# nicobailon/visual-explainer

- **Source:** https://github.com/nicobailon/visual-explainer
- **README Snapshot:** https://raw.githubusercontent.com/nicobailon/visual-explainer/main/README.md
- **License:** MIT | **Synthesized:** 2026-12-15

## Overview
**An agent skill that turns complex terminal output into styled HTML pages you actually want to read.**

Ask your agent to explain a system architecture, review a diff, or compare requirements against a plan. Instead of ASCII art and box-drawing tables, it generates a self-contained HTML page and opens it in your browser.
https://github.com/user-attachments/assets/55ebc81b-8732-40f6-a4b1-7c3781aa96ec

## Key Highlights
- "project" uses the session's Git root plus .agents/diagrams/ , or the session directory outside Git.
- Other strings are paths: "docs/diagrams" , "/some/destination" , or "~/Documents/my diagrams" . Relative paths use the session directory onl
- Blank values select the default non-strings are an error. The environment variable keeps its existing behavior (resolved against Pi's launch
- Generated HTML is portable and self-contained, but auto-opening depends on the harness, browser access, and sandbox rules.
- PPTX export is a static best-effort handoff. The HTML deck remains the source of truth for full visual fidelity.
- Output defaults to ~/.agents/diagrams/ . Native Pi supports visualExplainer.outputDir Pi and MCP accept a nonblank VISUAL_EXPLAINER_OUTPUT_D

## Documented Sections
visual-explainer, Why, Install, Pi output directory, Commands, Slide Deck Mode, Themes, How It Works

## Safe Usage Protocol
- Synthesized statically from README without executing repository code.
- Review source code, license, and permissions before running locally.
- Keep all API keys behind vault:// placeholders and stay within 5 active stdio MCPs.
