import type { Metadata } from "next";
import Link from "next/link";
import { HealthPill } from "@/components/live";
import { apiBase } from "@/lib/api";
import "./globals.css";

export const metadata: Metadata = {
  title: "QoreCopy",
  description:
    "Copy trading on the native AMM of QoreChain testnet: pick a trader, every swap is copied within your limits, each copy leaves a receipt in the same transaction.",
};

const NAV = [
  { href: "/", label: "Live" },
  { href: "/copies", label: "Copies" },
  { href: "/lab", label: "Lab" },
  { href: "/how", label: "How" },
];

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen flex flex-col">
        <header className="border-b border-edge">
          <div className="mx-auto max-w-6xl px-4 py-3 flex items-center gap-6">
            <Link href="/" className="font-display text-lg tracking-wide">
              Qore<span className="text-gold">Copy</span>
            </Link>
            <nav aria-label="Main" className="flex gap-4 text-sm">
              {NAV.map((item) => (
                <Link
                  key={item.href}
                  href={item.href}
                  className="text-fog hover:text-chalk transition-colors"
                >
                  {item.label}
                </Link>
              ))}
            </nav>
            <div className="ml-auto">
              <HealthPill api={apiBase()} />
            </div>
          </div>
        </header>
        <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8">{children}</main>
        <footer className="border-t border-edge">
          <div className="mx-auto max-w-6xl px-4 py-4 text-sm text-fog">
            Testnet qorechain-diana. Every hash links to the chain explorer.
          </div>
        </footer>
      </body>
    </html>
  );
}
