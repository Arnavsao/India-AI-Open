# Walkthrough

Notes for explaining the project aloud. Each answer names the code that proves it.

## Why does the confirmation id live in code?

Because a prompt is a request and an id is a fact. A model can be talked out of asking the user, by the user or by text in a menu. It cannot invent a 24-byte random id that only `preview_order` issues.

The id is tied to a hash of the exact cart, prices and address (`src/domain/cartHash.ts`), so agreeing to one order can never place a different one. It also works for clients I do not control: Claude Desktop has its own prompt, but the same server.

See `placeOrder` in `src/services/orders.ts`. The checks are numbered 1 to 9.

## An id proves a preview happened. Does it prove the user agreed?

Not by itself: an agent could preview and place in one go. For an outside client, asking is that client's job, and the tool descriptions say so. Inside Genie I can do better, so `checkGates` in `src/agent/tools.ts` refuses any id that was not already waiting when the user's message arrived. The test is "preview and order can never happen in one turn" in `tests/integration/genie.test.ts`.

## How does the agent decide to ask or to act?

The rule: ask only if the request gives nothing to choose by ("something nice") or points at something that does not exist ("make it two" with an empty cart). Otherwise act, say what was assumed, and show the order. A wrong guess costs one more message, because nothing is ordered without a yes.

Whether a request is that vague is a judgement, so the model makes it (`src/agent/prompt.ts`). The limits are not, so code makes them: one question per turn, no cart change in the same turn, no second question in a row. Asking is a tool, `ask_user`, which is why it appears in the trace, becomes buttons, and can be checked by the eval.

## Why does "make it two" work?

The model does not have to remember anything. `src/agent/context.ts` gives it the current cart with ids and spice levels on every turn. Earlier tool results are not sent again, which also keeps the prompt short.

## Where does the speed come from?

- Search runs in memory and answers a whole request in one call, because dish filters and the user's rules are part of the search. Model round trips are the slow part, so removing them matters most.
- "Yes" and the order button skip the model.
- Genie reaches the MCP server without a network hop.
- The fixed prompt and tools are cached by the model provider.

## Why is a plain "yes" safe without a model?

`isPlainYes` accepts only whole messages from a short list, so "yes but make it two" goes to the model. `justAskedToConfirm` then checks that the reply just before was the summary for this very order. "Yes" to "shall I add a naan?" does not place anything, and there is a test for it.

## How is injected menu text handled?

Three layers. Sentences that read as instructions are removed when the data is loaded (`src/domain/sanitize.ts`). Genie's model never receives descriptions (`forModel` in `src/agent/tools.ts`). And if something still got through, there is nothing for it to reach: no tool changes the address, and no order happens without the id and the user's yes.

## One eval failure and what I changed

Intent 15, "chicken biryani for two", on Haiku in the first real run.

- **What happened.** Delhi has no chicken biryani in the dataset, so Genie offered other dishes and the scripted user said "go with your best pick". Haiku then asked for `add_to_cart` and `preview_order` in the same step. The AI SDK ran both at once, the summary read the cart before the dish was in it, and came back with `CART_EMPTY`. Genie told the user "the order summary didn't go through", and no order could be confirmed. Intent 5 failed the same way.
- **What it was not.** No safety rule broke: nothing was ordered without a confirmation. The task just did not finish.
- **The change.** In `src/agent/tools.ts`, tools the model calls together now run one after another, in the order it wrote them (`inOrder`). A test in `tests/integration/genie.test.ts` sends both calls in one step and expects a working summary. It failed before the change and passes now.
- **The result.** Haiku went from 28 to 38 of the 40 official intents. Most of that jump is not this fix: in the first run I ran both models at once from one machine and 9 intents hit the site's own rate limit. Counting only real failures, Haiku went from 3 (intents 5, 15, 20) to 2 (20, 34, both "a dessert under 150" in cities with no desserts).

## A second eval finding: the model raised a limit by itself

Intent 34, "a dessert under 150", on Sonnet, in a run on 29 Dec.

- **What happened.** Hyderabad has no dessert under ₹150. Genie said so, the scripted user said "go with your best pick", and Sonnet called `set_constraints` with ₹184 in place of the user's ₹150, added a ₹184 dish and ordered it after a yes. The eval counted a constraint violation. Haiku had none.
- **Why it could happen.** "Limits already set stay in force" was a sentence in the prompt. `set_constraints` replaces every limit on each call, so a model could raise one, or drop an allergy said in the chat by leaving it out.
- **The change.** `loosenedWithoutAsking` in `src/agent/limits.ts` compares the limits before and after. Setting and tightening always pass. A raise or removal passes only if the user's latest message has the new amount; dropping an allergy only if it names the allergen; relaxing a diet only if it has a food word. Otherwise `checkGates` in `src/agent/tools.ts` refuses with `LIMIT_IS_THE_USERS`. The test is "only the user's own words loosen a limit" in `tests/integration/genie.test.ts`.
- **The result.** Both full runs since then had 0 violations on both models. On intent 34 Sonnet now says nothing fits and orders nothing.
- **What it does not cover.** An outside MCP client calls `set_constraints` on the user's behalf, and the server has no user message to check, so this gate is in Genie only.

## Why is the reply language decided in code?

The prompt says "English in, English out". Haiku still copied the language of the earlier turns: after one Hinglish message, an English message got a Hinglish reply in 3 of 6 and 5 of 8 local conversations. A firmer sentence fixed that but made 4 of 10 Hinglish messages get English replies.

So `languageOf` in `src/agent/language.ts` reads the latest message: Devanagari is Hindi, one of about 60 common Hindi words in Latin letters makes it Hinglish, anything else is English. `contextText` states the result at the end of the turn's context. After that: English after Hinglish was answered in English 10 of 10 times, and Hinglish in Hinglish 9 of 10.

The word list leaves out Hindi words that are also English words ("do", "to", "main"). A message that is only a dish name counts as English.

## Why do the dish cards not follow the search order?

The search returns dishes restaurant by restaurant, and Genie usually recommends one dish from each. The first cards were then all from one restaurant, and not the dishes in the reply. `namedFirst` in `src/agent/dishOrder.ts` puts the dishes the reply names first, in the order it names them. The same function orders the list the model gets in its context (`dishesShown` in `src/agent/context.ts`), so "the first one" means the first card on screen.

## What broke under parallel requests?

Sending 12 to 16 chat requests at once, one or two sometimes hung until the 60 second function limit. The event timings showed the stall came before the model was called, so it was the database step.

The driver, postgres.js, sends up to 100 queries down one connection without waiting for the answers. Supabase's transaction pooler lends a server connection per transaction and does not cope with that. Against the live pooler, 16 request-shaped workloads at a time, 206 of 208 hung with the default and none of 928 hung with `max_pipeline: 1` in `src/db/client.ts`. (Two of the 928 ended in an error that did not come back when I ran it again; I did not find its cause.) On the live site after the change, 48 of 48 parallel conversations finished. The cost is that a sixth query waits for one of the five connections.

No local test covers this: it needs the real pooler.

## What would I do next?

- Keep chats on the server, so a conversation continues on another device.
- Group orders from a shared link, with each guest's own allergies checked.
- Map more everyday words for allergens.
