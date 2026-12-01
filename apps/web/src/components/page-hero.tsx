import { HeroField } from "@/components/hero-field";
import { browserApi } from "@/lib/api";

// Page header as a terminal panel: the label, the title, one line on what the page shows, and beside it
// the page's isometric mark and the live dash sphere, each whole in a box of its own (nothing cropped or
// faded under the text). On phones the two sit in a row under the text.
export function PageHero({ label, title, art, children }: { label: string; title: React.ReactNode; art?: React.ReactNode; children?: React.ReactNode }) {
  return (
    <section className="rise glass flex flex-wrap items-center gap-x-8 gap-y-5 p-5 md:p-8">
      <div className="min-w-0 flex-1 basis-[20rem]">
        <p className="label">{label}</p>
        <h1 className="font-display mt-1 text-3xl leading-tight text-balance text-white md:text-[40px]">{title}</h1>
        {children && <div className="mt-2 flex max-w-2xl flex-col items-start gap-3 text-sm text-fog">{children}</div>}
      </div>
      <div className="flex w-full items-center justify-center gap-4 sm:w-auto">
        {art && <div className="w-[150px] shrink-0 pt-14 pb-6 sm:w-auto [&_svg]:max-sm:w-full">{art}</div>}
        <div className="relative size-[170px] shrink-0 sm:size-[220px] md:size-[240px]">
          <HeroField api={browserApi()} whole />
        </div>
      </div>
    </section>
  );
}

// Hairline between sections.
export function Rule() {
  return <div aria-hidden="true" className="rule" />;
}
