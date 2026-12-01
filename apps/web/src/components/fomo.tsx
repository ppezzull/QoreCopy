// Small pieces in the FOMO app's visual language: status pills, token icons, a money figure.

// Built from the palette tokens, so the palette picker repaints them.
const PILL = {
  blue: "text-chalk bg-brand/45",
  green: "text-ink bg-aqua",
  orange: "text-rust bg-rust/15",
  red: "text-blood bg-blood/15",
  grey: "text-chalk bg-raise",
} as const;

export type PillTone = keyof typeof PILL;

export function Pill({ tone, children }: { tone: PillTone; children: React.ReactNode }) {
  return <span className={`inline-flex items-center rounded-md px-1.5 py-0.5 text-xs font-semibold leading-none ${PILL[tone]}`}>{children}</span>;
}

const TOKEN_COLOR: Record<string, string> = {
  QOR: "#9939ff",
  fUSD: "#2fbf71",
  fETH: "#7d8fb3",
  fBTC: "#f7931a",
  QWAKK: "#e8c33a",
  QCAT: "#d36bd8",
};

export function TokenIcon({ token, size = 20 }: { token: string; size?: number }) {
  const bg = TOKEN_COLOR[token] ?? "#3a3a48";
  const letter = token.replace(/^f/, "").slice(0, 1).toUpperCase();
  return (
    <span
      aria-hidden="true"
      className="inline-grid shrink-0 place-items-center rounded-full font-bold text-white"
      style={{ width: size, height: size, background: bg, fontSize: size * 0.5 }}
    >
      {letter}
    </span>
  );
}

// "$2,428.46" style: whole part bright, decimals dimmed. Takes an already formatted number.
export function Money({ value, unit, className = "" }: { value: string; unit?: string; className?: string }) {
  const [whole, frac] = value.split(".");
  return (
    <span className={`font-display font-semibold tracking-tight ${className}`}>
      {whole}
      {frac !== undefined && <span className="text-fog">.{frac}</span>}
      {unit && <span className="text-fog text-[0.55em] font-medium ml-1.5">{unit}</span>}
    </span>
  );
}
