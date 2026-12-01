import Link from "next/link";
import { Avatar } from "@/components/avatar";
import { getJson } from "@/lib/api";
import { fmtMinAgo, short } from "@/lib/format";
import type { Leader } from "@/lib/types";

const compact = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });

// A moving strip of the most recently active traders, on every page. Renders nothing when the
// daemon is down. The row is doubled so the loop has no seam; the copy is hidden from readers.
export async function Ticker() {
  const res = await getJson<{ leaders: Leader[] }>("/leaders");
  const recent = [...(res?.leaders ?? [])]
    .filter((l) => l.lastSwapMinAgo !== null)
    .sort((a, b) => (a.lastSwapMinAgo as number) - (b.lastSwapMinAgo as number))
    .slice(0, 14);
  if (recent.length < 8) return null; // fewer would leave a gap in the loop on a wide screen

  const row = (hidden: boolean) => (
    <ul className="flex shrink-0 items-center" aria-hidden={hidden || undefined}>
      {recent.map((l) => (
        <li key={l.addr}>
          <Link href={`/leaders/${l.addr}`} tabIndex={hidden ? -1 : undefined} className="flex items-center gap-2 px-5 py-2 text-sm whitespace-nowrap hover:bg-raise">
            <Avatar addr={l.addr} size={20} />
            <span className="font-semibold">{short(l.addr, 10)}</span>
            <span className="text-aqua">{compact.format(l.volQOR)} QOR</span>
            <span className="text-fog">swapped {fmtMinAgo(l.lastSwapMinAgo)}</span>
          </Link>
        </li>
      ))}
    </ul>
  );

  return (
    <aside aria-label="Recently active traders" className="overflow-hidden border-b border-edge bg-ink/60">
      <div className="marquee">
        {row(false)}
        {row(true)}
      </div>
    </aside>
  );
}
