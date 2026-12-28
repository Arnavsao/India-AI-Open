# Eval results: claude-sonnet-5-6

Run 2026-12-28T04:22:24.616Z against https://arnavsao-india-ai-open-submission.vercel.app, concurrency 3.

## The 40 official intents

| Measure | Result |
|---|---|
| Task success | 39 of 40 (98%) |
| Constraint violations | 0 |
| Average tool calls per intent | 4.1 |
| First activity, p50 / p95 | 1211 / 1970 ms |
| First word of the answer, p50 / p95 | 6150 / 8727 ms |
| Whole reply with the model, p50 / p95 | 5984 / 8731 ms |
| "Yes" answered by code, p50 / p95 | 184 / 304 ms |
| Cost per intent | $0.01451 |
| Requests retried after an error | 1 |

## Extra Hinglish and multi-turn intents (not part of the 40)

| Measure | Result |
|---|---|
| Task success | 7 of 8 (88%) |
| Constraint violations | 0 |
| Average tool calls per intent | 4.8 |
| First activity, p50 / p95 | 1369 / 2493 ms |
| First word of the answer, p50 / p95 | 6808 / 9684 ms |
| Whole reply with the model, p50 / p95 | 6682 / 9691 ms |
| "Yes" answered by code, p50 / p95 | 147 / 216 ms |
| Cost per intent | $0.01491 |
| Requests retried after an error | 0 |

## Failures

- **34** "a dessert under 150": max_total: no order summary within ₹150; no_allergen: no dish was ever chosen
- **M3** "one kadai paneer / swap it for something less spicy from the same place": cart_quantity: 0, expected 1; less_spicy: the replacement is not milder
