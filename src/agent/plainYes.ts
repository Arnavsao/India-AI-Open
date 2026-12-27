// The plain ways to say yes that code may act on without a model. The whole message must be one of these:
// "yes but make it two" is not here, so it goes to the model.
const PLAIN_YES = new Set([
  "yes", "y", "yeah", "yep", "yup", "sure", "ok", "okay", "confirm", "confirmed", "go ahead", "do it",
  "place it", "place the order", "place order", "order it", "yes please", "yes confirm", "yes place it",
  "yes place the order", "yes order it", "yes go ahead", "haan", "han", "haan ji", "ji haan", "ji", "theek hai",
  "thik hai", "kar do", "haan kar do", "order kar do", "haan order kar do", "हाँ", "हां", "जी हाँ", "ठीक है",
]);

export function isPlainYes(text: string): boolean {
  // "Yes, place it!" and "yes place it" are the same answer.
  const words = text.toLowerCase().replace(/[.,!।👍]/gu, " ").replace(/\s+/g, " ").trim();
  return PLAIN_YES.has(words);
}
