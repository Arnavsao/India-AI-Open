# Design

The look of a familiar Indian food-delivery app, in a light theme. Product facts are in `PRODUCT.md`.

## Colour (`src/app/globals.css`)

- **Ground:** warm kitchen-white `--paper`, with white `--card` surfaces and a slightly deeper `--panel` for the cart column.
- **Action:** tandoori orange `--fire`. It appears only on things that can be pressed, and on the user's own chat bubble. White text on it passes 4.5:1.
- **Food meanings:** green `--veg` for the vegetarian mark, the rating pill and order progress; red `--chilli` for the non-vegetarian mark, spice and errors; `--turmeric` for warnings.
- Light only. There is no dark theme.

## Type

Poppins (400 to 700) for English, the rupee sign and Hindi. One family, fixed sizes, tabular numerals for prices and minutes.

## Shape and depth

Cards have 16px corners and the soft `--lift` shadow. Buttons and chips are fully round. The composer and floating bars use `--lift-high`.

## Components

- `.btn`, `.btn-main`, `.btn-quiet`: text buttons. `.icon-btn`: a round button with only an icon; its name is in `aria-label` and `.tip` shows it on hover.
- `.dot` and `.badge`: the pulsing dot for "something is live" and the count on the cart.
- `VegMark`, `CuisineTile`, `Star`, `Mark`, `Icon` in `src/app/_ui/icons.tsx`: all drawn for this app, one stroke weight. Cuisine tiles stand where photographs would be, because the catalogue has none.
- Dish card, bill-style order summary and the route-style order tracker in `Message.tsx` and `OrderTracker.tsx`.

## Motion

- Every button shrinks to 93% while pressed and springs back (`.press`, built into `.btn` and `.icon-btn`).
- New messages rise in (`animate-rise`); counts pop (`animate-pop`); live things pulse a ring (`animate-ring`).
- All of it stops under `prefers-reduced-motion`.
