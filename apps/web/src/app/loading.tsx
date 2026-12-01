// While a page reads its data from the daemon: the header and its wallet skeleton paint at once, and the page
// area shows the shape of what is coming (header panel, figures, a table) instead of a blank screen.
export default function Loading() {
  return (
    <div role="status" aria-label="Loading" className="space-y-4">
      <div className="skeleton h-[260px] rounded-[10px] md:h-[300px]" />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="skeleton h-[78px] rounded-[10px]" />
        ))}
      </div>
      <div className="skeleton h-[420px] rounded-[10px]" />
    </div>
  );
}
