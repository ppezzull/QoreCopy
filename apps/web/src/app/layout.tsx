import type { Metadata } from "next";
import { Geist_Mono, Outfit } from "next/font/google";
import Link from "next/link";
import { Suspense } from "react";
import { Account } from "@/components/account";
import { HealthPill } from "@/components/live";
import { Nav } from "@/components/nav";
import { Ticker } from "@/components/ticker";
import { browserApi } from "@/lib/api";
import "./globals.css";

const outfit = Outfit({ subsets: ["latin"], variable: "--font-geist" });
const geistMono = Geist_Mono({ subsets: ["latin"], variable: "--font-geist-mono" });

export const metadata: Metadata = {
  title: { default: "qorecopy", template: "%s · qorecopy" },
  description:
    "Copy trading on the native AMM of QoreChain testnet: pick a trader, every swap is copied within your limits, each copy leaves a receipt in the same transaction.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${outfit.variable} ${geistMono.variable}`}>
      <body className="min-h-screen flex flex-col">
        <header className="sticky top-0 z-20 border-b border-edge bg-ink/85 backdrop-blur">
          <div className="mx-auto max-w-7xl px-4 py-3 flex items-center gap-6">
            <Link href="/" className="font-display text-[28px] font-bold leading-none tracking-tight qgrad-text" aria-label="qorecopy home">
              qorecopy
            </Link>
            <div className="hidden md:block">
              <Nav />
            </div>
            <div className="ml-auto flex items-center gap-3">
              <HealthPill api={browserApi()} />
              <Suspense fallback={null}>
                <Account />
              </Suspense>
            </div>
          </div>
        </header>
        {/* Streamed in: a slow daemon must not hold the page back. */}
        <Suspense fallback={null}>
          <Ticker />
        </Suspense>
        <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 pb-28 md:pb-8">{children}</main>
        <footer className="hidden md:block border-t border-edge">
          <div className="mx-auto max-w-7xl px-4 py-4 text-xs text-fog flex flex-wrap justify-between gap-2">
            <span>Testnet qorechain-diana. Every hash links to the chain explorer.</span>
            <span>Built on QoreChain</span>
          </div>
        </footer>
        {/* Phone: bottom tab bar, like the FOMO app. */}
        <div className="md:hidden fixed inset-x-0 bottom-0 z-20 border-t border-edge bg-ink/90 backdrop-blur px-3 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
          <Nav bar />
        </div>
      </body>
    </html>
  );
}
