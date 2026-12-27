// One small set of line icons, all 20 by 20 with the same stroke.
const PATHS = {
  send: "M4 10h12M11 5l5 5-5 5",
  mic: "M10 3a2.5 2.5 0 0 1 2.5 2.5v4a2.5 2.5 0 0 1-5 0v-4A2.5 2.5 0 0 1 10 3ZM5 9.5a5 5 0 0 0 10 0M10 14.5V17",
  stop: "M6 6h8v8H6z",
  plus: "M10 5v10M5 10h10",
  minus: "M5 10h10",
  check: "M4.5 10.5l3.5 3.5 7.5-8",
  cross: "M5.5 5.5l9 9M14.5 5.5l-9 9",
  cart: "M3 4h2l1.8 8.5h8L16.5 7H6M8 16.2h.01M14 16.2h.01",
  leaf: "M4 16C4 8 9 4 16 4c0 7-4 12-12 12Zm0 0c2-4 5-6.500 8-8",
} as const;

export function Icon({ name, className = "size-5" }: { name: keyof typeof PATHS; className?: string }) {
  return (
    <svg viewBox="0 0 20 20" className={`shrink-0 ${className}`} fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={PATHS[name]} />
    </svg>
  );
}
