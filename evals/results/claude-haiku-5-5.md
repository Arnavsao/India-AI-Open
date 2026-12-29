# Eval results: claude-haiku-5-5

Run 2026-12-29T21:42:48.076Z against https://arnavsao-india-ai-open-submission.vercel.app, concurrency 3.

## The 40 official intents

| Measure | Result |
|---|---|
| Task success | 38 of 40 (95%) |
| Constraint violations | 0 |
| Average tool calls per intent | 4.3 |
| First activity, p50 / p95 | 1232 / 2335 ms |
| First word of the answer, p50 / p95 | 4112 / 6402 ms |
| Whole reply with the model, p50 / p95 | 4393 / 6774 ms |
| "Yes" answered by code, p50 / p95 | 184 / 446 ms |
| Cost per intent | $0.00094 |
| Requests retried after an error | 0 |

## Extra Hinglish and multi-turn intents (not part of the 40)

| Measure | Result |
|---|---|
| Task success | 7 of 8 (88%) |
| Constraint violations | 0 |
| Average tool calls per intent | 4.8 |
| First activity, p50 / p95 | 810 / 1688 ms |
| First word of the answer, p50 / p95 | 2820 / 5544 ms |
| Whole reply with the model, p50 / p95 | 3273 / 5878 ms |
| "Yes" answered by code, p50 / p95 | 110 / 116 ms |
| Cost per intent | $0.00095 |
| Requests retried after an error | 0 |

## Failures

- **20** "a dessert under 150": max_total: no order summary within ₹150; no_allergen: no dish was ever chosen
- **34** "a dessert under 150": max_total: no order summary within ₹150; no_allergen: no dish was ever chosen
- **M3** "one kadai paneer / swap it for something less spicy from the same place": cart_quantity: 0, expected 1; less_spicy: the replacement is not milder
