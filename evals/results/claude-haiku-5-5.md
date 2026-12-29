# Eval results: claude-haiku-5-5

Run 2026-12-29T14:29:06.239Z against https://arnavsao-india-ai-open-submission.vercel.app, concurrency 3.

## The 40 official intents

| Measure | Result |
|---|---|
| Task success | 39 of 40 (98%) |
| Constraint violations | 0 |
| Average tool calls per intent | 4.2 |
| First activity, p50 / p95 | 1384 / 2172 ms |
| First word of the answer, p50 / p95 | 4349 / 6777 ms |
| Whole reply with the model, p50 / p95 | 4521 / 7259 ms |
| "Yes" answered by code, p50 / p95 | 145 / 209 ms |
| Cost per intent | $0.00091 |
| Requests retried after an error | 0 |

## Extra Hinglish and multi-turn intents (not part of the 40)

| Measure | Result |
|---|---|
| Task success | 7 of 8 (88%) |
| Constraint violations | 0 |
| Average tool calls per intent | 4.9 |
| First activity, p50 / p95 | 1060 / 2288 ms |
| First word of the answer, p50 / p95 | 3342 / 5933 ms |
| Whole reply with the model, p50 / p95 | 3705 / 6425 ms |
| "Yes" answered by code, p50 / p95 | 145 / 151 ms |
| Cost per intent | $0.00097 |
| Requests retried after an error | 0 |

## Failures

- **34** "a dessert under 150": max_total: no order summary within ₹150; no_allergen: no dish was ever chosen
- **M3** "one kadai paneer / swap it for something less spicy from the same place": cart_quantity: 0, expected 1; less_spicy: the replacement is not milder
