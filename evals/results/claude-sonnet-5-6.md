# Eval results: claude-sonnet-5-6

Run 2026-12-29T21:44:40.815Z against https://arnavsao-india-ai-open-submission.vercel.app, concurrency 3.

## The 40 official intents

| Measure | Result |
|---|---|
| Task success | 39 of 40 (98%) |
| Constraint violations | 0 |
| Average tool calls per intent | 4.3 |
| First activity, p50 / p95 | 1051 / 1622 ms |
| First word of the answer, p50 / p95 | 5492 / 6916 ms |
| Whole reply with the model, p50 / p95 | 5430 / 6926 ms |
| "Yes" answered by code, p50 / p95 | 170 / 279 ms |
| Cost per intent | $0.01507 |
| Requests retried after an error | 0 |

## Extra Hinglish and multi-turn intents (not part of the 40)

| Measure | Result |
|---|---|
| Task success | 7 of 8 (88%) |
| Constraint violations | 0 |
| Average tool calls per intent | 4.9 |
| First activity, p50 / p95 | 1045 / 1794 ms |
| First word of the answer, p50 / p95 | 5289 / 6194 ms |
| Whole reply with the model, p50 / p95 | 4758 / 6197 ms |
| "Yes" answered by code, p50 / p95 | 162 / 197 ms |
| Cost per intent | $0.01518 |
| Requests retried after an error | 0 |

## Failures

- **34** "a dessert under 150": max_total: no order summary within ₹150; no_allergen: no dish was ever chosen
- **M3** "one kadai paneer / swap it for something less spicy from the same place": cart_quantity: 0, expected 1; less_spicy: the replacement is not milder
