import { CopiesFeed } from "@/components/copies-feed";
import { Down } from "@/components/down";
import { apiBase, getJson } from "@/lib/api";
import type { Copy, Follower } from "@/lib/types";

export const dynamic = "force-dynamic";

export default async function CopiesPage() {
  const [copiesRes, followersRes] = await Promise.all([
    getJson<{ copies: Copy[] }>("/copies"),
    getJson<{ followers: Follower[] }>("/followers"),
  ]);

  const traders: Record<string, string> = {};
  for (const f of followersRes?.followers ?? []) traders[f.id] = f.trader;

  return (
    <div className="space-y-6">
      <header>
        <h1 className="font-display text-2xl">Copies</h1>
        <p className="text-fog text-sm mt-1 max-w-prose">
          Every attempted copy, newest first. A copied row carries our transaction hash and the receipt
          written in that same transaction. A skipped row says which rule stopped it.
        </p>
      </header>
      {copiesRes === null ? (
        <Down what="The copy feed" />
      ) : (
        <CopiesFeed initial={copiesRes.copies} traders={traders} api={apiBase()} />
      )}
    </div>
  );
}
