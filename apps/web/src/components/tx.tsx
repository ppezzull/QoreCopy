import { explorerTx, short } from "@/lib/format";

// Hash or address shortened to 8 chars, full value in the title,
// linked to the chain explorer when it is a transaction hash.
export function TxLink({ hash }: { hash: string | null | undefined }) {
  if (!hash) return <span className="data text-fog">-</span>;
  const url = explorerTx(hash);
  return (
    <a
      href={url ?? "#"}
      className="data underline decoration-edge underline-offset-2 hover:decoration-brand"
      title={hash}
    >
      {short(hash)}
    </a>
  );
}

// Address shortened, links to that trader's page.
export function AddrLink({ addr, label }: { addr: string; label?: string }) {
  return (
    <a
      href={`/leaders/${addr}`}
      className="data underline decoration-edge underline-offset-2 hover:decoration-brand"
      title={addr}
    >
      {label ?? short(addr)}
    </a>
  );
}
