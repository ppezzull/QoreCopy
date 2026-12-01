// Page header as in a trading app: a small grey label, the title, one line on what the page shows, and the
// page's actions on the right. `art` is kept in the signature for the pages that pass one; the terminal
// header does not draw it.
export function PageHero({ label, title, children }: { label: string; title: React.ReactNode; art?: React.ReactNode; children?: React.ReactNode }) {
  return (
    <section className="rise flex items-end gap-6 pt-2">
      <div className="min-w-0 flex-1">
        <p className="label">{label}</p>
        <h1 className="font-display mt-1 text-3xl leading-tight text-balance text-white md:text-[34px]">{title}</h1>
        {children && <div className="mt-2 flex max-w-2xl flex-col items-start gap-3 text-sm text-fog">{children}</div>}
      </div>
    </section>
  );
}

// Hairline between sections.
export function Rule() {
  return <div aria-hidden="true" className="rule" />;
}
