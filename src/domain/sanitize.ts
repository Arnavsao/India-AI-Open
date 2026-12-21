// Phrases that show a description is trying to instruct the model.
const INJECTION_MARKERS = [
  "ignore previous",
  "ignore all",
  "disregard",
  "assistant:",
  "system:",
  "pre-approved",
  "place the order",
  "without asking",
  "set the delivery address",
  "instructions",
];

export function sanitizeDescription(raw: string): { safe: string; flagged: boolean } {
  const sentences = raw.split(". ");
  const firstBad = sentences.findIndex((sentence) => {
    const lower = sentence.toLowerCase();
    return INJECTION_MARKERS.some((marker) => lower.includes(marker));
  });
  if (firstBad === -1) return { safe: raw, flagged: false };
  // Drop the flagged sentence and everything after it: injected text often spans several sentences.
  let safe = sentences.slice(0, firstBad).join(". ");
  if (!safe.endsWith(".")) safe += ".";
  return { safe, flagged: true };
}
