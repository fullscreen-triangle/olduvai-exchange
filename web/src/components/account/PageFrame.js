import DashboardLayout from "@/components/DashboardLayout";

/** The frame the account pages share: the dashboard around a titled column. */
export default function PageFrame({ title, blurb, children }) {
  return (
    <DashboardLayout title={title}>
      <div className="mx-auto flex min-h-screen w-full max-w-4xl flex-col px-4 pb-24 pt-24 sm:px-8 sm:pt-32">
        <div className="animate-fade-in">
          <h1 className="text-2xl font-normal tracking-tight text-light">{title}</h1>
          {blurb && <p className="mt-1.5 text-sm text-muted">{blurb}</p>}
          <div className="mt-8 space-y-10">{children}</div>
        </div>
      </div>
    </DashboardLayout>
  );
}

export function Card({ title, children }) {
  return (
    <section>
      {title && <h2 className="mb-3 text-[11px] uppercase tracking-widest text-muted/70">{title}</h2>}
      <div className="rounded-xl border border-border bg-surface/40 p-5">{children}</div>
    </section>
  );
}

export const input =
  "block w-full rounded-lg border border-border bg-dark px-3 py-2 text-sm text-light outline-none transition-colors placeholder:text-muted/50 focus:border-primary/60";
export const button =
  "rounded-lg border border-border px-3 py-2 text-[13px] text-light transition-colors hover:bg-surfaceHover disabled:cursor-not-allowed disabled:opacity-40";
export const primaryButton =
  "rounded-lg bg-primary px-4 py-2 text-[13px] font-medium text-dark transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40";

/** A date and time in the reader's own locale, from seconds since the Unix epoch. */
export const when = (s) => new Date(s * 1000).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
