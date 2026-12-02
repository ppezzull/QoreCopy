import type { Metadata } from "next";
import { Figtree, Geist_Mono } from "next/font/google";
import Link from "next/link";
import { Suspense } from "react";
import { Account } from "@/components/account";
import { Toaster } from "@/components/toast";
import { HealthPill } from "@/components/live";
import { Nav } from "@/components/nav";
import { PicksProvider } from "@/components/avatar";
import { browserApi, getJson } from "@/lib/api";
import type { Picks } from "@/lib/traits";
import "./globals.css";

// Both are SIL OFL 1.1 and self-hosted by next/font: no request to Google at runtime.
// Figtree for headlines and text, the free font closest to FOMO's Aeonik; Geist Mono for hashes and labels.
const heading = Figtree({ subsets: ["latin"], variable: "--font-heading" });
const body = Figtree({ subsets: ["latin"], variable: "--font-body" });
const code = Geist_Mono({ subsets: ["latin"], variable: "--font-code" });

// Applies a saved "motion off" choice before the first paint, on every page.

export const metadata: Metadata = {
  title: { default: "qorecopy", template: "%s · qorecopy" },
  description:
    "Copy trading on the native AMM of QoreChain testnet: pick a trader, every swap is copied within your limits, each copy leaves a receipt in the same transaction.",
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // The pictures wallets picked, for every avatar on the page. Empty when the daemon is down.
  const picks = (await getJson<{ profiles: Picks }>("/profiles"))?.profiles ?? {};
  return (
    // suppressHydrationWarning: browser extensions may add attributes before hydration.
    <html lang="en" className={`${heading.variable} ${body.variable} ${code.variable}`} suppressHydrationWarning>
      <body className="min-h-screen flex flex-col" suppressHydrationWarning>
        <PicksProvider picks={picks}>
        <p className="announce">
          Testnet only, on qorechain-diana.{" "}
          <Link href="/how" className="underline underline-offset-2">
            See how a copy works
          </Link>
        </p>
        {/* Top bar as in a trading app: logo, sections, status and wallet, full width, a hairline under it. */}
        <header className="topbar sticky top-0 z-20 h-14">
          <div className="mx-auto flex h-full max-w-7xl items-center gap-6 px-4">
            <Link href="/" className="font-display flex items-center gap-2 text-[17px] leading-none text-white" aria-label="qorecopy home">
              {/* The mark: two square Qs, the trader in blue behind, your copy in front. Same paths as app/icon.svg. */}
              <svg aria-hidden="true" viewBox="4 4 24 24" className="size-6">
                <path fill="var(--color-brand)" d="M4 4H19V9H16V7H7V16H9V19H4Z" />
                <path fill="currentColor" d="M10 10H25V18H22V13H13V22H18V25H10Z M20 20H28V28H20Z" />
              </svg>
              QoreCopy
            </Link>
            <div className="hidden md:block">
              <Nav />
            </div>
            <div className="ml-auto flex items-center gap-2">
              <HealthPill api={browserApi()} />
              {/* While the server asks the daemon who is signed in: a skeleton the size of the button, not a
                  "Connect QoreX" that flips to the address a moment later. */}
              <Suspense fallback={<span role="status" aria-label="Checking your wallet" className="skeleton block h-9 w-[132px] rounded-lg" />}>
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
            <span className="flex items-center gap-4">
              <span>Built on QoreChain</span>
              <a
                href="https://github.com/ppezzull/QoreCopy"
                target="_blank"
                rel="noreferrer"
                className="flex items-center gap-1.5 transition-colors hover:text-white"
              >
                <svg aria-hidden="true" viewBox="0 0 16 16" className="h-4 w-4" fill="currentColor">
                  <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z" />
                </svg>
                GitHub
              </a>
            </span>
          </div>
        </footer>
        {/* Phone: bottom tab bar. */}
        <div className="md:hidden fixed inset-x-0 bottom-0 z-20 border-t border-edge bg-ink px-3 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
          <Nav bar />
        </div>
        <Toaster />
        </PicksProvider>
      </body>
    </html>
  );
}
