// Data panels that fill a page: stat tiles and coloured bar lists. Every number comes from the
// daemon API; a zero is shown as a zero, never hidden.
import { CountUp } from "@/components/count-up";
import { RULES } from "@/lib/rules";
import type { Copy } from "@/lib/types";

// One blue scale: bars are told apart by their labels, not by hue.
const COLORS = ["var(--color-brand)", "var(--color-chalk)", "var(--color-lilac)", "var(--color-epic)", "var(--color-fog)"];

export function StatTile({
  label,
  value,
  decimals = 0,
  suffix = "",
  tone = "text-chalk",
}: {
  label: string;
  value: number;
  decimals?: number;
  suffix?: string;
  tone?: string;
}) {
  return (
    <div className="glass lift rounded-2xl px-4 py-3">
      <p className={`font-display text-2xl font-bold ${tone}`}>
        <CountUp value={value} decimals={decimals} />
        {suffix}
      </p>
      <p className="label mt-1 !text-fog">{label}</p>
    </div>
  );
}

export type BarRow = { label: string; sub?: string; value: number };

export function Bars({ rows }: { rows: BarRow[] }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <ul className="space-y-3">
      {rows.map((r, i) => (
        <li key={r.label}>
          <div className="flex items-baseline justify-between gap-3 text-sm">
            <span className="min-w-0 truncate font-semibold">
              {r.label}
              {r.sub && <span className="font-normal text-fog"> · {r.sub}</span>}
            </span>
            <span className="data font-semibold">
              <CountUp value={r.value} />
            </span>
          </div>
          <div className="mt-1 h-2.5 overflow-hidden rounded-[2px] bg-raise">
            <div
              className="barfill h-full"
              style={{ width: `${(r.value / max) * 100}%`, background: COLORS[i % COLORS.length], animationDelay: `${0.2 + i * 0.08}s` }}
            />
          </div>
        </li>
      ))}
    </ul>
  );
}

// How many of the given trader swaps each rule stopped.
export function ruleRows(copies: Copy[]): BarRow[] {
  return RULES.map((r) => ({
    label: `Rule ${r.n}`,
    sub: r.name,
    value: copies.filter((c) => c.status === "skipped" && c.rule === r.n).length,
  }));
}

export function Panel({ title, note, children }: { title: string; note?: string; children: React.ReactNode }) {
  return (
    <section className="glass rounded-3xl p-5">
      <h2 className="font-display text-xl font-bold">{title}</h2>
      {note && <p className="mt-0.5 mb-4 text-sm text-fog">{note}</p>}
      {children}
    </section>
  );
}
