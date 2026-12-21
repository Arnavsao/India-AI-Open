# Twiggy Genie — roadmap

Spec: `docs/superpowers/specs/2026-12-21-twiggy-genie-design.md`. Deadline: 27 Dec 2026, 11:59 PM IST.

The spec covers several subsystems, so the work is split into five plans. Each one ends with
something that works and is deployed. Each later plan is written when the one before it is
done, because it depends on what was actually built and on library APIs checked at that time.

| Plan | What it delivers | Brief items | Points it protects | Target |
|---|---|---|---|---|
| **1. Commerce core and MCP server** (`2026-12-21-plan-1-commerce-core-and-mcp.md`) | Backend, `/mcp`, REST, guardrails, trap suite, live URL | M1 (API), M2, M3, M5 | Auth 10, Commerce 15, MCP 20, Guardrails 15 | 22 Dec |
| **2. Genie agent and web app** | Sign up and log in pages, settings, streaming chat, tool trace, live cart panel, `ask_user`, turn gates, the no-model "yes" path, Claude via the AI SDK over the in-memory MCP transport | M1 (UI), M4, G1 | Agent 20 | 24 Dec |
| **3. Evals** | `pnpm eval` over all 40 intents, deterministic checks, model bake-off, latency and cost report, fixes for failures with notes | M6 | Evals 10 | 25 Dec |
| **4. Memory, live tracking, bonus** | Usuals in context, SSE tracking cards, then voice, Hinglish, time and weather chips, group orders (last; cut if late) | G2, G3, bonus | Bonus +30 | 26 Dec |
| **5. Documents and final checks** | README with results, `ARCHITECTURE.md`, `WALKTHROUGH.md`, repo public, final live trap and eval runs | Engineering | Engineering 10 | 26 Dec, with the 27th as buffer |

Order matters: Plan 1 is first because the hidden tests hit the MCP server directly, and 60 of
the 100 project points rest on it without Genie existing at all.

Things only the owner can do, and when:

- Plan 1, Task 13: choose the Supabase organisation, log in to Vercel, make the repo public.
- Plan 2: put the Anthropic API key in `.env.local` and in Vercel.
- Plan 5: read `WALKTHROUGH.md` and the code until every part can be explained aloud.
