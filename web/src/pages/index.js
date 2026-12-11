import TransitionEffect from "@/components/TransitionEffect";
import Head from "next/head";
import Link from "next/link";
import dynamic from "next/dynamic";

/**
 * The public page: what the exchange is, what a person can do on it today, and how to get in.
 *
 * # ⚠️ Every sentence here is about something that is built
 *
 * This page is the first thing a prospective participant reads, so it is held to the rule the
 * rest of the exchange keeps: nothing is claimed that is not so. Each card under "What you can
 * do" names a page that exists and does what the card says. Matching buyers and sellers — the
 * thing an exchange is finally for — is **not** built (it waits on the cohesion test, `README.md`),
 * and the page says so under its own heading instead of implying it.
 *
 * # The globe
 *
 * It was the whole page. It is now the hero's picture: the words render at once from static
 * HTML, and the 16 MB model loads behind them without holding anything up. ⚠️ It is decoration
 * and is hidden from assistive technology; nothing on the page depends on it arriving.
 */

const EarthViewer = dynamic(() => import("@/components/EarthViewer"), {
  ssr: false,
  loading: () => <div className="h-full w-full" aria-hidden="true" />,
});

const DESCRIPTION =
  "A produce exchange for growers, hauliers, millers and buyers, where every cost, forecast and route is shown as a range with what it rests on.";

/** What a participant can do today. Each `href` is the page that does it. */
const FEATURES = [
  {
    title: "Costs, levies and payments",
    text: "Work out what a lot has cost along its record, the levy on it, the invoice of a sale and its payment. Every answer comes with a receipt anyone can compute again.",
    icon: "M4 7h16M4 12h16M4 17h10",
  },
  {
    title: "Crop weather",
    text: "Say what your crop needs at each stage. The forecast is checked against it hour by hour and comes back met, not met, or not yet decided.",
    icon: "M6 15a4 4 0 1 1 .8-7.9A5.5 5.5 0 0 1 17.5 9 3.5 3.5 0 1 1 17 16H6z",
  },
  {
    title: "Routes to market",
    text: "Compare the ways a consignment could go, as travel times with their spread. One route is put ahead of another only when it is clearly better.",
    icon: "M5 18c0-6 4-6 7-6s7 0 7-6M5 18l-2-3m2 3 3-2m11-10 2 3m-2-3-3 2",
  },
  {
    title: "Recorded journeys",
    text: "Open a GPS recording of a haul and read where it went, how far and how fast. It is read in your browser and the file never leaves your device.",
    icon: "M12 21s7-6.2 7-11a7 7 0 1 0-14 0c0 4.8 7 11 7 11zm0-8.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z",
  },
  {
    title: "Witness",
    text: "Hold a claim about a place, a time or the weather against the reports of independent sources, and see which support it and which do not.",
    icon: "M4 12l5 5L20 6",
  },
  {
    title: "Search",
    text: "Ask how the exchange works and get the passage that says so. Ask what research says about a crop or a practice and get the papers, in seconds.",
    icon: "M11 18a7 7 0 1 1 0-14 7 7 0 0 1 0 14zm9 3-4.3-4.3",
  },
];

const PRINCIPLES = [
  {
    title: "A range, not a number",
    text: "A cost, a travel time and a forecast are each shown with how wide they are and what they rest on. Where something is not known, the page says it is not known.",
  },
  {
    title: "Yours stays yours",
    text: "Recordings and reports are read in your browser. Your password is kept only as a one-way verifier, and what you enter is kept under your account.",
  },
  {
    title: "The assistant explains; it does not decide",
    text: "It answers questions and drafts. It never ranks anyone, sets a price or writes to your record: anything it suggests is yours to confirm.",
  },
];

const STEPS = [
  ["Be invited", "An operator of the exchange sends you a link. You choose a name and a password, and your account exists."],
  ["Say what you have", "Describe a consignment, a holding or a journey. What you enter is recorded as your own statement."],
  ["See what it rests on", "Costs, weather and routes come back as ranges with their sources, and with a receipt where money is involved."],
];

function Icon({ d }) {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}

export default function Landing() {
  return (
    <>
      <Head>
        <title>Olduvai Exchange: a produce exchange that shows what every figure rests on</title>
        <meta name="description" content={DESCRIPTION} />
        <meta property="og:title" content="Olduvai Exchange" />
        <meta property="og:description" content={DESCRIPTION} />
        <meta property="og:type" content="website" />
        <meta property="og:image" content="/final_logo.png" />
        <meta name="theme-color" content="#0a0a0b" />
      </Head>
      <TransitionEffect />

      <header className="fixed inset-x-0 top-0 z-30 border-b border-border/60 bg-dark/80 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between px-6">
          <Link href="/" className="flex items-center gap-2.5 text-light">
            <span aria-hidden="true" className="flex h-7 w-7 items-center justify-center rounded-lg bg-primary text-[13px] font-semibold text-dark">
              O
            </span>
            <span className="text-[14px] font-medium tracking-tight">Olduvai Exchange</span>
          </Link>
          <nav aria-label="Site" className="flex items-center gap-1 text-[13px]">
            <a href="#what" className="hidden rounded-lg px-3 py-1.5 text-muted transition-colors hover:text-light sm:block">
              What you can do
            </a>
            <a href="#how" className="hidden rounded-lg px-3 py-1.5 text-muted transition-colors hover:text-light sm:block">
              How it works
            </a>
            <Link href="/signin" className="ml-2 rounded-lg bg-primary px-3.5 py-1.5 font-medium text-dark transition-opacity hover:opacity-90">
              Sign in
            </Link>
          </nav>
        </div>
      </header>

      <div className="relative">
        {/* Hero */}
        <section className="relative flex min-h-screen items-center overflow-hidden">
          <div className="pointer-events-none absolute inset-y-0 right-0 w-full opacity-40 lg:w-[58%] lg:opacity-100" aria-hidden="true">
            <EarthViewer className="h-full w-full" />
            <div className="absolute inset-0 bg-gradient-to-r from-dark via-dark/60 to-transparent lg:via-dark/20" />
            <div className="absolute inset-x-0 bottom-0 h-40 bg-gradient-to-t from-dark to-transparent" />
          </div>

          <div className="relative mx-auto w-full max-w-6xl px-6 pb-24 pt-32">
            <div className="max-w-xl animate-fade-in">
              <p className="mb-5 inline-flex items-center gap-2 rounded-full border border-border bg-surface/70 px-3 py-1 text-[11px] uppercase tracking-[0.18em] text-muted">
                <span className="h-1.5 w-1.5 rounded-full bg-primary" /> Agricultural produce exchange
              </p>
              <h1 className="text-4xl font-medium leading-[1.12] tracking-tight text-light sm:text-5xl">
                Know what every figure rests on before you move a tonne.
              </h1>
              <p className="mt-6 text-[17px] leading-relaxed text-muted">
                Olduvai Exchange is a working desk for growers, hauliers, millers and buyers. Costs, weather and routes
                are shown as ranges with their sources, so you can see what was measured, what somebody stated, and
                what nobody knows yet.
              </p>
              <div className="mt-9 flex flex-wrap items-center gap-3">
                <Link href="/signin" className="rounded-lg bg-primary px-5 py-2.5 text-sm font-medium text-dark transition-opacity hover:opacity-90">
                  Sign in
                </Link>
                <Link href="/signup" className="rounded-lg border border-border px-5 py-2.5 text-sm text-light transition-colors hover:bg-surfaceHover">
                  How to get an account
                </Link>
              </div>
              <p className="mt-4 text-[12px] text-muted/70">Accounts are by invitation from an operator of the exchange.</p>
            </div>
          </div>
        </section>

        {/* What you can do */}
        <section id="what" className="scroll-mt-20 border-t border-border/60 bg-dark">
          <div className="mx-auto max-w-6xl px-6 py-24">
            <h2 className="text-2xl font-medium tracking-tight text-light">What you can do today</h2>
            <p className="mt-3 max-w-2xl text-[15px] leading-relaxed text-muted">
              Each of these is a page in the exchange, working now.
            </p>
            <ul className="mt-12 grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {FEATURES.map((f) => (
                <li key={f.title} className="rounded-2xl border border-border bg-surface/50 p-6 transition-colors hover:border-muted/40">
                  <span className="flex h-10 w-10 items-center justify-center rounded-xl border border-border bg-dark text-primary">
                    <Icon d={f.icon} />
                  </span>
                  <h3 className="mt-5 text-[15px] font-medium text-light">{f.title}</h3>
                  <p className="mt-2 text-[14px] leading-relaxed text-muted">{f.text}</p>
                </li>
              ))}
            </ul>

            <div className="mt-8 rounded-2xl border border-dashed border-border px-6 py-5">
              <h3 className="text-[13px] font-medium uppercase tracking-widest text-muted">Not open yet</h3>
              <p className="mt-2 max-w-3xl text-[14px] leading-relaxed text-muted">
                Matching buyers and sellers by what each can do is the reason the exchange exists, and it is still
                being proved before it is switched on. Until it is, the exchange is the desk described above, and it
                does not rank or match anyone.
              </p>
            </div>
          </div>
        </section>

        {/* How it works */}
        <section id="how" className="scroll-mt-20 border-t border-border/60">
          <div className="mx-auto max-w-6xl px-6 py-24">
            <h2 className="text-2xl font-medium tracking-tight text-light">How it works</h2>
            <ol className="mt-12 grid grid-cols-1 gap-8 md:grid-cols-3">
              {STEPS.map(([title, text], i) => (
                <li key={title}>
                  <span className="text-[12px] font-medium tabular-nums text-primary">0{i + 1}</span>
                  <h3 className="mt-2 text-[16px] font-medium text-light">{title}</h3>
                  <p className="mt-2 text-[14px] leading-relaxed text-muted">{text}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        {/* Principles */}
        <section className="border-t border-border/60 bg-surface/30">
          <div className="mx-auto max-w-6xl px-6 py-24">
            <h2 className="text-2xl font-medium tracking-tight text-light">What you can count on</h2>
            <div className="mt-12 grid grid-cols-1 gap-10 md:grid-cols-3">
              {PRINCIPLES.map((p) => (
                <div key={p.title} className="border-l border-primary/50 pl-5">
                  <h3 className="text-[15px] font-medium text-light">{p.title}</h3>
                  <p className="mt-2 text-[14px] leading-relaxed text-muted">{p.text}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Closing call */}
        <section className="border-t border-border/60">
          <div className="mx-auto flex max-w-6xl flex-col items-start justify-between gap-6 px-6 py-20 md:flex-row md:items-center">
            <div>
              <h2 className="text-xl font-medium tracking-tight text-light">Have an invitation?</h2>
              <p className="mt-2 text-[14px] text-muted">Open the link you were sent. If you already have an account, sign in.</p>
            </div>
            <Link href="/signin" className="rounded-lg bg-primary px-5 py-2.5 text-sm font-medium text-dark transition-opacity hover:opacity-90">
              Sign in
            </Link>
          </div>
        </section>

        <footer className="border-t border-border/60">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-6 py-8 text-[12px] text-muted/70">
            <p>© {new Date().getFullYear()} Olduvai Exchange</p>
            <nav aria-label="Footer" className="flex items-center gap-5">
              <Link href="/signin" className="transition-colors hover:text-light">
                Sign in
              </Link>
              <Link href="/signup" className="transition-colors hover:text-light">
                Accounts are by invitation
              </Link>
            </nav>
          </div>
        </footer>
      </div>
    </>
  );
}
