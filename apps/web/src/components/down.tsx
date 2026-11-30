// Calm state for when the daemon is unreachable or slow.
export function Down({ what }: { what: string }) {
  return (
    <div className="panel p-6 border-rust/50">
      <p className="font-display text-lg text-rust">Daemon not connected</p>
      <p className="text-fog mt-1 max-w-prose">
        {what} could not be read from the daemon. Start it on 127.0.0.1:8787 and reload this page.
      </p>
    </div>
  );
}
