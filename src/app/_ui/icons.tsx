// One set of line icons, all 20 by 20 with the same stroke, drawn for this app.
const PATHS = {
  send: "M10 16V4M5 9l5-5 5 5",
  mic: "M10 3a2.5 2.5 0 0 1 2.5 2.5v4a2.5 2.5 0 0 1-5 0v-4A2.5 2.5 0 0 1 10 3ZM5 9.5a5 5 0 0 0 10 0M10 14.5V17",
  stop: "M6.5 6.5h7v7h-7z",
  plus: "M10 5v10M5 10h10",
  minus: "M5 10h10",
  check: "M4.5 10.5l3.5 3.5 7.5-8",
  cross: "M5.5 5.5l9 9M14.5 5.5l-9 9",
  bag: "M5 7h10l1 10H4L5 7ZM7.5 7V6a2.5 2.5 0 0 1 5 0v1",
  sliders: "M3.5 6h6M13.5 6h3M3.5 14h3M10.5 14h6M11.5 4v4M8.5 12v4",
  plug: "M7.5 3v4M12.5 3v4M5.5 7h9v2.5a4.5 4.5 0 0 1-9 0V7ZM10 14v3",
  logout: "M8 4H4.5v12H8M12 6.5l3.5 3.5-3.5 3.5M15.5 10H8",
  clock: "M10 3.5a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13ZM10 6.5V10l2.5 1.5",
  wave: "M4 8.5v3M7 6v8M10 3.5v13M13 6.5v7M16 8.5v3",
  speaker: "M4 8h2.5L10 5v10l-3.5-3H4V8ZM13 7.5a3.5 3.5 0 0 1 0 5",
  trash: "M4.5 6h11M8 6V4h4v2M6 6l.7 10h6.6L14 6",
  right: "M8 5l5 5-5 5",
  down: "M5 8l5 5 5-5",
  spark: "M9 3l1.6 4.4L15 9l-4.4 1.6L9 15l-1.6-4.4L3 9l4.4-1.6L9 3ZM15.5 13.5v3M14 15h3",
  pin: "M10 17s5-4.5 5-8.5a5 5 0 0 0-10 0C5 12.5 10 17 10 17ZM10 10.5a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z",
  rider: "M5.5 16a2 2 0 1 0 0-4 2 2 0 0 0 0 4ZM15 16a2 2 0 1 0 0-4 2 2 0 0 0 0 4ZM7.5 14H13l-1.5-8H9.5M13 14c0-2.5 1-4 3-4.5M3.5 10H8l1 4",
  pot: "M4 9h12v4a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4V9ZM2.5 9h15M8 6.5c0-1 1-1 1-2M12 6.5c0-1 1-1 1-2",
  receipt: "M5 3h10v14l-2.5-1.5L10 17l-2.5-1.5L5 17V3ZM8 7h4M8 10.5h4",
  pencil: "M4 16l1-4 8.5-8.5 3 3L8 15l-4 1ZM12 5l3 3",
  home: "M3.5 9.5L10 4l6.5 5.5M5.5 8.5V16h9V8.5",
  wallet: "M3.5 6.5h12a1 1 0 0 1 1 1v7a1 1 0 0 1-1 1h-12v-9Zm0 0V5.5a1 1 0 0 1 1-1h9M13 11h.01",
  shield: "M10 3l6 2v4.5c0 3.5-2.5 6-6 7.5-3.5-1.5-6-4-6-7.5V5l6-2ZM7.5 10l2 2 3.5-4",
  alert: "M10 3.5l7 12.5H3l7-12.5ZM10 8.5v3.5M10 14.2h.01",
  chilli: "M15 5c1 6-4 10.5-11.5 10.5C4.5 10 9 5.5 15 5ZM15 5l1.5-2",
} as const;

export type IconName = keyof typeof PATHS;

// 20px unless the class names a size of its own.
export function Icon({ name, className = "" }: { name: IconName; className?: string }) {
  return (
    <svg viewBox="0 0 20 20" className={`shrink-0 ${className.includes("size-") ? "" : "size-5"} ${className}`} fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={PATHS[name]} />
    </svg>
  );
}

export function Star({ className = "size-3.5" }: { className?: string }) {
  return (
    <svg viewBox="0 0 20 20" className={`shrink-0 ${className}`} fill="currentColor" aria-hidden="true">
      <path d="M10 2.8l2.2 4.6 5 .7-3.6 3.5.9 5-4.5-2.4-4.5 2.4.9-5L2.8 8.1l5-.7L10 2.8Z" />
    </svg>
  );
}

// The Twiggy mark: a twig with two leaves, in a rounded orange tile.
export function Mark({ className = "size-9" }: { className?: string }) {
  return (
    <svg viewBox="0 0 36 36" className={`shrink-0 ${className}`} aria-hidden="true">
      <rect width="36" height="36" rx="11" fill="var(--fire)" />
      <path d="M11 27C13 19 17 13 25 9" fill="none" stroke="white" strokeWidth="2.4" strokeLinecap="round" />
      <path d="M15.5 18.5c-4.5.5-6.5-2-6.5-5.5 4 0 6.5 1.5 6.5 5.5ZM20 13.5c.5-4.5 3.5-6 7-5.5 0 3.5-2.5 6-7 5.5Z" fill="white" />
    </svg>
  );
}

// The square marks printed on every food packet in India: green for vegetarian, red for meat, amber for egg.
export function VegMark({ type, className = "size-4" }: { type: string; className?: string }) {
  const meat = type === "nonveg";
  const color = meat ? "var(--chilli)" : type === "egg" ? "oklch(0.68 0.15 75)" : "var(--veg)";
  return (
    <svg viewBox="0 0 16 16" className={`shrink-0 ${className}`} role="img" aria-label={meat ? "Non-vegetarian" : type === "egg" ? "Contains egg" : "Vegetarian"}>
      <rect x="1" y="1" width="14" height="14" rx="3" fill="white" stroke={color} strokeWidth="1.6" />
      {meat ? <path d="M8 4.5l3.8 6.5H4.2L8 4.5Z" fill={color} /> : <circle cx="8" cy="8" r="3.2" fill={color} />}
    </svg>
  );
}

// One drawing per cuisine in the catalogue, standing where a photograph would be.
const CUISINES: Record<string, { d: string; hue: number }> = {
  Biryani: { d: "M5 11h14v3a6 6 0 0 1-6 6h-2a6 6 0 0 1-6-6v-3ZM3.5 11h17M8 8c1.5-2 6.5-2 8 0M12 6V4.5", hue: 60 },
  "South Indian": { d: "M3 15c0-1.5 8-8 17.5-8-1 6.5-9.5 10-17.5 8ZM7.5 14c3-.5 7-2.5 10-5M5 19h9", hue: 95 },
  Chinese: { d: "M4 12h16a8 8 0 0 1-16 0ZM9 20h6M8 9l9-6M11.5 9.5l8.5-4", hue: 25 },
  "Street Food": { d: "M12 4l8 15H4L12 4ZM9 14.5h6M10.5 11h3", hue: 80 },
  Healthy: { d: "M5 19C5 10 11 5 19 5c0 8-5 14-14 14Zm0 0c2.5-5 6-8 10-10", hue: 145 },
  "North Indian": { d: "M4 12h16a8 8 0 0 1-16 0ZM9 20h6M9 9c0-1.5 1.5-1.5 1.5-3M13.5 9c0-1.5 1.5-1.5 1.5-3", hue: 45 },
  Seafood: { d: "M3 12c3-4.5 9-5.5 13-2l4-3v10l-4-3c-4 3.5-10 2.5-13-2ZM8 11.5h.01", hue: 220 },
  Desserts: { d: "M7 11a5 5 0 0 1 10 0ZM6 11h12l-2 9H8l-2-9ZM12 6V4", hue: 350 },
};

export const CUISINE_NAMES = Object.keys(CUISINES);

export function CuisineTile({ cuisine, className = "size-12" }: { cuisine: string; className?: string }) {
  const { d, hue } = CUISINES[cuisine] ?? CUISINES["North Indian"];
  return (
    <span className={`tile grid shrink-0 place-items-center rounded-2xl ${className}`} style={{ "--hue": hue } as React.CSSProperties}>
      <svg viewBox="0 0 24 24" className="size-[58%]" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d={d} />
      </svg>
    </span>
  );
}
