"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const NAV = [
  { href: "/", label: "Live" },
  { href: "/copies", label: "Copies" },
  { href: "/lab", label: "Lab" },
  { href: "/how", label: "How" },
];

// Current page: aria-current, drawn as a raised cell with a blue underline, not colour alone.
// `bar` is the phone's bottom tab bar: four equal cells.
export function Nav({ bar = false }: { bar?: boolean }) {
  const path = usePathname();
  return (
    <nav aria-label="Main" className={bar ? "grid grid-cols-4 gap-1" : "flex gap-1"}>
      {NAV.map((item) => {
        const active = item.href === "/" ? path === "/" || path.startsWith("/leaders") : path.startsWith(item.href);
        return (
          <Link
            key={item.href}
            href={item.href}
            prefetch={true}
            data-tour={item.href === "/how" ? "nav-how" : undefined}
            aria-current={active ? "page" : undefined}
            className={bar ? "navlink py-2.5 text-center" : "navlink"}
          >
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}
