// Display helpers: token amounts from base units, grouped numbers,
// relative times, explorer links. Defensive on purpose: missing or
// malformed data must render as a dash, never throw.

// Decimals per token on qorechain-diana, read from the token contracts (docs/internal/07-riferimenti.md).
export const DECIMALS: Record<string, number> = {
  QOR: 6,
  fUSD: 6,
  fBTC: 8,
  QWAKK: 6,
  QCAT: 6,
  fETH: 18,
};

export function decimalsOf(denom: string): number {
  return DECIMALS[denom] ?? 6;
}

function group(intPart: string): string {
  return intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

// Base units to a readable amount with the right decimals.
// "5000000" QOR -> "5", "1234567" QOR -> "1.234567", 1e18 fETH -> "1".
export function fmtAmount(
  amount: string | number | null | undefined,
  denom: string | null | undefined,
): string {
  if (amount === null || amount === undefined || amount === "") return "-";
  const raw = String(amount).trim();
  const dec = decimalsOf(denom ?? "");
  const neg = raw.startsWith("-");
  const digits = neg ? raw.slice(1) : raw;
  if (!/^\d+$/.test(digits)) return raw;
  const padded = digits.padStart(dec + 1, "0");
  const intPart = group(padded.slice(0, padded.length - dec));
  // Keep at most 6 fraction digits so fETH values stay readable; below 1, keep
  // 3 significant digits so dust like 0.00000007 fETH does not read as 0.000000.
  const full = padded.slice(padded.length - dec).replace(/0+$/, "");
  const firstSig = full.search(/[1-9]/);
  const keep = intPart === "0" && firstSig >= 6 ? firstSig + 3 : 6;
  const frac = full.slice(0, keep).replace(/0+$/, "");
  return `${neg ? "-" : ""}${intPart}${frac ? "." + frac : ""}`;
}

export function fmtNum(n: number | null | undefined): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return "-";
  return group(String(n));
}

// Lag cost in basis points: positive means we paid more than the trader.
export function fmtBps(bps: number | null | undefined): string {
  if (bps === null || bps === undefined || !Number.isFinite(bps)) return "-";
  const rounded = Math.round(bps * 10) / 10;
  return `${rounded > 0 ? "+" : ""}${rounded} bps`;
}

// Relative time from an ISO timestamp, or from minutes-ago values.
export function fmtAgo(iso: string | null | undefined): string {
  if (!iso) return "-";
  const then = Date.parse(iso);
  if (Number.isNaN(then)) return "-";
  const s = Math.max(0, Math.round((Date.now() - then) / 1000));
  if (s < 60) return "just now";
  const m = Math.round(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  if (h < 48) return `${h}h ago`;
  return `${Math.round(h / 24)}d ago`;
}

export function fmtMinAgo(min: number | null | undefined): string {
  if (min === null || min === undefined || !Number.isFinite(min)) return "-";
  if (min < 60) return `${Math.round(min)}m ago`;
  const h = min / 60;
  if (h < 48) return `${Math.round(h)}h ago`;
  return `${Math.round(h / 24)}d ago`;
}

// uqor (micro QOR) amounts from followers to readable QOR.
export function fmtUqor(amount: string | number | null | undefined): string {
  return fmtAmount(amount, "QOR");
}

export function short(value: string | null | undefined, n = 8): string {
  if (!value) return "-";
  return value.slice(0, n);
}

export function explorerTx(hash: string | null | undefined): string | null {
  return hash ? `https://dashboard.qorechain.io/explorer/tx/${hash}` : null;
}
