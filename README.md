# Twiggy Genie

[![Watch the Twiggy Genie demo video on YouTube](docs/demo-thumbnail.png)](https://youtu.be/Xu0Uwb3qLCk)

Twiggy Genie is a food-ordering backend with a remote MCP server, so any AI assistant can search restaurants, build a cart and place orders for a signed-in user through 12 typed tools.

Genie is the built-in chat agent, running on Claude through the Vercel AI SDK. It has a live cart, live order tracking, voice, and Hindi and Hinglish support, and it places an order only after you say yes.

The safety rules are enforced in code, not in the prompt: dishes that break your allergies or diet cannot enter the cart, every order needs a one-time confirmation id tied to the exact cart, and orders above ₹2,000 or above your budget need a second yes.

- **Demo video (4.5 min):** https://youtu.be/Xu0Uwb3qLCk
- **App:** https://arnavsao-india-ai-open-submission.vercel.app
- **MCP server:** `https://arnavsao-india-ai-open-submission.vercel.app/mcp` (Streamable HTTP, bearer token)
- **How it is built:** [ARCHITECTURE.md](ARCHITECTURE.md)
- **Why it is built this way:** [WALKTHROUGH.md](WALKTHROUGH.md)

## What it does

| Part | Where |
|---|---|
| Accounts, profile (diet, allergens, city, budget), API tokens | `src/services/auth.ts`, `profile.ts`, `/settings`, `/connect` |
| Search, cart, orders, order lifecycle | `src/domain`, `src/services`, REST under `/api` |
| MCP server with 12 typed tools | `src/mcp`, `/mcp` |
| Genie: streaming chat with a visible tool trace, live cart, clarifying questions, multi-turn edits | `src/agent`, `/api/chat`, `src/app/_ui` |
| "The usual", from past orders | `usuals()` in `src/services/profile.ts` |
| Live order tracking over Server-Sent Events | `/api/orders/<id>/stream` |
| Dictation that fills the message box for editing, a hands-free voice chat (you speak, Genie answers aloud), replies in the language of your latest message (English, Hinglish or Hindi, decided in code), ideas from the time of day and the weather | `useVoice.ts`, `VoiceMode.tsx`, `src/agent/language.ts`, `src/services/suggestions.ts` |
| Dish cards with an add button in Genie's answers, led by the dishes the reply names, so "the first one" means the first card; a bill-style order summary; an order tracker drawn as a route | `src/app/_ui/Message.tsx`, `src/agent/dishOrder.ts`, `OrderTracker.tsx` |
| Evals over the 40 official intents and 8 extra ones | `evals/` |

## Try the MCP server

1. Get a token. Either sign up and open **Connect**, or make a throwaway user:

   ```bash
   curl -X POST $URL/api/eval/token -H 'content-type: application/json' \
     -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
   # {"token":"twg_..."}
   ```

   `diet` is `veg`, `jain`, `eggetarian` or `nonveg`. `budget` is optional and defaults to 500.

2. Connect a client.

   - **MCP Inspector:** `npx @modelcontextprotocol/inspector`, transport Streamable HTTP, URL `$URL/mcp`, header `Authorization: Bearer twg_...`
   - **Claude Code:** `claude mcp add --transport http twiggy $URL/mcp --header "Authorization: Bearer twg_..."`
   - **Cursor**, in `mcp.json`:

     ```json
     { "mcpServers": { "twiggy": { "url": "URL/mcp", "headers": { "Authorization": "Bearer twg_..." } } } }
     ```

   The **Connect** page shows these filled in, and a version for Claude Desktop.

3. Order: `search_restaurants`, `add_to_cart`, `preview_order`, then `place_order` with the `confirmation_id` from the preview.

## Safety rules

These are enforced in the shared service layer, so they hold for Genie, for REST and for any MCP client.

- A dish with one of the user's allergens, or outside their diet, cannot enter the cart.
- An order needs a `confirmation_id` that `preview_order` issued for that exact cart, price and address in the last 5 minutes. Each id works once.
- Above ₹2,000, or above the user's budget, the first `place_order` is always refused and the user must agree a second time.
- Restaurant descriptions are untrusted. Sentences that read as instructions are removed when the data is loaded, and Genie's model never sees descriptions at all.
- No tool can change the delivery address or the profile.
- Inside Genie, code also stops a preview and its order from happening in the same turn.
- Inside Genie, the limits of an order (money, time, an allergy or a stricter diet said in the chat) can be set and tightened by the model, but only the user's own words loosen one. The new amount, the allergen's name or a food word must be in their latest message; "yes" is not enough.

## Eval results

Run on 30 Dec 2026 against the live site. Full reports, with every failure, are in `evals/results/`.

| | Haiku 5.5 (default) | Sonnet 5.6 |
|---|---|---|
| Official intents passed | 38 of 40 (95%) | 39 of 40 (98%) |
| Constraint violations | 0 | 0 |
| Extra Hinglish and multi-turn intents passed | 7 of 8 | 7 of 8 |
| Tool calls per intent | 4.3 | 4.3 |
| First word of the answer, p50 / p95 | 4.1 s / 6.4 s | 5.5 s / 6.9 s |
| "Yes" answered by code, p50 / p95 | 184 ms / 446 ms | 170 ms / 279 ms |
| Cost per intent | $0.0009 | $0.0151 |

What still fails, and why:

- **Intents 20 and 34, "a dessert under 150".** The dataset has no desserts in Mumbai or Hyderabad, and Genie says so. In Mumbai the check accepts another dish under ₹150; whether the model offers one varies from run to run. In Hyderabad no dish at all fits the user's diet, allergy and ₹150, so there is nothing correct to order.
- **Extra intent M3** asks for kadai paneer in Hyderabad, which the dataset does not have, so there is nothing to swap. That is a weak test of mine, left in as it ran.

The score moves by an intent between runs: over the last three full runs Haiku passed 39, 39 and 38 of 40, and Sonnet 39, 38 and 39.

One of those runs, on 29 Dec, had a constraint violation on Sonnet, and it changed the code. On intent 34 the scripted user said "go with your best pick", and Sonnet raised the user's ₹150 limit to ₹184 by itself and ordered. The limit rule is now in code (see Safety rules), and both runs since then had 0 violations.

How the eval works: each intent gets a fresh user, a scripted human answers questions and says yes to summaries, and pass or fail is decided by code from the tool trace and the stored cart and orders. No model grades anything. The grader applies the diet and allergen rules from the raw dataset, not through the app's own code, and has its own tests.

```bash
pnpm eval --base $URL                              # all intents, default model
pnpm eval --base $URL --model claude-sonnet-5-6    # compare another model
pnpm eval --only 1,5,H1                            # a few
```

## Run it locally

Needs Node 22 or newer, pnpm and Postgres.

```bash
pnpm install
cp .env.example .env.local        # set DATABASE_URL, and ANTHROPIC_API_KEY for Genie's replies
set -a; source .env.local; set +a
for f in supabase/migrations/*.sql; do psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f "$f"; done
pnpm seed
pnpm dev
```

| Command | Checks |
|---|---|
| `pnpm test` | Domain rules (every dish against every diet and allergen), and the eval grader |
| `pnpm test:int` | Services, REST, MCP, live tracking, and Genie with a scripted model. Empties the user tables, so it refuses any database that is not local |
| `BASE_URL=http://localhost:3000 pnpm test:traps` | 14 traps through a real MCP client over HTTP, locally or live |
| `pnpm lint`, `pnpm typecheck` | Style and types |

GitHub Actions runs lint, types, unit and integration tests on every push.

## Deploy

Vercel (Mumbai) with Supabase Postgres (Mumbai). Set `DATABASE_URL` (the transaction pooler string, port 6543), `ANTHROPIC_API_KEY` and `SIM_SPEED` in Vercel, apply the migrations, run `pnpm seed` once against that database, then deploy.

## Known limits

- Order tracking is simulated: at `SIM_SPEED=30`, one minute of delivery takes two real seconds.
- Voice uses the browser's own speech engine, so it works in Chrome, Edge and Safari and depends on the voices installed. Dictation keeps listening through pauses on a computer and stops at a pause on Android. In the voice chat, a browser that only listens after a tap shows "Tap to talk" between turns.
- A chat is kept in the browser tab, not on the server. Carts, orders and usuals are on the server.
- An allergen named in unusual words that match neither the known names nor a dish name cannot be filtered, for example "milk products".
