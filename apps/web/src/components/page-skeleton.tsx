// The shape of a page while it reads its data: a header panel of the page's height, its row of figures,
// and one tall block. Each route's loading.tsx passes its own sizes, measured on the page at 390, 768 and
// 1440 px, so the page does not jump when it lands.
export function PageSkeleton({ hero, stats, cols = stats }: { hero: string; stats: number; cols?: number }) {
  const grid = { 3: "grid-cols-3", 4: "grid-cols-2 md:grid-cols-4", 6: "grid-cols-2 md:grid-cols-3 xl:grid-cols-6" }[cols] ?? "grid-cols-2 md:grid-cols-4";
  return (
    <div role="status" aria-label="Loading" className="space-y-4">
      <div className={`skeleton rounded-[10px] ${hero}`} />
      {stats > 0 && (
        <div className={`grid gap-3 ${grid}`}>
          {Array.from({ length: stats }, (_, i) => (
            // Home's figure row: on phones the first and last cards take the full width, as on the page.
            <div key={i} className={`skeleton h-[78px] rounded-[10px] ${cols === 6 && (i === 0 || i === 5) ? "col-span-2 md:col-span-1" : ""}`} />
          ))}
        </div>
      )}
      <div className="skeleton h-[420px] rounded-[10px]" />
    </div>
  );
}
