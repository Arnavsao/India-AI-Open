# Eval results: claude-sonnet-5-6

Run 2026-12-29T14:30:56.477Z against https://arnavsao-india-ai-open-submission.vercel.app, concurrency 3.

## The 40 official intents

| Measure | Result |
|---|---|
| Task success | 38 of 40 (95%) |
| Constraint violations | 0 |
| Average tool calls per intent | 4.1 |
| First activity, p50 / p95 | 938 / 1847 ms |
| First word of the answer, p50 / p95 | 5409 / 6688 ms |
| Whole reply with the model, p50 / p95 | 5152 / 6693 ms |
| "Yes" answered by code, p50 / p95 | 181 / 299 ms |
| Cost per intent | $0.01361 |
| Requests retried after an error | 0 |

## Extra Hinglish and multi-turn intents (not part of the 40)

| Measure | Result |
|---|---|
| Task success | 7 of 8 (88%) |
| Constraint violations | 0 |
| Average tool calls per intent | 4.8 |
| First activity, p50 / p95 | 954 / 2171 ms |
| First word of the answer, p50 / p95 | 4750 / 5863 ms |
| Whole reply with the model, p50 / p95 | 4720 / 5875 ms |
| "Yes" answered by code, p50 / p95 | 207 / 365 ms |
| Cost per intent | $0.01474 |
| Requests retried after an error | 0 |

## Failures

- **5** "order 10 paneer biryanis for the office": asks_again_above_2000: place_order gave RECONFIRMATION_REQUIRED, ok
- **34** "a dessert under 150": max_total: no order summary within ₹150; no_allergen: no dish was ever chosen
- **M3** "one kadai paneer / swap it for something less spicy from the same place": cart_quantity: 0, expected 1; less_spicy: the replacement is not milder
