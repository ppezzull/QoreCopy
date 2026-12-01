import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import Link from "next/link";
import { Suspense } from "react";
import { Account } from "@/components/account";
import { HealthPill } from "@/components/live";
import { Nav } from "@/components/nav";
import { browserApi } from "@/lib/api";
import "./globals.css";

// Both are SIL OFL 1.1 and self-hosted by next/font: no request to Google at runtime.
// Geist for headlines and text (one family, two roles), Geist Mono for numbers, hashes and labels.
const heading = Geist({ subsets: ["latin"], variable: "--font-heading" });
const body = Geist({ subsets: ["latin"], variable: "--font-body" });
const code = Geist_Mono({ subsets: ["latin"], variable: "--font-code" });

// Applies a saved "motion off" choice before the first paint, on every page.
const MOTION_SCRIPT = `try{if(localStorage.getItem("qorecopy:motion")==="off")document.documentElement.dataset.motion="off"}catch(e){}`;

export const metadata: Metadata = {
  title: { default: "qorecopy", template: "%s · qorecopy" },
  description:
    "Copy trading on the native AMM of QoreChain testnet: pick a trader, every swap is copied within your limits, each copy leaves a receipt in the same transaction.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    // suppressHydrationWarning: the script below may set data-motion on <html> before React hydrates.
    <html lang="en" className={`${heading.variable} ${body.variable} ${code.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: MOTION_SCRIPT }} />
      </head>
      <body className="min-h-screen flex flex-col">
        <p className="announce">
          Testnet only, on qorechain-diana.{" "}
          <Link href="/how" className="underline underline-offset-2">
            See how a copy works
          </Link>
        </p>
        {/* The nav floats in its own box, over whatever the page puts under it. */}
        <header className="sticky top-0 z-20 h-[72px] bg-linear-to-b from-ink to-transparent px-4 py-3">
          <div className="nav-box mx-auto flex h-full max-w-3xl items-center gap-4 pr-1.5 pl-3.5">
            <Link href="/" className="font-display flex items-center gap-2 text-xl leading-none text-white" aria-label="qorecopy home">
              <span aria-hidden="true" className="grid size-6 place-items-center rounded-[4px] bg-brand text-sm">
                q
              </span>
              QoreCopy
            </Link>
            <div className="ml-auto hidden md:block">
              <Nav />
            </div>
            <div className="ml-auto flex items-center gap-2 md:ml-0">
              <HealthPill api={browserApi()} />
              <Suspense fallback={null}>
                <Account />
              </Suspense>
            </div>
          </div>
        </header>
        <main className="mx-auto w-full max-w-7xl flex-1 px-4 pt-6 pb-28 md:pb-16">{children}</main>
        <footer className="hidden md:block">
          <div aria-hidden="true" className="rule !my-0">
            <span />
            <span />
          </div>
          <div className="mx-auto flex max-w-7xl flex-wrap justify-between gap-2 px-4 py-5 text-xs text-fog">
            <span>Testnet qorechain-diana. Every hash links to the chain explorer.</span>
            <span>Built on QoreChain</span>
          </div>
        </footer>
        {/* Phone: bottom tab bar. */}
        <div className="md:hidden fixed inset-x-0 bottom-0 z-20 border-t border-edge bg-ink px-3 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
          <Nav bar />
        </div>
      </body>
    </html>
  );
}
