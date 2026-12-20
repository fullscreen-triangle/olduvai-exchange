import GateReference from "@/components/GateReference";
import Assistant from "@/components/Assistant";
import DashboardLayout from "@/components/DashboardLayout";
import ProfileRdf from "@/components/ext/ProfileRdf";
import { Field, PlaceFields, Refusal, Tabs, Title, Values } from "@/components/ext/parts";
import { GATES, findEntry } from "@/lib/navigation";
import { ITEMS, PROFILES_HREF, familyOf, labelOf } from "@/lib/profile/items";
import { placeParam } from "@/lib/profile/store";
import useProfiles from "@/lib/profile/useProfiles";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/router";
import { useEffect, useState } from "react";

// ⚠️ In the browser only: the scene is WebGL, and three.js reaches for `window` on import.
const ProfileScene = dynamic(() => import("@/components/scene/ProfileScene"), {
  ssr: false,
  loading: () => <p className="x-muted">Loading the scene…</p>,
});

/**
 * A page of the list: it asks its own endpoint and prints whatever comes back, which is
 * often the reason nothing did.
 *
 * # ⭐ Its form is the extensions' tool page
 *
 * A heading with badges, the question, the method, then two columns: what the answer was
 * asked with on the left, the answer on the right (`components/ext/parts.js`). A page that
 * cannot answer prints a refusal in the same place an answer would be: what it is, what
 * blocks it, what it needs.
 *
 * # ⭐ An item is asked for the selected profile
 *
 * A page listed in `lib/profile/items.js:ITEMS` is an item of a profile. It is asked for the
 * profile's place (`?at=lat,lon`), not for the participant's folded position, and it says so:
 * the inputs are the profile's, and the answer's centre comes back `declared`. With no profile
 * there is nothing to ask for, and the page says that in place of an answer.
 *
 * Such a page has two more views of the same profile: the **scene**, where the item is one
 * layer over the profile's ground, and the profile as **RDF**.
 *
 * # ⭐ Why the blocked state is designed rather than defaulted
 *
 * Many of these pages are blocked, so the empty state *is* the page. The temptation is a
 * spinner or a "coming soon" card. Both are worse than the truth:
 *
 *   - a spinner implies the data is on its way, and it is not;
 *   - "coming soon" implies the only missing ingredient is time, when what is actually
 *     missing is a measurement that is allowed to come back negative and change the design.
 *
 * So a blocked page names its gate, explains why that gate exists, and cites the note. That
 * is a page someone can act on.
 *
 * # It really does fetch
 *
 * It would be simpler to render `GATES[entry.blockedBy]` statically and skip the request.
 * But then the day an endpoint starts answering, every page would still show its gate and
 * nobody would notice for a week. Fetching means these pages light up on their own.
 *
 * Props: `children(data)` draws the answer in full, under the two columns; `answer(data)`
 * gives the rows of the short answer (`components/ext/answers.js`).
 */
export default function RailPage({ children, answer }) {
  const router = useRouter();
  const entry = findEntry(router.pathname);
  const item = ITEMS[router.pathname] ?? null;
  const family = familyOf(router.pathname);
  const { ready, selected: profile } = useProfiles();
  const [state, setState] = useState({ status: "loading" });
  /**
   * ⚠️ Bumped when a position is recorded, to re-run the fetch below.
   *
   * ⭐ Without this, a page open while `PositionBootstrap` acquires a fix keeps showing
   * "nothing observed yet" until the next navigation: the data arrived and the page still
   * reported its absence. The pages under You are centred on the folded position, so a new
   * fix invalidates them.
   */
  const [generation, setGeneration] = useState(0);

  useEffect(() => {
    const bump = () => setGeneration((n) => n + 1);
    window.addEventListener("olduvai:position-recorded", bump);
    return () => window.removeEventListener("olduvai:position-recorded", bump);
  }, []);

  // An item that reads the profile's place is asked for that place, and waits for a profile.
  const placed = !!item && item.reads.includes("place");
  const at = placed && profile ? placeParam(profile.place) : null;
  const url = !entry ? null : placed ? (at ? `${entry.api}?at=${at}` : null) : entry.api;
  const waiting = placed && !ready;
  const noProfile = placed && ready && !profile;

  useEffect(() => {
    if (!url) return;
    let cancelled = false;
    setState({ status: "loading" });

    fetch(url)
      .then(async (r) => ({ status: r.status, body: await r.json() }))
      .then(({ body }) => {
        if (cancelled) return;
        setState(body.ok ? { status: "ready", data: body.data } : { status: "blocked", body });
      })
      .catch(() => {
        if (!cancelled) setState({ status: "offline" });
      });

    return () => {
      cancelled = true;
    };
  }, [url, generation]);

  if (!entry) return null;

  // ⚠️ A response that says who is asking outranks the manifest's guess at why the page is
  // empty: signed out, the page is waiting on a sign-in and on nothing else.
  const gateKey =
    state.body?.reason === "unauthenticated" ? "no-session" : state.body?.blockedBy ?? entry.blockedBy;
  const gate = GATES[gateKey];
  const declaration = state.body?.declaration ?? state.data?.declaration ?? null;
  const label = labelOf(router.pathname);

  const tabs = item && profile ? [
    { id: "report", label: "Report" },
    { id: "scene", label: "Scene" },
    { id: "rdf", label: "RDF" },
  ] : null;
  const tab = tabs?.some((t) => t.id === router.query.tab) ? router.query.tab : "report";

  return (
    <DashboardLayout title={label}>
      <main className="x-main">
        <Title
          badges={[
            family && { text: family.label.toLowerCase(), title: family.of },
            item && { text: item.band, accent: item.band !== "none", dashed: item.band === "none", title: "the kind of answer this is" },
            declaration?.centre?.declared && { text: "declared place", title: "The place is the profile's, as declared. It is not an observed position." },
          ]}
        >
          {label}
        </Title>
        <p className="x-question">{item?.question ?? entry.blurb}</p>
        {item && <p className="x-method">{item.method}</p>}
        {declaration?.units && Object.keys(declaration.units).length > 0 && (
          <details className="x-details">
            <summary>Units read ({Object.keys(declaration.units).length})</summary>
            <ul className="x-chips">
              {Object.entries(declaration.units).map(([k, v]) => (
                <li key={k}>
                  {k} ({v})
                </li>
              ))}
            </ul>
          </details>
        )}

        {tabs && <Tabs tabs={tabs} current={tab} hrefFor={(id) => ({ pathname: router.pathname, query: id === "report" ? {} : { tab: id } })} />}

        {tab === "scene" && profile && (
          <ProfileScene profile={profile} focus={item.layer} seed={state.status === "ready" && item.layer ? { [item.layer]: state.data } : null} />
        )}

        {tab === "rdf" && profile && <ProfileRdf profile={profile} />}

        {tab === "report" && (
          <>
            <div className="x-grid">
              <section className="x-inputs" aria-label="Inputs">
                <h2 className="x-h2">{item ? "Inputs" : "Declared as"}</h2>
                {item && profile && (
                  <>
                    <Field name="profile" doc="what this item is reported for">
                      <span>{profile.title}</span>{" "}
                      <Link href={PROFILES_HREF} className="x-small" style={{ color: "var(--accent)" }}>
                        change
                      </Link>
                    </Field>
                    {item.reads.includes("place") && <PlaceFields place={profile.place} />}
                    {item.reads.includes("crop") && (
                      <Field name="crop" doc="what the profile grows">
                        <span>{profile.crop?.label ?? "none: this profile is a place only"}</span>
                      </Field>
                    )}
                  </>
                )}
                {item && noProfile && (
                  <p className="x-muted">
                    No profile is selected, so there is no place to ask for.{" "}
                    <Link href={PROFILES_HREF} style={{ color: "var(--accent)" }}>
                      Write a profile
                    </Link>
                    .
                  </p>
                )}
                {/* A blocked page still knows its own units and provenance, and stating them is
                    not filler: `asserted` is the fact that this reading would never carry
                    evidential weight, whoever ends up providing it. ⚠️ It is printed in both
                    states. Printed only when blocked, the provenance vanished exactly when
                    data arrived, and a drawn cell with no provenance beside it is the
                    readable-as-evidence case this page exists to prevent. */}
                {declaration && <Declaration declaration={declaration} />}
                {!item && !declaration && <p className="x-muted">Nothing is declared until the page answers.</p>}
              </section>

              <section className="x-result" aria-label="Answer" aria-live="polite">
                <h2 className="x-h2">Answer</h2>
                {(waiting || (url && state.status === "loading")) && <p className="x-muted">Asking…</p>}

                {noProfile && (
                  <Refusal label="absent" blocker="profile" needs="a profile: a place, and what matters there. Write one on the Profiles page.">
                    <p>
                      <Link href={PROFILES_HREF} className="x-btn x-primary">
                        New profile…
                      </Link>
                    </p>
                  </Refusal>
                )}

                {state.status === "offline" && (
                  <Refusal
                    label="not reachable"
                    blocker="engine"
                    needs="the application server to answer. Nothing is wrong with the exchange; this page could not ask it anything."
                  />
                )}

                {state.status === "blocked" && gate && (
                  <Refusal label={gate.title} blocker={gateKey} needs={gate.detail} sentence={state.body?.note}>
                    <GateReference gate={gate} />
                  </Refusal>
                )}

                {state.status === "blocked" && !gate && (
                  <Refusal label="unavailable" blocker={state.body?.reason ?? "unknown"} needs={state.body?.detail ?? "an answer from this view, which returned none."} />
                )}

                {state.status === "ready" && answer && <Values rows={answer(state.data)} />}
                {state.status === "ready" && !answer && <p className="x-muted">{children ? "Answered. The readings are drawn below." : "Answered; nothing is drawn for it yet."}</p>}
              </section>
            </div>

            {/* ⚠️ Below the declaration, never above it, and the order is not cosmetic. Above
                it the drawing is the page and the constraint statement is a footnote, and the
                statement is the part that stops a corridor being read as a place, or a grid
                cell as a measurement of the field inside it. */}
            {state.status === "ready" && children && <div style={{ marginTop: "1.2rem" }}>{children(state.data)}</div>}
          </>
        )}

        {/* ⭐ The agent instance for this page: every page of the list is an instance of the
            home page's model (`notes/31` item 1). It is the same component and the same
            pipeline; what differs is the pathname it sends, which the server turns into a
            domain and a specialist.

            ⚠️ It is here even though the page above it may be blocked, and that is the point.
            The agent is told, from the same manifest entry, which gate it is behind, so asked
            about this page's data it says what is missing and why. */}
        <section style={{ marginTop: "2.5rem", borderTop: "1px solid var(--line)", paddingTop: "1.2rem", maxWidth: "46rem" }}>
          <h2 className="x-h2">Ask about {label.toLowerCase()}</h2>
          <Assistant placeholder={`Ask about ${label.toLowerCase()}`} />
        </section>
      </main>
    </DashboardLayout>
  );
}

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
  const caption = PROVENANCE_CAPTION[declaration.source];
  const constraint = CONSTRAINT_CAPTION[declaration.constrains];

  return (
    <div style={{ marginTop: "0.6rem", borderTop: "1px solid var(--line)", paddingTop: "0.6rem" }}>
      <dl className="x-facts">
        <dt>Provenance</dt>
        <dd>
          {declaration.source}
          {/* Omitted rather than guessed for an unknown value: a wrong caption here would
              misstate whether a reading can carry evidential weight. */}
          {caption && <span className="x-muted"> — {caption}</span>}
        </dd>
        {constraint && (
          <>
            <dt>Constrains</dt>
            <dd>{constraint}</dd>
          </>
        )}
        {declaration.centre && (
          <>
            <dt>Centred on</dt>
            <dd>
              {declaration.centre.latitude.toFixed(4)}, {declaration.centre.longitude.toFixed(4)}
              <span className="x-muted">
                {declaration.centre.declared
                  ? " — the profile's place, declared"
                  : typeof declaration.centre.sigma_m === "number"
                    ? ` — your folded position, ± ${Math.round(declaration.centre.sigma_m)} m`
                    : " — your folded position"}
              </span>
            </dd>
          </>
        )}
        {declaration.sigma && (
          <>
            <dt>Uncertainty</dt>
            <dd>{declaration.sigma}</dd>
          </>
        )}
        <dt>Readings</dt>
        <dd>{declaration.readings?.length ? `${declaration.readings.length}` : "none"}</dd>
      </dl>
      {/* The note states what these readings do NOT resolve: the grid step, what is not drawn
          between samples, which quantities are deliberately not computed. */}
      {declaration.note && <p className="x-muted x-small" style={{ margin: 0 }}>{declaration.note}</p>}
    </div>
  );
}
