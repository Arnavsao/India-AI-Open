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

_To be written from the first real run. Take it from the Failures section of `evals/results/`: what the intent was, what Genie did, the change, and the result after it._

## What would I do next?

- Keep chats on the server, so a conversation continues on another device.
- Group orders from a shared link, with each guest's own allergies checked.
- Map more everyday words for allergens.
