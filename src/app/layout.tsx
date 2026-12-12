import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./globals.css";

// System font stacks (CSS variables below) — no build-time Google Fonts fetch,
// which lets cold production builds finish on low-spec machines. Swap back to
// next/font/google fonts locally if desired; vars are named identically.
const geistSans = { variable: "font-geist-sans" };
const geistMono = { variable: "font-geist-mono" };

export const metadata: Metadata = {
  title: "KRONOS-WAVE — UPT · Space-Weather & EM Telecom Operations Console",
  description: "60 FPS mission control: Universal Physical Time, NOAA space weather, LEO SGP4 teleport tracking, QAM DSP link budgets, storm handover orchestration and HLC spectrum ledger.",
  applicationName: "KRONOS-WAVE",
  category: "telecommunications operations",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
