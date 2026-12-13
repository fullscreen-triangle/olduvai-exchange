import { useMemo, useState } from "react";
import { isUnknown } from "@/lib/silk/cell";
import { ACTION } from "@/lib/silk/root";
import { TRAVEL_MODES } from "@/lib/api/routing";
import HaulRose, { kindColour } from "@/components/transport/HaulRose";
import { useHaulage } from "@/components/transport/useHaulage";

/**
 * The transport board: routes a consignment could take, as bands, ranked only where they
 * separate.
 *
 * # ⭐ What a participant is looking at
 *
 * Each row is a **route hypothesis** held by an agent in `lib/silk/tree.js`: the holding to a
 * place, or the holding to a named target by way of one. Its time, weather exposure and price
 * are `cell.js` bands that narrow as probes answer. Above the rows is a **verdict** —
 * `journey.js:surveyField` — and the verdict is the point of the page:
 *
 *   - *convergent*: one route's band is clear of every other by more than the floor. It is
 *     named.
 *   - *declined*: the best routes overlap. They are **all** named, and the page says what would
 *     separate them. `notes/38` §5.1: *"a decline must carry the classes."*
 *
 * ⚠️ A sorted list always has a first row, and a reader takes the first row as the answer. So
 * the table is ordered as the routes were *selected* — nearest first, or most progress toward
 * the target — and the verdict, not the row order, says whether anything was decided.
 *
 * # ⚠️ Every authored number on this page is on this page
 *
 * The speed bracket, the margin put round a router's estimate, how many routes are held, how
 * close two catalogue rows must be to count as one place: all four are choices somebody made,
 * none is a measurement, and each has a control and a sentence beside it. `haul.js` refuses to
 * run without them precisely so they could not be buried as defaults in a module. The values
 * the controls start at are a loaded lorry on mixed roads; a participant with a donkey cart or
 * a refrigerated truck should change them, and the board rebuilds.
 *
 * # ⚠️ What this is not
 *
 * Not coalition legs — those are assembled by the engine behind the cohesion gate, and
 * `/api/process/transport` still answers that gate. Not a price: nothing here quotes one, and
 * the price dimension declines with every route unknown rather than pretend. Not a booking.
 */

const KINDS = [
  ["market", "Markets"],
  ["wholesale", "Agri-business"],
  ["town", "Towns"],
  ["station", "Stations"],
  ["aerodrome", "Aerodromes"],
];

const DIMENSIONS = [
  ["time", "Time"],
  ["weather", "Weather"],
  ["price", "Price"],
];

/** Minutes as `45 min` or `1 h 20`. */
function minutes(m) {
  if (!Number.isFinite(m)) return "?";
  const r = Math.max(0, Math.round(m));
  return r < 60 ? `${r} min` : `${Math.floor(r / 60)} h ${String(r % 60).padStart(2, "0")}`;
}

/**
 * A time band in words. ⚠️ An unknown is "not measured", never a dash and never zero.
 *
 * ⚠️ A band narrower than two minutes is printed to a tenth of a minute. The first live board
 * showed six city markets at "3 min – 3 min": a band of 2.6 to 3.4 rounded to the minute at both
 * ends, which reads as a point — the one thing a band on this page must never look like.
 */
function timeBand(c) {
  if (!c || isUnknown(c)) return "not measured";
  if (c.hi - c.lo < 2 && c.hi < 60) return `${c.lo.toFixed(1)} – ${c.hi.toFixed(1)} min`;
  return `${minutes(c.lo)} – ${minutes(c.hi)}`;
}

function exposureBand(c) {
  if (!c || isUnknown(c)) return "not forecast";
  return `${c.lo.toFixed(2)} – ${c.hi.toFixed(2)}`;
}

export default function HaulBoard({ data }) {
  const [target, setTarget] = useState(null);
  const [kinds, setKinds] = useState(() => KINDS.map(([k]) => k));
  const [dimension, setDimension] = useState("time");
  const [mode, setMode] = useState("truck");
  const [slowKmh, setSlowKmh] = useState(25);
  const [fastKmh, setFastKmh] = useState(70);
  const [floorPct, setFloorPct] = useState(15);
  const [limit, setLimit] = useState(6);
  const [budget, setBudget] = useState(6);

  const settings = useMemo(
    () => ({
      target,
      kinds,
      limit,
      slowKmh,
      fastKmh,
      relativeFloor: floorPct / 100,
      mode,
      dimension,
      // ⚠️ Authored: two catalogue rows of one kind and one name within a kilometre are treated
      // as one place. Stated in the sources panel below, beside the count it produces.
      mergeKm: 1,
    }),
    [target, kinds, limit, slowKmh, fastKmh, floorPct, mode, dimension]
  );

  const { view, busy, plans, stops, calls, spend } = useHaulage(data, settings);

  const origin = data.origin;
  const field = view?.field ?? null;
  const rowsById = new Map((view?.rows ?? []).map((r) => [r.id, r]));
  // `surveyField` reports every live route in `contenders`; the ones that actually overlap
  // the leader are the ones in an overlapping pair.
  const overlapping = new Set((field?.overlappingPairs ?? []).flatMap((p) => [p.a, p.b]));

  return (
    <div>
      <Origin origin={origin} />

      <TargetPicker target={target} onChoose={setTarget} />

      <div className="mt-5 flex flex-wrap gap-2">
        {KINDS.map(([key, label]) => {
          const on = kinds.includes(key);
          const count = stops.filter((s) => s.kind === key).length;
          return (
            <button
              key={key}
              type="button"
              aria-pressed={on}
              onClick={() => setKinds((prev) => (on ? prev.filter((k) => k !== key) : [...prev, key]))}
              className={`rounded-full border px-3 py-1 text-[12px] transition-colors ${
                on ? "border-border bg-surfaceHover text-light" : "border-border/60 text-muted/60"
              }`}
            >
              <span
                className="mr-1.5 inline-block h-2 w-2 rounded-full align-middle"
                style={{ background: kindColour(key), opacity: on ? 1 : 0.4 }}
              />
              {label} <span className="text-muted/60">{count}</span>
            </button>
          );
        })}
      </div>

      <Sources sources={data.sources} merged={stops.length} raw={data.stops.length} />

      <details className="mt-4 rounded-xl border border-border bg-surface/30">
        <summary className="cursor-pointer px-4 py-2.5 text-[12px] text-muted">
          Four authored numbers this board rests on — none is a measurement, all are yours to change
        </summary>
        <div className="grid grid-cols-1 gap-4 border-t border-border/60 p-4 text-[12px] text-muted md:grid-cols-2">
          <Setting
            label="Speed bracket, km/h"
            help="The free prior for every leg: straight-line distance at these two speeds. The fast end is a true lower bound on time; the slow end is not an upper bound, because roads wind."
          >
            <Num value={slowKmh} min={1} max={fastKmh} onChange={setSlowKmh} label="slow" />
            <span className="text-muted/50">to</span>
            <Num value={fastKmh} min={slowKmh} max={200} onChange={setFastKmh} label="fast" />
          </Setting>
          <Setting
            label="Margin round a router's estimate, %"
            help="A router can return four identical estimates for a road it has no traffic data on. This is the least the band is widened by either side, so the road it knows least about does not rank as the most certain."
          >
            <Num value={floorPct} min={1} max={100} onChange={setFloorPct} label="margin" />
          </Setting>
          <Setting
            label="Routes held"
            help={
              target
                ? "The direct route plus this many via-points, taken in order of straight-line progress toward the target."
                : "The nearest this many places of the kinds selected. A bound on what is measured, not a judgement on what is good."
            }
          >
            <Num value={limit} min={1} max={12} onChange={setLimit} label="routes" />
          </Setting>
          <Setting
            label="Vehicle asked of the router"
            help="A truck is routed round restrictions a car may ignore, at lower limits. The time is for the vehicle named."
          >
            <select
              value={mode}
              onChange={(e) => setMode(e.target.value)}
              aria-label="Vehicle"
              className="rounded-lg border border-border bg-dark px-2 py-1 text-light outline-none"
            >
              {TRAVEL_MODES.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          </Setting>
        </div>
      </details>

      <div className="mt-8 flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-1 rounded-lg border border-border p-0.5" role="tablist" aria-label="Rank on">
          {DIMENSIONS.map(([key, label]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={dimension === key}
              onClick={() => setDimension(key)}
              className={`rounded-md px-3 py-1 text-[12px] transition-colors ${
                dimension === key ? "bg-surfaceHover text-light" : "text-muted hover:text-light"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        <p className="text-[11px] text-muted/50" aria-live="polite">
          {busy ? "Asking…" : view ? `${plans.length} route${plans.length === 1 ? "" : "s"} held` : ""}
        </p>
      </div>

      {!plans.length && (
        <Panel label={target ? "No way-points toward the target" : "Nothing to hold a route to"}>
          <p className="text-sm leading-relaxed text-muted">
            {stops.length === 0
              ? "No source returned a place within reach of your holding. ⚠️ That is a statement about the catalogues, not the ground — a district with no mapped market has markets and no mapper. Name a place above to route toward it."
              : "No place of the selected kinds is in the list. Select another kind, or name a place above."}
          </p>
        </Panel>
      )}

      {view && field && (
        <>
          <Verdict view={view} rowsById={rowsById} overlapping={overlapping} />

          <ul className="mt-4 divide-y divide-border/60 overflow-hidden rounded-xl border border-border bg-surface/30">
            {view.rows.map((row) => (
              <RouteRow
                key={row.id}
                row={row}
                dimension={dimension}
                isLeader={field.leader === row.id}
                overlaps={overlapping.has(row.id)}
                canHaulToward={!target}
                onHaulToward={() => setTarget({ ...row.plan.end })}
              />
            ))}
          </ul>

          <Spend
            view={view}
            budget={budget}
            setBudget={setBudget}
            busy={busy}
            calls={calls}
            routingAvailable={data.routing_available}
            onSpend={() => spend(budget)}
          />

          <div className="mt-8">
            <HaulRose
              origin={origin}
              rows={view.rows}
              target={target}
              speeds={{ slowKmh, fastKmh }}
              leaderId={field.leader}
              contenderIds={[...overlapping]}
            />
          </div>

          <Trace view={view} rowsById={rowsById} />
        </>
      )}
    </div>
  );
}

function Origin({ origin }) {
  const sigma = origin.sigma_m;
  return (
    <p className="text-[13px] leading-relaxed text-muted/80">
      Routes start from your folded position
      {Number.isFinite(sigma) && (
        <>
          , known to{" "}
          <span className="text-light/90">
            {sigma >= 1000 ? `${(sigma / 1000).toFixed(1)} km` : `${sigma.toFixed(0)} m`}
          </span>
        </>
      )}
      {origin.strongest_source ? ` (strongest source: ${origin.strongest_source})` : ""}. A way-point
      that gains less than that toward a target is not shown: it is not distinguishable from no
      progress.
    </p>
  );
}

/**
 * Name a target, and choose which place was meant.
 *
 * ⚠️ The provider's list is shown whole and nothing is pre-selected. See `lib/api/geocode.js`:
 * the first result is ordered by the provider's idea of prominence, and picking it would be the
 * page deciding which Victoria Falls someone meant.
 */
function TargetPicker({ target, onChoose }) {
  const [query, setQuery] = useState("");
  const [state, setState] = useState({ status: "idle" });

  const search = async (e) => {
    e.preventDefault();
    const q = query.trim();
    if (!q) return;
    setState({ status: "searching" });
    try {
      const r = await fetch(`/api/journey/geocode?q=${encodeURIComponent(q)}`);
      const body = await r.json();
      setState(
        body.ok
          ? { status: "results", results: body.data.results, q }
          : { status: "failed", detail: body.detail ?? "the name search did not answer" }
      );
    } catch {
      setState({ status: "failed", detail: "the application server could not be reached" });
    }
  };

  if (target) {
    return (
      <div className="mt-5 flex flex-wrap items-center gap-3 rounded-xl border border-border bg-surface/30 px-4 py-3">
        <p className="text-sm text-muted">
          Hauling toward <span className="text-light">{target.name}</span>
          {target.region || target.country ? (
            <span className="text-muted/60">
              {" "}
              — {[target.region, target.country].filter(Boolean).join(", ")}
            </span>
          ) : null}
        </p>
        <button
          type="button"
          onClick={() => {
            onChoose(null);
            setState({ status: "idle" });
          }}
          className="ml-auto rounded-lg border border-border px-3 py-1 text-[12px] text-light transition-colors hover:bg-surfaceHover"
        >
          Clear target
        </button>
      </div>
    );
  }

  return (
    <div className="mt-5">
      <form onSubmit={search} className="flex gap-2">
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Name a place to haul toward — or leave empty to see what is near"
          aria-label="Target place name"
          className="min-w-0 flex-1 rounded-lg border border-border bg-surface/40 px-3 py-2 text-sm text-light outline-none placeholder:text-muted/50 focus:border-primary/60"
        />
        <button
          type="submit"
          disabled={state.status === "searching" || query.trim().length < 2}
          className="rounded-lg border border-border px-3 py-2 text-sm text-light transition-colors hover:bg-surfaceHover disabled:cursor-not-allowed disabled:opacity-40"
        >
          {state.status === "searching" ? "Searching…" : "Find"}
        </button>
      </form>

      {state.status === "failed" && (
        <p className="mt-2 text-[12px] text-muted" aria-live="polite">
          The name search did not answer ({state.detail}). Nothing is known about the place either way.
        </p>
      )}
      {state.status === "results" && state.results.length === 0 && (
        <p className="mt-2 text-[12px] text-muted" aria-live="polite">
          The gazetteer has no place called “{state.q}”. Try the nearest town.
        </p>
      )}
      {state.status === "results" && state.results.length > 0 && (
        <ul className="mt-2 divide-y divide-border/60 rounded-xl border border-border bg-surface/30 text-sm">
          {state.results.map((r) => (
            <li key={r.id}>
              <button
                type="button"
                onClick={() => onChoose(r)}
                className="flex w-full items-baseline justify-between gap-4 px-4 py-2 text-left transition-colors hover:bg-surfaceHover"
              >
                <span className="text-light/90">
                  {r.name}
                  <span className="text-muted/60">
                    {" "}
                    — {[r.region, r.country].filter(Boolean).join(", ") || "no region given"}
                  </span>
                </span>
                <span className="shrink-0 text-[11px] tabular-nums text-muted/50">
                  {r.latitude.toFixed(2)}, {r.longitude.toFixed(2)}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/**
 * Each source's outcome, on its own line.
 *
 * ⚠️ A source that failed is shown failing, with its reason. A list that silently came from
 * one catalogue because the other was down would look exactly like a list both agreed on.
 */
function Sources({ sources, merged, raw }) {
  return (
    <div className="mt-4 rounded-xl border border-border bg-surface/30 px-4 py-3 text-[12px] leading-relaxed text-muted">
      <ul className="space-y-0.5">
        {sources.map((s) => (
          <li key={s.name}>
            <span className="text-light/80">{s.label}</span>
            {s.ok ? (
              <>
                {" "}
                — {s.count} place{s.count === 1 ? "" : "s"}
                {s.radius_km ? ` within ${s.radius_km.toFixed(0)} km` : ""}
                {s.truncated ? "; ⚠️ cut off at the provider's limit, so there are more" : ""}
              </>
            ) : (
              <span className="text-muted/70"> — did not answer: {s.reason}</span>
            )}
          </li>
        ))}
      </ul>
      <p className="mt-1.5 text-muted/60">
        {raw} rows, {merged} places: rows of one kind and one name within a kilometre are treated
        as one place, and a place more than one source lists says so on its row.
      </p>
    </div>
  );
}

/**
 * What `surveyField` concluded.
 *
 * ⭐ The decline is written as carefully as the win, because on most boards it is the common
 * case and the informative one. It names every route that could not be separated and says what
 * a further call could and could not do about it.
 */
function Verdict({ view, rowsById, overlapping }) {
  const { field, dimension, beta } = view;
  const unit = dimension === "time" ? "min" : dimension === "weather" ? "exposure" : "money";
  const name = (id) => rowsById.get(id)?.plan.label ?? id;
  const measured = field.contenders.filter((c) => !c.unknown);
  const unmeasured = field.contenders.filter((c) => c.unknown);
  // ⚠️ "A further call could narrow them" is only true while one of the overlapping routes
  // still has a metered probe unasked. `callWouldHelp` alone says the bands overlap; it was
  // shown after every forecast had been fetched, promising a call that did not exist.
  const askable = [...overlapping].some((id) => (rowsById.get(id)?.meteredRemaining ?? 0) > 0);

  let label;
  let body;

  if (field.state === "convergent") {
    label = "Separated";
    body = (
      <>
        <span className="text-light">{name(field.leader)}</span> is the lowest on {dimension}, and
        clear of every other measured route by more than {beta} {unit}.
        {unmeasured.length > 0 && (
          <>
            {" "}
            ⚠️ {unmeasured.length} route{unmeasured.length === 1 ? " is" : "s are"} not measured on
            this and could still be better: {unmeasured.map((c) => name(c.id)).join("; ")}.
          </>
        )}
      </>
    );
  } else if (measured.length === 0) {
    label = "Nothing measured";
    body =
      dimension === "price"
        ? "No route has a price, because nothing here quotes one. An unquoted haul is not unbuyable — it is unrankable — so this page declines to order the routes by cost rather than invent a number to order them by."
        : `No route has been measured on ${dimension} yet, so there is nothing to rank.`;
  } else {
    const tied = [...overlapping].map(name);
    label = "Not separable";
    body = (
      <>
        These overlap on {dimension} by less than {beta} {unit} and cannot be told apart:{" "}
        <span className="text-light">{tied.join("; ")}</span>.{" "}
        {askable
          ? "A further call could narrow them."
          : "Every probe that speaks to this has been asked of them. On what can be known from here they are the same — which, for places sharing one forecast cell or a few minutes apart, is the true answer."}
      </>
    );
  }

  return (
    <div className="mt-4 rounded-xl border border-border bg-surface/60 p-5" aria-live="polite">
      <p className="mb-2 text-[11px] uppercase tracking-widest text-muted/70">{label}</p>
      <p className="text-sm leading-relaxed text-muted">{body}</p>
    </div>
  );
}

function RouteRow({ row, dimension, isLeader, overlaps, canHaulToward, onHaulToward }) {
  const { plan } = row;
  const end = plan.end;
  const place = plan.via ?? end;
  const sources = place.sources ?? (place.source ? [place.source] : []);

  return (
    <li className="px-4 py-3.5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <p className="text-sm text-light/90">
          <span
            className="mr-2 inline-block h-2 w-2 rounded-full align-middle"
            style={{ background: kindColour(place.kind) }}
          />
          {plan.label}
          {isLeader && (
            <span className="ml-2 rounded border border-[#2fa866]/60 px-1.5 py-0.5 text-[10px] uppercase tracking-widest text-[#2fa866]">
              separated
            </span>
          )}
          {!isLeader && overlaps && (
            <span className="ml-2 rounded border border-[#c9952a]/60 px-1.5 py-0.5 text-[10px] uppercase tracking-widest text-[#c9952a]">
              overlaps
            </span>
          )}
        </p>
        <p className="text-[11px] text-muted/60">
          {place.kind}
          {sources.length > 0 && ` · ${sources.join(" + ")}`}
          {sources.length > 1 && " agree"}
          {place.geometry === "centroid" && " · centre of a mapped outline"}
        </p>
      </div>

      <dl className="mt-2 grid grid-cols-3 gap-x-4 text-[12px]">
        <Cell term="Time" active={dimension === "time"}>
          {timeBand(row.time)}
        </Cell>
        <Cell term="Weather on arrival" active={dimension === "weather"}>
          {row.weatherLabel ?? exposureBand(row.weather)}
          {row.weatherLabel && (
            <span className="block text-muted/50">{exposureBand(row.weather)}</span>
          )}
        </Cell>
        <Cell term="Price" active={dimension === "price"}>
          not quoted
        </Cell>
      </dl>

      <ul className="mt-2 space-y-1 text-[11px] leading-relaxed text-muted/60">
        {row.legs.map((leg, i) => (
          <li key={leg.label}>
            {row.legs.length > 1 && <span className="text-muted/80">Leg {i + 1}: </span>}
            <LegDetail leg={leg} />
          </li>
        ))}
        {plan.gradient && (
          <li>
            Via-point is {plan.gradient.segmentKm.toFixed(0)} km away in a straight line and
            leaves {plan.gradient.remainingKm.toFixed(0)} km — {plan.gradient.progressKm.toFixed(0)}{" "}
            km of progress, {(plan.gradient.directness * 100).toFixed(0)}% direct.
          </li>
        )}
      </ul>

      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted/50">
        <span>
          {row.spend.tier0} free · {row.spend.tier1} metered answer
          {row.spend.tier1 === 1 ? "" : "s"}
        </span>
        {canHaulToward && (
          <button
            type="button"
            onClick={onHaulToward}
            className="rounded-lg border border-border px-2.5 py-1 text-light/90 transition-colors hover:bg-surfaceHover"
          >
            Haul toward this
          </button>
        )}
      </div>
    </li>
  );
}

/**
 * What a leg's band rests on.
 *
 * ⚠️ Three sentences that must not be confused, and the reason this is a component: *"straight
 * line at your stated speeds"* (nobody was asked), *"the router's four estimates range this
 * widely"* (the provider's own spread), and *"the router gave one number and this is the margin
 * put round it"* (authored). All three produce a band that looks the same in the table above.
 */
function LegDetail({ leg }) {
  const d = leg.detail;

  if (d?.route) {
    const r = d.route;
    const parts = [
      ["free flow", r.no_traffic_s],
      ["typical", r.historic_s],
      ["live", r.live_s],
      ["best", r.travel_s],
    ]
      .filter(([, s]) => Number.isFinite(s))
      .map(([k, s]) => `${k} ${minutes(s / 60)}`);
    return (
      <>
        {(r.length_m / 1000).toFixed(0)} km by road for a {r.mode}; router says {parts.join(", ")}.{" "}
        {d.widthSource === "provider"
          ? "The band is the router's own spread."
          : "⚠️ Its estimates agree, which on a road without traffic data means it has nothing to vary them by — the band is the stated margin, not a measurement."}
        {d.forecast && <Forecast forecast={d.forecast} />}
      </>
    );
  }

  return (
    <>
      {isUnknown(leg.time)
        ? "Not measured — no speed bracket is stated."
        : "Straight line at your stated speeds; no road was consulted."}
      {d?.routeRefused && ` ⚠️ The router was asked and refused: ${d.routeRefused}.`}
      {d?.forecast && <Forecast forecast={d.forecast} />}
      {d?.forecastRefused && ` ⚠️ The forecast did not answer: ${d.forecastRefused}.`}
    </>
  );
}

function Forecast({ forecast }) {
  return (
    <>
      {" "}
      Weather is the {forecast.source === "forecast" ? "forecast hour nearest" : "current conditions, standing in for"}{" "}
      {forecast.arrivalKnown ? "arrival" : "⚠️ now, because the arrival time is not known"}, weighted
      for a loaded vehicle on rural roads.
    </>
  );
}

/**
 * The one control that spends anything.
 *
 * ⭐ The participant sets the ceiling; the root decides where it goes and may use less. The line
 * under the button reports what it actually did, from `responsiveness()` — including, when the
 * field was already settled, that it spent nothing.
 */
function Spend({ view, budget, setBudget, busy, calls, routingAvailable, onSpend }) {
  const { dimension, field, hasMetered, responsiveness } = view;
  const worth =
    (field.callWouldHelp || field.contenders.some((c) => c.unknown)) &&
    view.rows.some((r) => r.meteredRemaining > 0);

  let note;
  if (dimension === "price") {
    note = "There is nothing to ask about price: no source here quotes haulage.";
  } else if (!hasMetered) {
    note =
      "No router is configured on this deployment, so time rests on the straight-line prior alone.";
  } else if (!worth) {
    note =
      "Nothing further to ask: either one route already leads clear of the rest, or every probe that could separate the others has answered.";
  } else {
    note =
      dimension === "time"
        ? "A router is asked only for the legs whose bands still overlap, widest first."
        : "A forecast is fetched only for the legs whose exposure still overlaps.";
  }

  return (
    <div className="mt-4 rounded-xl border border-border bg-surface/30 p-4">
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={onSpend}
          disabled={busy || !hasMetered || dimension === "price"}
          className="rounded-lg bg-primary px-4 py-2 text-sm text-dark transition-opacity disabled:cursor-not-allowed disabled:opacity-40"
        >
          {busy ? "Asking…" : dimension === "weather" ? "Fetch forecasts" : "Ask the router"}
        </button>
        <label className="flex items-center gap-2 text-[12px] text-muted">
          up to
          <Num value={budget} min={1} max={30} onChange={setBudget} label="calls" />
          call{budget === 1 ? "" : "s"}
        </label>
      </div>
      <p className="mt-2 text-[12px] leading-relaxed text-muted/70">{note}</p>
      <p className="mt-1 text-[11px] tabular-nums text-muted/50">
        This board: {responsiveness.meteredSpent} metered call
        {responsiveness.meteredSpent === 1 ? "" : "s"} made by the root. This page since it opened:{" "}
        {calls.route} to the router{routingAvailable ? "" : " (none configured)"}, {calls.forecast} to
        the forecast.
      </p>
    </div>
  );
}

/**
 * What the root decided at each tick, and why.
 *
 * ⭐ `root.js`: the tree's shape is *"a trace of the root's reasoning, which is worth rendering
 * not for debugging but because 'does judgment beat a fixed schedule?' is only answerable if the
 * decisions were recorded."* Here they are, including every tick on which it chose to do nothing.
 */
function Trace({ view, rowsById }) {
  const name = (id) => (id ? rowsById.get(id)?.plan.label ?? id : null);
  const r = view.responsiveness;
  const WORDS = {
    [ACTION.NOTHING]: "held still",
    [ACTION.PROBE_FREE]: "asked a free probe",
    [ACTION.PROBE_METERED]: "paid for a probe",
    [ACTION.KILL_ROUTE]: "dropped a route",
  };

  return (
    <details className="mt-8 rounded-xl border border-border/70">
      <summary className="cursor-pointer px-4 py-3 text-[11px] uppercase tracking-widest text-muted/70">
        How the board got here — {r.ticks} decision{r.ticks === 1 ? "" : "s"}, {view.spend.tier0}{" "}
        free and {view.spend.tier1} metered answers
      </summary>
      <div className="border-t border-border/60 p-4">
        <p className="mb-3 text-[12px] leading-relaxed text-muted/70">
          Of the decisions that acted, {(r.precision * 100).toFixed(0)}% were taken when a call
          could still change the ranking; of those that held still, {(r.restraint * 100).toFixed(0)}%
          were on a settled field. ⚠️ With few decisions these are small-sample figures, and an empty
          trace scores 100% on both.
        </p>
        <ol className="space-y-1.5 text-[12px] leading-relaxed text-muted">
          {view.trace.map((t, i) => (
            <li key={i} className="flex gap-3">
              <span className="w-5 shrink-0 text-right tabular-nums text-muted/40">{i + 1}</span>
              <span>
                <span className="text-light/80">
                  {WORDS[t.action] ?? t.action}
                  {t.target ? ` on ${name(t.target)}` : ""}
                </span>{" "}
                <span className="text-muted/60">
                  ({t.dimension}) — {t.why}
                  {t.result?.did && t.result.did !== "nothing" ? `; ${t.result.did}` : ""}
                  {t.result?.ok === false && t.result.reason ? `, no answer: ${t.result.reason}` : ""}
                  {t.result?.contradiction
                    ? "; ⚠️ the answer was disjoint from what was held, so the newer one stands"
                    : t.result?.narrowed
                      ? "; narrowed"
                      : ""}
                </span>
              </span>
            </li>
          ))}
        </ol>
        <pre className="mt-4 overflow-x-auto rounded-lg border border-border bg-dark p-3 text-[11px] leading-relaxed text-muted/70">
          {view.tree}
        </pre>
      </div>
    </details>
  );
}

function Cell({ term, active, children }) {
  return (
    <div>
      <dt className={`text-[10px] uppercase tracking-widest ${active ? "text-primary" : "text-muted/50"}`}>
        {term}
      </dt>
      <dd className={`mt-0.5 tabular-nums ${active ? "text-light/90" : "text-muted"}`}>{children}</dd>
    </div>
  );
}

function Setting({ label, help, children }) {
  return (
    <div>
      <p className="mb-1 text-light/80">{label}</p>
      <div className="flex items-center gap-2">{children}</div>
      <p className="mt-1.5 leading-relaxed text-muted/60">{help}</p>
    </div>
  );
}

/**
 * A bounded whole-number input.
 *
 * ⚠️ An out-of-range or empty entry is ignored rather than clamped. Clamping "0" to "1" as the
 * participant types "10" would rebuild the board on a value they never meant.
 */
function Num({ value, min, max, onChange, label }) {
  return (
    <input
      type="number"
      value={value}
      min={min}
      max={max}
      step={1}
      aria-label={label}
      onChange={(e) => {
        const n = Number.parseInt(e.target.value, 10);
        if (Number.isInteger(n) && n >= min && n <= max) onChange(n);
      }}
      className="w-16 rounded-lg border border-border bg-dark px-2 py-1 text-right tabular-nums text-light outline-none focus:border-primary/60"
    />
  );
}

function Panel({ label, children }) {
  return (
    <div className="mt-4 rounded-xl border border-border bg-surface/60 p-5" aria-live="polite">
      <p className="mb-2 text-[11px] uppercase tracking-widest text-muted/70">{label}</p>
      {children}
    </div>
  );
}
