import Link from "next/link";

import { OPERATOR } from "@/lib/legal";

/**
 * The header and the footer of the pages a visitor sees before signing in.
 *
 * The landing page, the terms, the privacy notice, the sign-in pages and the 404 each had
 * their own idea of a top and a bottom, and three of them had a two-line menu button in a
 * corner that opened a drawer with the same three links. They now share one bar that names
 * the exchange and one footer that carries the links every public page owes a visitor.
 */

export function Mark() {
  return (
    <span aria-hidden="true" className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-primary text-[13px] font-semibold text-dark">
      O
    </span>
  );
}

/**
 * `children` is the page's own navigation, between the name and the sign-in button.
 * `signIn={false}` on the pages that are themselves the way in.
 */
export function SiteHeader({ children, signIn = true }) {
  return (
    <header className="fixed inset-x-0 top-0 z-30 border-b border-border/60 bg-dark/80 backdrop-blur">
      <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-3 px-4 sm:px-6">
        <Link href="/" className="flex min-w-0 items-center gap-2.5 text-light">
          <Mark />
          <span className="truncate text-[14px] font-medium tracking-tight">Olduvai Exchange</span>
        </Link>
        <nav aria-label="Site" className="flex shrink-0 items-center gap-1 text-[13px]">
          {children}
          {signIn && (
            <Link href="/signin" className="ml-1 rounded-lg bg-primary px-3.5 py-2 font-medium text-dark transition-opacity hover:opacity-90 sm:ml-2 sm:py-1.5">
              Sign in
            </Link>
          )}
        </nav>
      </div>
    </header>
  );
}

/**
 * The link to the operator's legal notice, where one is configured.
 *
 * ⚠️ On every public page and under every form, in the same place as the terms: a notice a
 * visitor has to look for does not do what it is for.
 */
function Notice({ className }) {
  if (!OPERATOR.notice) return null;
  return (
    <a href={OPERATOR.notice} target="_blank" rel="noopener" className={className}>
      Legal notice (Impressum)
    </a>
  );
}

const FOOTER_LINKS = [
  ["/terms", "Terms"],
  ["/privacy", "Privacy"],
  ["/signup", "Getting an account"],
  ["/signin", "Sign in"],
];

export function SiteFooter() {
  return (
    <footer className="border-t border-border/60">
      <div className="mx-auto flex max-w-6xl flex-col gap-4 px-4 py-8 text-[12px] text-muted/70 sm:flex-row sm:items-center sm:justify-between sm:px-6">
        <p>
          © {new Date().getFullYear()} Olduvai Exchange
          {OPERATOR.name && (
            <>
              , run by{" "}
              {OPERATOR.url ? (
                <a href={OPERATOR.url} target="_blank" rel="noopener" className="transition-colors hover:text-light">
                  {OPERATOR.name}
                </a>
              ) : (
                OPERATOR.name
              )}
            </>
          )}
        </p>
        <nav aria-label="Footer" className="flex flex-wrap items-center gap-x-5 gap-y-2">
          {FOOTER_LINKS.map(([href, label]) => (
            <Link key={href} href={href} className="py-1 transition-colors hover:text-light">
              {label}
            </Link>
          ))}
          <Notice className="py-1 transition-colors hover:text-light" />
        </nav>
      </div>
    </footer>
  );
}

/**
 * The two links a form owes the person filling it in, small, under the form.
 *
 * ⚠️ `newTab` under a form. A half-filled form, and on the invitation page the invitation
 * itself, live in the page's memory; following a link in the same tab would throw them away.
 */
export function LegalLinks({ className = "", newTab = false }) {
  const link = "py-1 underline-offset-4 transition-colors hover:text-light hover:underline";
  const A = ({ href, children }) =>
    newTab ? (
      <a href={href} target="_blank" rel="noopener" className={link}>
        {children}
      </a>
    ) : (
      <Link href={href} className={link}>
        {children}
      </Link>
    );
  return (
    <p className={`text-center text-[12px] text-muted/70 ${className}`}>
      <A href="/terms">Terms</A>
      <span aria-hidden="true" className="mx-2">
        ·
      </span>
      <A href="/privacy">Privacy</A>
      {OPERATOR.notice && (
        <>
          <span aria-hidden="true" className="mx-2">
            ·
          </span>
          <Notice className={link} />
        </>
      )}
    </p>
  );
}
