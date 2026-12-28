# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

A signed-in person ordering food in an Indian city, usually on a phone or laptop, often typing or speaking in English, Hindi or Hinglish. Reviewers of India AI Open Round 2 try the product in a browser for a short session.

## Product Purpose

Twiggy Genie lets a person order food by talking to Genie, a chat agent. Genie finds dishes, builds the cart and tracks the order. Success is a correct order placed in a few turns, and never an order the person did not confirm.

## Positioning

Safety rules run in code, not in the prompt: allergen and diet blocks, a one-time confirmation tied to the exact cart, and a second confirmation above ₹2,000 or the user's budget. The same service layer serves the web app, REST and a remote MCP server.

## Operating Context

Chat with Genie on the home page, with a live cart and live order tracking beside it. Voice input and spoken replies. Settings hold diet, allergens, city, budget and address. The connect page issues tokens for MCP clients.

## Capabilities and Constraints

- Catalogue: 120 restaurants and 3,000 dishes, with name, price, rating, spice level, veg type and allergens. There are no dish or restaurant photographs.
- Genie replies stream; a plain "yes" or a confirm button is answered by code without the model.
- Voice uses the browser's speech recognition and speech synthesis; support varies by browser.
- Next.js App Router, Tailwind 4. All features and flows stay as they are.

## Brand Commitments

- Names: Twiggy (the product), Genie (the assistant).
- Light theme (owner's decision, 28 Dec 2026).
- A typeface that renders Hindi well.
- Owner's direction for the interface: take cues from real food-ordering apps, favour icons and small details over text, buttons that shrink when pressed, notification dots.

## Evidence on Hand

The catalogue data in `data/`. Eval results in `evals/results/`. No photography, no logo artwork, no customer quotes: none may be invented.

## Product Principles

1. Nothing is ordered without the person's confirmation.
2. Say what was not found, then offer what exists.
3. The cart and the order are always visible and current.
4. Works in English, Hindi and Hinglish, typed or spoken.
