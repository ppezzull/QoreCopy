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
  /** Followed by whoever asks: the signed-in user, or a mirror account when nobody is signed in. */
  followed: boolean;
  /** How many accounts copy this trader, all users together. */
  copiers: number;
};

/** A message as a wallet takes it from a page: its type and its protobuf bytes in base64. */
export type WalletMessage = { typeUrl: string; value: string };

/** The signed-in user. */
export type Me = {
  address: string;
  chainId: string;
  /** How many traders this account may follow at a time. */
  limit: number;
  relayer: string | null;
  /** The swap permission the chain holds now: null when there is none or it ran out. */
  permission: { expiresAt: string | null } | null;
  messages: { grant: WalletMessage; revoke: WalletMessage } | null;
  follows: Follower[];
};

export type Swap = {
  txHash: string;
  height: string;
  msgIndex: number;
  poolId: number;
  sender: string;
  denomIn: string;
  denomOut: string;
  amountIn: string;
  amountOut: string;
  feeBps: number | null;
  tokenIn: string;
  tokenOut: string;
};

export type Follower = {
  id: string;
  trader: string;
  /** The mirror account's name when the daemon holds the key; null when a wallet user pays from their own account. */
  mirror: string | null;
  /** The paying account: the user's own wallet, or a mirror account's address. */
  account: string;
  level: "A" | "B";
  stopped: boolean;
  budgetDailyUqor: string;
  spentTodayUqor: string;
  remainingTodayUqor: string;
  /** Null when this trader still uses the daemon default. */
  copySizeUqor: string | null;
  cooldownSeconds: number | null;
  maxImpactBps: number | null;
  slippageToleranceBps: number | null;
  copies: number;
  skipped: number;
  lastCopyAt: string | null;
};

export type CopyStatus = "copied" | "skipped" | "failed";

export type Copy = {
  id: number;
  followerId: string;
  /** The paying account and the trader copied. */
  account: string;
  trader: string;
  traderTxHash: string;
  poolId: number;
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
