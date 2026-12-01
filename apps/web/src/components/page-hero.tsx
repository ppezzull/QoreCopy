import { HeroField } from "@/components/hero-field";
import { browserApi } from "@/lib/api";

// The home hero's live dash field, shorter, as the header of the other pages. It runs under the floating nav.
export function PageHero({ label, title, art, children }: { label: string; title: React.ReactNode; art?: React.ReactNode; children?: React.ReactNode }) {
  return (
    <section className="bleed relative isolate -mt-24 flex min-h-[360px] flex-col items-center justify-end overflow-hidden px-4 pt-36 pb-16 text-center md:min-h-[420px]">
      <HeroField api={browserApi()} />
      {/* One soft vignette over the centre, so the piece and the title read clearly over the dashes. */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 bg-[radial-gradient(38%_48%_at_50%_58%,rgba(0,0,0,0.92)_35%,transparent)]" />
      {art && <div className="relative z-10 mb-4">{art}</div>}
      <p className="label relative z-10">{label}</p>
      <h1 className="font-display relative z-10 mt-3 text-4xl leading-[0.95] text-balance text-white md:text-6xl">{title}</h1>
      {children && <div className="relative z-10 mt-4 flex max-w-xl flex-col items-center text-sm text-fog md:text-base">{children}</div>}
    </section>
  );
}

// Hairline between sections, with two blue squares on it (the same as on the home page).
export function Rule() {
  return (
    <div aria-hidden="true" className="rule bleed">
      <span />
      <span />
    </div>
  );
}
