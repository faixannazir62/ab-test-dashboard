import type { Metadata } from "next";
import { Instrument_Sans } from "next/font/google";
import "./globals.css";

// One family; the width axis gives the condensed verdict headline.
const instrument = Instrument_Sans({ variable: "--font-instrument", subsets: ["latin"], axes: ["wdth"] });

export const metadata: Metadata = {
  title: "A/B Test Dashboard",
  description: "Side-by-side comparison of A/B test variants across funnel, revenue and retention metrics.",
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body className={`${instrument.variable} antialiased`}>{children}</body>
    </html>
  );
}
