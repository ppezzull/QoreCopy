// Page header as in a trading app: a small grey label, the title, one line on what the page shows, and the
// page's actions on the right. `art` is a small isometric mark beside the title on wide screens.
export function PageHero({ label, title, art, children }: { label: string; title: React.ReactNode; art?: React.ReactNode; children?: React.ReactNode }) {
  return (
    <section className="rise flex items-end gap-6 pt-2">
      <div className="min-w-0 flex-1">
        <p className="label">{label}</p>
        <h1 className="font-display mt-1 text-3xl leading-tight text-balance text-white md:text-[34px]">{title}</h1>
        {children && <div className="mt-2 flex max-w-2xl flex-col items-start gap-3 text-sm text-fog">{children}</div>}
      </div>
      {art && (
        <div aria-hidden="true" className="hidden w-28 shrink-0 opacity-90 md:block [&_svg]:h-auto [&_svg]:w-full">
          {art}
        </div>
      )}
    </section>
  );
}

// Hairline between sections.
export function Rule() {
  return <div aria-hidden="true" className="rule" />;
}
