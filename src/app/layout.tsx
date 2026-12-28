import type { Metadata, Viewport } from "next";
import { Poppins } from "next/font/google";
import "./globals.css";

// One family for English, the rupee sign and Hindi, drawn in India and familiar from Indian apps.
const poppins = Poppins({ variable: "--font-poppins", subsets: ["latin", "latin-ext", "devanagari"], weight: ["400", "500", "600", "700"] });

export const metadata: Metadata = {
  title: { default: "Twiggy Genie", template: "%s | Twiggy" },
  description: "Tell Genie what you feel like eating. It finds the dish, respects your diet and allergies, and orders only when you say yes.",
};

export const viewport: Viewport = { width: "device-width", initialScale: 1, interactiveWidget: "resizes-content", themeColor: "#fbf6ef" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${poppins.variable} h-full antialiased`}>
      <body className="min-h-full font-sans">{children}</body>
    </html>
  );
}
