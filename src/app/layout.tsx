import type { Metadata, Viewport } from "next";
import { Hind } from "next/font/google";
import "./globals.css";

// Drawn for Indian interfaces: one family for English, the rupee sign and Hindi.
const hind = Hind({ variable: "--font-hind", subsets: ["latin", "latin-ext", "devanagari"], weight: ["400", "500", "600", "700"] });

export const metadata: Metadata = {
  title: { default: "Twiggy Genie", template: "%s | Twiggy" },
  description: "Tell Genie what you feel like eating. It finds the dish, respects your diet and allergies, and orders only when you say yes.",
};

export const viewport: Viewport = { width: "device-width", initialScale: 1, interactiveWidget: "resizes-content" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${hind.variable} h-full antialiased`}>
      <body className="min-h-full font-sans">{children}</body>
    </html>
  );
}
