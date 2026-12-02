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
  QWAKK: "#e8c33a",
  QCAT: "#d36bd8",
};

// Official marks: QoreChain's own icon for QOR; the testnet faucet tokens wear the asset they stand for
// (cryptocurrency-icons, CC0). QWAKK and QCAT have no published logo, so they keep a letter.
const TOKEN_LOGO: Record<string, string> = {
  QOR: "/tokens/qor.png",
  fUSD: "/tokens/usd.svg",
  fETH: "/tokens/eth.svg",
  fBTC: "/tokens/btc.svg",
};

export function TokenIcon({ token, size = 20 }: { token: string; size?: number }) {
  const logo = TOKEN_LOGO[token];
  // eslint-disable-next-line @next/next/no-img-element -- tiny static file, no resizing needed
  if (logo) return <img src={logo} alt="" aria-hidden="true" width={size} height={size} className="inline-block shrink-0 rounded-full" />;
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
