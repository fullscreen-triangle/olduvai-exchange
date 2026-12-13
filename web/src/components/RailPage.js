import GateReference from "@/components/GateReference";
import Assistant from "@/components/Assistant";
import DashboardLayout from "@/components/DashboardLayout";
import { GATES, findEntry } from "@/lib/navigation";
import { useRouter } from "next/router";
import { useEffect, useState } from "react";

/**
 * A rail page: fetches its own endpoint and renders whatever comes back — including,
 * usually, the reason nothing did.
 *
 * # ⭐ Why the blocked state is designed rather than defaulted
 *
 * Every one of these pages is currently blocked, so the empty state *is* the page. The
 * temptation is a spinner or a "coming soon" card. Both are worse than the truth:
 *
 *   - a spinner implies the data is on its way, and it is not;
 *   - "coming soon" implies the only missing ingredient is time, when what is actually
 *     missing is a measurement that is allowed to come back negative and change the design.
 *
 * So a blocked page names its gate, explains why that gate exists, and cites the note. That
 * is a page someone can act on: they know whether to wait, to run the cohesion test, or to
 * go and choose a weather provider.
 *
 * # It really does fetch
 *
 * It would be simpler to render `GATES[entry.blockedBy]` statically and skip the request.
 * But then the day an endpoint starts answering, every page would still show its gate and
 * nobody would notice for a week. Fetching means these pages light up on their own.
 */
export default function RailPage({ children }) {
  const router = useRouter();
  const entry = findEntry(router.pathname);
  const [state, setState] = useState({ status: "loading" });
  /**
   * ⚠️ Bumped when a position is recorded, to re-run the fetch below.
   *
   * ⭐ Without this, a page open while `PositionBootstrap` acquires a fix keeps showing
   * "nothing observed yet" until the next navigation — the data arrived and the page still
   * reported its absence, which is the failure mode most likely to be read as "it does not
   * work". Every left-rail view is centred on the folded position, so a new fix invalidates
   * all of them.
   */
  const [generation, setGeneration] = useState(0);

  useEffect(() => {
    const bump = () => setGeneration((n) => n + 1);
    window.addEventListener("olduvai:position-recorded", bump);
    return () => window.removeEventListener("olduvai:position-recorded", bump);
  }, []);

  useEffect(() => {
    if (!entry) return;
    let cancelled = false;

    fetch(entry.api)
      .then(async (r) => ({ status: r.status, body: await r.json() }))
      .then(({ body }) => {
        if (cancelled) return;
        setState(
          body.ok
            ? { status: "ready", data: body.data }
            : { status: "blocked", body }
        );
      })
      .catch(() => {
        // The BFF itself is unreachable — dev server down, or offline.
        if (!cancelled) setState({ status: "offline" });
      });

    return () => {
      cancelled = true;
    };
  }, [entry, generation]);

  if (!entry) return null;

  /**
   * Prefer the gate the server named: it knows which of several gates actually bit. The
   * manifest's `blockedBy` is the fallback for when the BFF cannot be reached at all.
   *
   * ⚠️ **`unauthenticated` is mapped first, because the fallback actively lies about it.**
   * `requireSession` answers 401 with `{ok: false, reason: "unauthenticated"}` and **no
   * `blockedBy`** — so the chain below fell through to the manifest's value and rendered
   * *"Nothing observed yet"* to a reader who was simply not signed in. ⭐ That is the same
   * mislabel `feeds/[feed].js` made in its own signed-out branch, arrived at independently by
   * a different mechanism, which is why it is corrected in both places: fixing only the feed
   * would leave `observe/*` and `position` still saying it.
   */
  const gateKey =
    state.body?.reason === "unauthenticated"
      ? "no-session"
      : state.body?.blockedBy ?? entry.blockedBy;
  const gate = GATES[gateKey];

  // ⭐ The same declaration, whichever state produced it. A blocked route puts it beside the
  // gate; a live one puts it inside `data`. Reading both here means the view has exactly one
  // notion of "what this reading is", which is the property that stops the caption and the
  // drawing disagreeing.
  const declaration = state.body?.declaration ?? state.data?.declaration ?? null;

  return (
    <DashboardLayout title={entry.label}>
      {/* Top-aligned rather than vertically centred: with the agent mounted below, the page
          is now taller than the viewport, and centring content that overflows pushes the
          heading off the top of the screen. */}
      <div className="mx-auto flex min-h-screen w-full max-w-2xl flex-col px-4 pb-24 pt-24 sm:px-8 sm:pt-32">
        <div className="animate-fade-in">
          <h1 className="text-2xl font-normal tracking-tight text-light">
            {entry.label}
          </h1>
          <p className="mt-1.5 text-sm text-muted">{entry.blurb}</p>

          <div className="mt-8">
            {state.status === "loading" && (
              <p className="text-sm text-muted/60" aria-live="polite">
                Checking…
              </p>
            )}

            {state.status === "offline" && (
              <Panel label="Not reachable">
                <p className="text-sm leading-relaxed text-muted">
                  The application server did not respond. Nothing is wrong with the
                  exchange; this page could not ask it anything.
                </p>
              </Panel>
            )}

            {state.status === "blocked" && gate && (
              <Panel label={gate.title}>
                <p className="text-sm leading-relaxed text-muted">{gate.detail}</p>
                {state.body?.note && (
                  <p className="mt-3 text-sm leading-relaxed text-muted/80">
                    {state.body.note}
                  </p>
                )}
                <GateReference gate={gate} />
              </Panel>
            )}

            {/* A blocked feed still knows its own units and provenance, and stating them is
                not filler — `source: asserted` is the fact that this reading would never
                carry evidential weight, whoever ends up providing it.

                ⚠️ **This used to be the only place a `Declaration` rendered**, gated on
                `status === "blocked"`, and that was note 34 §5's shape in a new spot: true of
                every caller at the time it was written, false the moment one answered. The
                consequence was backwards — the provenance chrome vanished exactly when data
                arrived, so a page stated what its reading would constrain right up until it
                constrained something. A drawn cell with no provenance beside it is the
                readable-as-evidence case this whole rail exists to prevent, so the
                declaration now renders in both states. */}
            {declaration && <Declaration declaration={declaration} />}

            {state.status === "blocked" && !gate && (
              <Panel label="Unavailable">
                <p className="text-sm leading-relaxed text-muted">
                  {state.body?.detail ?? "This view returned no data."}
                </p>
              </Panel>
            )}

            {/* ⚠️ Below the declaration, never above it, and the order is not cosmetic. Above
                it the drawing is the page and the constraint statement is a footnote — and the
                statement is the part that stops a corridor being read as a place, or a grid
                cell as a measurement of the field inside it. */}
            {state.status === "ready" && children?.(state.data)}
          </div>

          {/* ⭐ The agent instance for this page — `notes/31` item 1: every linked page in
              the sidebars is an instance of the home page model. It is the same component
              and the same pipeline as the centre composer; the only thing that differs is
              the pathname it sends, which the server turns into a domain and a specialist.

              ⚠️ It is here even though the page above it is blocked, and that is the point
              rather than an oversight. The agent is told, from this same manifest entry,
              which gate it is behind — so asked about this page's data it says what is
              missing and why, instead of inventing a forecast. An assistant that is only
              mounted once real data arrives would never be tested against the case that
              matters most. */}
          <div className="mt-12 border-t border-border/60 pt-8">
            <h2 className="mb-4 text-[11px] uppercase tracking-widest text-muted/70">
              Ask about {entry.label.toLowerCase()}
            </h2>
            <Assistant placeholder={`Ask about ${entry.label.toLowerCase()}`} />
          </div>
        </div>
      </div>
    </DashboardLayout>
  );
}

/**
 * What a source would carry, stated before it carries anything.
 *
 * ⭐ The provenance line is the load-bearing one. Note 27 §4 splits observed from asserted,
 * and stating which a source is — on the empty page, before anyone writes the fetch — means
 * whoever wires the provider later reads the constraint first.
 *
 * # ⚠️ The caption used to be a constant, and that was a latent lie
 *
 * This originally rendered a fixed *"— context, not evidence"* after `declaration.source`,
 * which was accurate while every declaration came from `api/feeds`, where note 27 §4 makes
 * `asserted` universal *"deliberately and without exception"*. The observation sources added
 * from note 31 item 2 broke that: an overpass propagated from published elements is
 * `instrument`, because the element set and the timestamp are in the ledger and the
 * arithmetic is published, so anyone can recompute it and get our bytes.
 *
 * Leaving the constant would have labelled our own computation as non-evidence on the very
 * pages where the distinction is the whole point. The caption is now derived from the value
 * it is describing.
 *
 * ⭐ Exported so a renderer mounted as this page's child can label its own marks with the
 * same words the declaration above it uses. ⚠️ The alternative — a renderer carrying its own
 * copy of these strings — lets the caption and the drawing drift apart, which is this same
 * §5 bug on a canvas instead of in a `<dl>`.
 */
export const PROVENANCE_CAPTION = {
  asserted: "context, not evidence",
  instrument: "measured, and admissible",
  placeholder: "a stand-in for a measurement not yet made",
};

/**
 * ⭐ What each observation shape constrains — the honest reading of note 33 §2.
 *
 * ⚠️ These are not synonyms for "a position". A corridor says the participant is near a line
 * and says **nothing** about where along it, and flattening that into a point would fabricate
 * an along-track position nobody observed. Spelling it out on the page is what stops the four
 * observation rails being read as four ways of getting a lat/lng.
 */
export const CONSTRAINT_CAPTION = {
  fix: "a point, isotropically",
  corridor: "distance from a line — not a place along it",
  within: "a region, at that region's own size",
  overpass: "a window in which a reading could be taken",
  estimate: "the fold of every observation so far",
};

function Declaration({ declaration }) {
  const units = Object.entries(declaration.units ?? {});
  const caption = PROVENANCE_CAPTION[declaration.source];
  const constraint = CONSTRAINT_CAPTION[declaration.constrains];

  return (
    <dl className="mt-4 divide-y divide-border/60 rounded-xl border border-border bg-surface/30 px-5 py-1 text-sm">
      <Row term="Provenance">
        <span className="text-light/90">{declaration.source}</span>
        {/* Omitted rather than guessed for an unknown value: a wrong caption here would
            misstate whether a reading can carry evidential weight. */}
        {caption && <span className="text-muted/60"> — {caption}</span>}
      </Row>
      {constraint && <Row term="Constrains">{constraint}</Row>}
      {declaration.sigma && <Row term="Uncertainty">{declaration.sigma}</Row>}
      {units.length > 0 && (
        <Row term="Units">
          {units.map(([k, v]) => `${k} (${v})`).join(", ")}
        </Row>
      )}
      <Row term="Readings">
        {declaration.readings?.length
          ? `${declaration.readings.length}`
          : "none"}
      </Row>
      {/* The note states what these readings do NOT resolve - the grid step, what is not drawn
          between samples, which quantities are deliberately not computed. It rendered only on
          the blocked branch, which is the same inversion the comment above describes: the
          caveat appeared when there was nothing to caveat and vanished once cells were drawn.
          It is a full sentence rather than a term/value pair, so it sits below the rows. */}
      {declaration.note && (
        <div className="py-3">
          <p className="text-[13px] leading-relaxed text-muted/70">{declaration.note}</p>
        </div>
      )}
    </dl>
  );
}

function Row({ term, children }) {
  return (
    <div className="flex justify-between gap-6 py-2.5">
      <dt className="text-muted/70">{term}</dt>
      <dd className="text-right text-muted">{children}</dd>
    </div>
  );
}

function Panel({ label, children }) {
  return (
    <div
      className="rounded-xl border border-border bg-surface/60 p-5"
      aria-live="polite"
    >
      <p className="mb-2 text-[11px] uppercase tracking-widest text-muted/70">
        {label}
      </p>
      {children}
    </div>
  );
}
