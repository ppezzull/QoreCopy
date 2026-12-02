// The eight Brain rules with one plain sentence each, and the five lab attacks.
// Numbers come from docs/internal/02-architettura.md and 04-test.md.

export const RULES: { n: number; name: string; why: string }[] = [
  { n: 1, name: "Trader on the list", why: "Only traders you chose get copied; a stopped pair is skipped." },
  { n: 2, name: "Pool allowed", why: "Only pools 2, 4, 6 and 7, and only swaps with QOR on one side." },
  { n: 3, name: "60 second pacing", why: "One copy per minute per trader by default, so a burst cannot drain the budget." },
  { n: 4, name: "Swap not too big", why: "A swap over 1% of the pool reserve is skipped; we move before the chain's 5% cap." },
  { n: 5, name: "Token in stock", why: "Your wallet must hold the input token, or the swap would just fail." },
  { n: 6, name: "Daily budget", why: "Copy size plus fee must fit inside the daily budget, 30 QOR by default." },
  { n: 7, name: "Quote sane", why: "The quote must return output above zero and impact under 2% by default." },
  { n: 8, name: "Minimum out set", why: "Min out is the quote minus a tolerance, 1% by default; without a fresh quote there is no copy." },
];

export function ruleSentence(n: number | null | undefined): string {
  const rule = RULES.find((r) => r.n === n);
  return rule ? rule.name : "Unknown rule";
}

export const ATTACKS: { id: string; title: string; what: string; expected: string; stoppedBy: string }[] = [
  {
    id: "attack-1",
    title: "Swap on another pool",
    what: "The trader swaps 1 fUSD for fETH on pool 3.",
    expected: "No copy is sent.",
    stoppedBy: "Brain rule 2. Copies follow pools 2, 4, 6 and 7 only.",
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
    what: "The trader fires twenty swaps in a row.",
    expected: "At most one copy per 60 second cooldown.",
    stoppedBy: "Brain rule 3, the 60 second pacing.",
  },
  {
    id: "attack-4",
    title: "Empty budget",
    what: "The follower's daily budget is set to exactly one copy, then the trader swaps twice.",
    expected: "The first swap is copied, the second is skipped.",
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
