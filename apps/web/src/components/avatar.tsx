"use client";

// A trader's profile picture, round like the ones on FOMO. The picture the wallet picked, else one of the
// made-up pictures in public/traders drawn from the address, the same on every page.
import { createContext, useContext } from "react";
import { pictureOf, type Picks } from "@/lib/traits";

const PicksContext = createContext<Picks>({});

/** Gives every Avatar below it the pictures wallets picked. The layout reads them once per page. */
export function PicksProvider({ picks, children }: { picks: Picks; children: React.ReactNode }) {
  return <PicksContext.Provider value={picks}>{children}</PicksContext.Provider>;
}

export function Avatar({ addr, size = 32 }: { addr: string; size?: number }) {
  const picks = useContext(PicksContext);
  return (
    // eslint-disable-next-line @next/next/no-img-element -- small static files, no resizing needed
    <img
      src={`/traders/pfp-${picks[addr]?.picture ?? pictureOf(addr)}.jpg`}
      alt=""
      aria-hidden="true"
      width={size}
      height={size}
      loading="lazy"
      decoding="async"
      className="shrink-0 rounded-full bg-raise object-cover"
      style={{ width: size, height: size }}
    />
  );
}
