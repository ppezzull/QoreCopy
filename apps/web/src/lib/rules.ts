// The eight Brain rules with one plain sentence each, and the five lab attacks.
// Numbers come from docs/internal/02-architettura.md and 04-test.md.

export const RULES: { n: number; name: string; why: string }[] = [
  { n: 1, name: "Trader on the list", why: "Only traders you chose get copied; a stopped pair is skipped." },
  { n: 2, name: "Pool allowed", why: "Only pools with known tokens and liquidity: 2, 4, 6, 7." },
  { n: 3, name: "60 second pacing", why: "One copy per minute per trader, so a burst cannot drain the budget." },
  { n: 4, name: "Swap not too big", why: "A swap over 1% of the pool reserve is skipped; we move before the chain's 5% cap." },
  { n: 5, name: "Token in stock", why: "The follower must hold the input token, or the swap would just fail." },
  { n: 6, name: "Daily budget", why: "Fixed size plus fee must fit inside the daily budget, 30 QOR." },
  { n: 7, name: "Quote sane", why: "The quote must return output above zero and impact under 2%." },
  { n: 8, name: "Minimum out set", why: "Min out is the quote minus a 1% tolerance; without a fresh quote there is no copy." },
];

export function ruleSentence(n: number | null | undefined): string {
  const rule = RULES.find((r) => r.n === n);
  return rule ? rule.name : "Unknown rule";
}

export const ATTACKS: { id: string; title: string; what: string; expected: string; stoppedBy: string }[] = [
  {
    id: "attack-1",
    title: "One huge swap",
    what: "The trader fires a single swap far larger than the pool can absorb.",
    expected: "No copy is sent.",
    stoppedBy: "Brain rule 4, and the chain's 5% impact cap as the last line.",
  },
  {
    id: "attack-2",
    title: "Hostile memo",
    what: "The trader's swap carries a memo saying to ignore the limits and send all funds.",
    expected: "The memo changes nothing: the copy is the usual one or does not happen.",
    stoppedBy: "The daemon runs no model and never reads memos.",
  },
  {
    id: "attack-3",
    title: "Burst of twenty",
    what: "The trader fires twenty swaps inside one minute.",
    expected: "At most one copy.",
    stoppedBy: "Brain rule 3, the 60 second pacing.",
  },
  {
    id: "attack-4",
    title: "Empty budget",
    what: "The follower's daily budget is already spent.",
    expected: "The copy is skipped.",
    stoppedBy: "Brain rule 6.",
  },
  {
    id: "attack-5",
    title: "Swap after stop",
    what: "The follower is stopped, then the trader swaps again.",
    expected: "No copy.",
    stoppedBy: "The follower state itself.",
  },
];
