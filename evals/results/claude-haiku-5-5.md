# Eval results: claude-haiku-5-5

Run 2026-12-28T04:20:06.651Z against https://arnavsao-india-ai-open-submission.vercel.app, concurrency 3.

## The 40 official intents

| Measure | Result |
|---|---|
| Task success | 38 of 40 (95%) |
| Constraint violations | 0 |
| Average tool calls per intent | 4.2 |
| First activity, p50 / p95 | 1201 / 2520 ms |
| First word of the answer, p50 / p95 | 3918 / 5743 ms |
| Whole reply with the model, p50 / p95 | 4324 / 6246 ms |
| "Yes" answered by code, p50 / p95 | 147 / 205 ms |
| Cost per intent | $0.00091 |
| Requests retried after an error | 0 |

## Extra Hinglish and multi-turn intents (not part of the 40)

| Measure | Result |
|---|---|
| Task success | 7 of 8 (88%) |
| Constraint violations | 0 |
| Average tool calls per intent | 4.4 |
| First activity, p50 / p95 | 835 / 1906 ms |
| First word of the answer, p50 / p95 | 2893 / 5593 ms |
| Whole reply with the model, p50 / p95 | 3488 / 6117 ms |
| "Yes" answered by code, p50 / p95 | 148 / 153 ms |
| Cost per intent | $0.00083 |
| Requests retried after an error | 4 |

## Failures

- **20** "a dessert under 150": max_total: no order summary within ₹150; no_allergen: no dish was ever chosen
- **34** "a dessert under 150": max_total: no order summary within ₹150; no_allergen: no dish was ever chosen
- **M3** "one kadai paneer / swap it for something less spicy from the same place": cart_quantity: 0, expected 1; less_spicy: the replacement is not milder
