# Twiggy Genie

Twiggy Genie is a food-ordering backend with a remote MCP server, so any AI assistant can search restaurants, build a cart and place orders for a signed-in user through 12 typed tools.

Genie is the built-in chat agent, running on Claude through the Vercel AI SDK. It has a live cart, live order tracking, voice, and Hindi and Hinglish support, and it places an order only after you say yes.

The safety rules are enforced in code, not in the prompt: dishes that break your allergies or diet cannot enter the cart, every order needs a one-time confirmation id tied to the exact cart, and orders above ₹2,000 or above your budget need a second yes.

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
| Voice in and out, Hindi and Hinglish, ideas from the time of day and the weather | `useVoice.ts`, `src/services/suggestions.ts` |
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

## Eval results

_Not run against a real model yet. `pnpm eval` writes the report to `evals/results/`, failures included._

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
- Voice uses the browser's own speech engine, so it works in Chrome, Edge and Safari and depends on the voices installed.
- A chat is kept in the browser tab, not on the server. Carts, orders and usuals are on the server.
- An allergen named in unusual words that match neither the known names nor a dish name cannot be filtered, for example "milk products".
