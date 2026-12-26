# Architecture

One Next.js app, three ways in, one place where the rules live.

```
 Browser                     Claude, Cursor, Inspector, hidden tests
    |                                   |
    |-- /api/chat --> Genie             |
    |                  | MCP client     |
    |                  | (in memory)    | HTTP + bearer token
    |                  v                v
    |                 MCP server: 12 tools (src/mcp)
    |                          |
    |-- /api/... REST -------->|
                               v
                services (src/services): auth, cart, orders, profile
                               |                    |
                domain (src/domain): pure rules     Postgres
                catalogue in memory
```

## Layers

- **`src/domain`** is pure code: diet and allergen rules, search, delivery time, order status as a function of time, text cleaning. The 120 restaurants and 3,000 dishes never change, so they are held in memory and search needs no database.
- **`src/services`** does everything that touches a user. Every write to a cart locks that user's cart row in a transaction. This is the only layer that enforces safety, so no entry point can skip it.
- **`src/mcp`** describes the services as typed tools. Failures come back as `{ code, message, hint }`, which an agent can act on.
- **`src/app/api`** is REST for the web app. **`src/app/_ui`** is the web app.
- **`src/agent`** is Genie.

## Placing an order

1. `preview_order` checks the whole cart again and stores a random confirmation id with a hash of the dishes, quantities, prices and address.
2. `place_order` accepts only an id that belongs to this user, is unused, is under 5 minutes old, and whose hash still matches the cart.
3. Above ₹2,000 or above budget, the first attempt records that the user must be asked again and fails. A later attempt needs `second_confirmation: true`.
4. In one transaction, under the cart lock, the id is marked used, the order is written and the cart is deleted. Two simultaneous calls cannot both succeed.

## One Genie turn

1. `/api/chat` receives the browser's copy of the chat. It is trusted only as conversation. State is read from the database.
2. If the message is a plain yes ("yes", "haan", "place it") right after an order summary, or a click on the order button, code places the order. No model is called.
3. Otherwise `context.ts` builds the current facts: profile, cart with dish ids and spice levels, order waiting for confirmation, latest order, usuals, time, dishes last shown. They go in a system message after the chat, so the fixed prompt and tool definitions before it can be cached.
4. The model calls tools through an MCP client joined to the same MCP server in memory. `tools.ts` checks the turn gates before each call:
   - `place_order` needs an id that was already on the user's screen before this message, so preview and order can never share a turn. The same goes for the second yes.
   - `ask_user` ends the turn, cannot be mixed with cart changes, and is not offered again in the next turn.
5. Results stream to the page as they happen. Cart and order changes are also pushed as data, so the cart panel updates before the model has finished its sentence.

Genie can run on two models. `claude-haiku-5-5` is the default, and `claude-sonnet-5-6` is there for comparison. Prices are in `src/agent/models.ts`, which the eval also uses.

## Live tracking

All status times are planned when an order is placed, and the status is computed from the clock. The stream therefore sends the current state, sleeps until the next known change, and sends again. It closes itself before the platform's time limit, and the browser reconnects.

## Data

`users`, `auth_tokens` (only a hash of each token), `carts`, `cart_items`, `order_confirmations`, `orders`, `order_items` (name and price copied at order time), `rate_limits`, and a copy of the catalogue. Row level security is on with no policies, which closes Supabase's public API; the app connects as the owner.

## When something fails

- **Database down:** search and menus still work. Everything else answers `TEMPORARILY_UNAVAILABLE` within seconds, because queries stop after 4 seconds.
- **Model down or no key:** the chat says so. The cart buttons, order review, confirmation and tracking keep working, since none of them uses a model.
- **Weather service down:** the weather idea is left out.
