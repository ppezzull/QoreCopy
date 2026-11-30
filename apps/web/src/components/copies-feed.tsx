"use client";

import { useMemo, useState } from "react";
import { TxLink } from "@/components/tx";
import { useHealthStream } from "@/components/live";
import { fmtAgo, fmtAmount, fmtBps } from "@/lib/format";
import { ruleSentence } from "@/lib/rules";
import type { Copy } from "@/lib/types";

const STATUS_TONE: Record<Copy["status"], string> = {
  copied: "text-mint",
  skipped: "text-rust",
  failed: "text-blood",
};

function StatusBadge({ copy }: { copy: Copy }) {
  return (
    <span className={`badge ${STATUS_TONE[copy.status]}`} title={`status: ${copy.status}`}>
      {copy.status}
    </span>
  );
}

export function CopyRow({ copy, traders }: { copy: Copy; traders: Record<string, string> }) {
  const trader = traders[copy.followerId];
  return (
    <>
      <td>
        {trader ? (
          <a href={`/leaders/${trader}`} className="data underline decoration-edge underline-offset-2 hover:decoration-gold" title={trader}>
            {trader.slice(0, 8)}
          </a>
        ) : (
          <span className="data" title={copy.followerId}>
            {copy.followerId.slice(0, 8)}
          </span>
        )}
      </td>
      <td className="data">{copy.poolId}</td>
      <td className="data">
        {fmtAmount(copy.amountIn, copy.tokenIn)} {copy.tokenIn} &gt; {fmtAmount(copy.amountOut, copy.tokenOut)}{" "}
        {copy.tokenOut}
      </td>
      <td>
        <StatusBadge copy={copy} />
      </td>
      <td className="data">
        {copy.status === "copied" ? `${fmtAmount(copy.copyAmountIn, copy.tokenIn)} ${copy.tokenIn}` : "-"}
      </td>
      <td className="data">{copy.status === "copied" ? fmtBps(copy.lagBps) : "-"}</td>
      <td>{copy.status === "skipped" ? `Rule ${copy.rule ?? "?"}: ${ruleSentence(copy.rule)}` : <TxLink hash={copy.txHash} />}</td>
      <td className="text-fog text-sm" title={copy.reason ?? undefined}>
        {copy.status === "copied" && copy.receiptNote ? (
          <span className="receipt">{copy.receiptNote}</span>
        ) : (
          copy.reason ?? "-"
        )}
      </td>
      <td className="data text-fog text-sm">{fmtAgo(copy.at)}</td>
    </>
  );
}

// Live feed of copies: server-rendered list, then SSE events prepend new rows.
export function CopiesFeed({
  initial,
  traders,
  api,
  compact = false,
}: {
  initial: Copy[];
  traders: Record<string, string>;
  api: string;
  compact?: boolean;
}) {
  const [copies, setCopies] = useState<Copy[]>(initial);
  const onCopyEvent = useMemo(
    () => (_event: string, data: string) => {
      try {
        const copy = JSON.parse(data) as Copy;
        setCopies((prev) => [copy, ...prev.filter((c) => c.id !== copy.id)].slice(0, 50));
      } catch {
        /* ignore malformed frames */
      }
    },
    [],
  );
  const { connected } = useHealthStream(api, onCopyEvent);

  if (copies.length === 0) {
    return (
      <p className="text-fog py-6">
        No copies yet. When a followed trader swaps, the copy lands here with its receipt.
      </p>
    );
  }

  return (
    <div>
      <p className="text-sm mb-2" role="status">
        {connected ? (
          <span className="text-mint">live, updating as the chain confirms</span>
        ) : (
          <span className="text-rust">stream interrupted, showing the last known copies</span>
        )}
      </p>
      <div aria-live="polite">
        <table className="tables w-full">
          <thead>
            <tr>
              <th scope="col">Trader</th>
              <th scope="col">Pool</th>
              <th scope="col">Trader swap</th>
              <th scope="col">Status</th>
              <th scope="col">Copy size</th>
              <th scope="col">Lag cost</th>
              <th scope="col">Our tx</th>
              <th scope="col">Receipt or reason</th>
              {!compact && <th scope="col">When</th>}
            </tr>
          </thead>
          <tbody>
            {copies.slice(0, compact ? 8 : 50).map((copy) => (
              <tr key={copy.id}>
                <CopyRow copy={copy} traders={traders} />
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
