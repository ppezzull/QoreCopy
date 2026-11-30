// Shapes of the daemon HTTP API. All big integers arrive as decimal strings.

export type Health = {
  blockHeight: number;
  watching: "live" | "polling" | "down";
  level: "A" | "B";
};

export type Leader = {
  addr: string;
  n: number;
  volQOR: number;
  inQOR: number;
  roundtrips: number;
  liq: number;
  createdPools: number;
  pools: Record<string, number>;
  pairs: Record<string, number>;
  lastSwapMinAgo: number | null;
  spanDays: number | null;
  swapsPerDay: number | null;
  lastTx: string | null;
  followed: boolean;
};

export type Swap = {
  txHash: string;
  height: string;
  msgIndex: number;
  poolId: string;
  sender: string;
  denomIn: string;
  denomOut: string;
  amountIn: string;
  amountOut: string;
  feeBps: number | null;
  tokenIn?: string | null;
  tokenOut?: string | null;
};

export type Follower = {
  /** The trader's address: a trader is followed at most once. */
  id: string;
  trader: string;
  /** The mirror account's name, for example "follower-1"; `account` is its address. */
  mirror: string;
  account: string;
  level: "A" | "B";
  stopped: boolean;
  budgetDailyUqor: string;
  spentTodayUqor: string;
  remainingTodayUqor: string;
  copies: number;
  skipped: number;
  lastCopyAt: string | null;
};

export type CopyStatus = "copied" | "skipped" | "failed";

export type Copy = {
  id: string;
  followerId: string;
  traderTxHash: string;
  poolId: string;
  tokenIn: string;
  tokenOut: string;
  amountIn: string;
  amountOut: string;
  copyAmountIn: string | null;
  minOut: string | null;
  copyAmountOut: string | null;
  lagBps: number | null;
  status: CopyStatus;
  rule: number | null;
  reason: string | null;
  txHash: string | null;
  receiptNote: string | null;
  at: string;
};

export type LabOutcome = "pending" | "as-expected" | "unexpected";

export type LabRun = {
  id: string;
  attack: number;
  outcome: LabOutcome;
  txHashes: string[];
  evidence: string | null;
  at: string | null;
};
