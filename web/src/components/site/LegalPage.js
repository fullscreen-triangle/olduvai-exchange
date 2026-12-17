import { SiteFooter, SiteHeader } from "@/components/site/SiteChrome";
import { LEGAL_UPDATED, OPERATOR, isEmail } from "@/lib/legal";
import Head from "next/head";
import Link from "next/link";

/**
 * The frame the terms and the privacy notice share: a title, the day it last changed, a list
 * of its sections to jump to, and the sections.
 *
 * `sections` is `[{ id, title, body }]`. The list at the top is built from it, so a section
 * cannot be added without appearing there.
 */
export default function LegalPage({ title, description, lead, sections, other }) {
  return (
    <>
      <Head>
        <title>{`${title} · Olduvai Exchange`}</title>
        <meta name="description" content={description} />
      </Head>
      <SiteHeader />

      <article className="mx-auto w-full max-w-3xl px-4 pb-20 pt-24 sm:px-6 sm:pt-28">
        <p className="text-[11px] uppercase tracking-[0.2em] text-muted/70">Last changed {LEGAL_UPDATED}</p>
        <h1 className="mt-3 text-3xl font-medium tracking-tight text-light sm:text-4xl">{title}</h1>
        <div className="mt-5 space-y-4 text-[15px] leading-relaxed text-muted">{lead}</div>

        <nav aria-label="On this page" className="mt-8 rounded-xl border border-border bg-surface/40 p-4 sm:p-5">
          <p className="text-[11px] uppercase tracking-widest text-muted/70">On this page</p>
          <ol className="mt-3 grid grid-cols-1 gap-x-6 gap-y-1 text-[14px] sm:grid-cols-2">
            {sections.map((s, i) => (
              <li key={s.id}>
                <a href={`#${s.id}`} className="block py-1.5 text-muted transition-colors hover:text-light">
                  <span className="mr-2 tabular-nums text-primary/80">{i + 1}.</span>
                  {s.title}
                </a>
              </li>
            ))}
          </ol>
        </nav>

        {sections.map((s, i) => (
          <section key={s.id} id={s.id} className="scroll-mt-20 border-t border-border/60 pt-8 mt-10">
            <h2 className="text-xl font-medium tracking-tight text-light">
              <span className="mr-2 tabular-nums text-primary/80">{i + 1}.</span>
              {s.title}
            </h2>
            <div className="legal mt-4 space-y-4 text-[15px] leading-relaxed text-muted">{s.body}</div>
          </section>
        ))}

        {other && (
          <p className="mt-12 text-[14px] text-muted">
            See also the{" "}
            <Link href={other.href} className="text-light underline underline-offset-4 transition-opacity hover:opacity-70">
              {other.label}
            </Link>
            .
          </p>
        )}
      </article>

      <SiteFooter />
    </>
  );
}

/** A list in a legal section. */
export function Items({ children }) {
  return <ul className="list-disc space-y-2 pl-5 marker:text-primary/60">{children}</ul>;
}

/** Words that carry the weight of a sentence. */
export function Strong({ children }) {
  return <strong className="font-medium text-light/90">{children}</strong>;
}

/** The operator's name, linked to its own site when one is configured. */
export function OperatorName() {
  if (!OPERATOR.name) return null;
  return OPERATOR.url ? (
    <a href={OPERATOR.url} target="_blank" rel="noopener" className="text-light underline underline-offset-4 transition-opacity hover:opacity-70">
      {OPERATOR.name}
    </a>
  ) : (
    <span className="text-light/90">{OPERATOR.name}</span>
  );
}

/**
 * Where the operator's postal address, its representative and its register entry are.
 * Nothing when no legal notice is configured: the page does not point at one that is not there.
 */
export function OperatorNotice() {
  if (!OPERATOR.notice) return null;
  return (
    <p>
      Its postal address, who represents it and its register entry are in{" "}
      <a href={OPERATOR.notice} target="_blank" rel="noopener" className="text-light underline underline-offset-4 transition-opacity hover:opacity-70">
        its legal notice (Impressum)
      </a>
      .
    </p>
  );
}

/**
 * How to reach the operator, as a sentence.
 *
 * ⚠️ When no address is configured the sentence still tells a person something true: every
 * account was made from an invitation, and the operator who sent it is who to ask.
 */
export function Contact() {
  if (OPERATOR.contact) {
    return isEmail(OPERATOR.contact) ? (
      <a href={`mailto:${OPERATOR.contact}`} className="text-light underline underline-offset-4 transition-opacity hover:opacity-70">
        {OPERATOR.contact}
      </a>
    ) : (
      <span className="text-light/90">{OPERATOR.contact}</span>
    );
  }
  return <span>the operator who sent your invitation</span>;
}
