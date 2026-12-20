import RailPage from "@/components/RailPage";
import { satellitesAnswer } from "@/components/ext/answers";
import ReadingsList from "@/components/ReadingsList";

/**
 * What passes overhead, propagated from published elements.
 *
 * ⭐ The propagation is `olduvai-core::orbit`, not `satellite.js` in the browser as note 31
 * item 2 suggests. That is the "public feed in, our computation out" rule: the element set
 * and the timestamp go in the ledger, so the overpass is recomputable by anyone. A figure
 * lifted from a third party's globe widget would not be.
 *
 * # ⚠️ The pass list was computed and never drawn
 *
 * `/v1/observe/satellites` has answered with a `detail.passes` array since `seed.rs` gave
 * `orbit` its first caller — catalog number, elevation, azimuth, range, element age, for every
 * satellite above ten degrees. This page rendered `ReadingsList`, which draws `data.readings`
 * and nothing else, so the one part of the response a reader can step outside and check was
 * dropped on the floor. ⭐ Same bug `ReadingsList`'s own header records one level up: the data
 * arrived and the page did not draw it.
 *
 * # ⭐ Sky geometry, and the sentence that has to travel with it
 *
 * `detail.sky.dop` is a dilution of precision: how well conditioned a four-unknown ranging
 * solve would be on the directions of the satellites listed. It is computed in
 * `olduvai-core::orbit::dilution_of_precision` and this page does no arithmetic on it.
 *
 * ⚠️ **A DOP reads as "how good is my GPS", and here that reading is false.** The satellites
 * this server can place in the sky are low orbiters — the `visual`, `science`, `weather` and
 * `stations` groups — which broadcast no ranging signal. The navigation constellations are in
 * the vendored element file and are refused by the propagator, because their orbits are beyond
 * the near-earth model it implements. So the figure is about *the arrangement of what is
 * listed*, and the block below says so in the same panel as the number, from the server's own
 * `ranging` flag and refused-element count, rather than leaving it to a declaration further up
 * the page that a reader has already scrolled past.
 *
 * ⚠️ No metres appear anywhere in it. A DOP becomes a distance only when multiplied by a
 * ranging error, and there is no ranging here to have one — multiplying by an assumed five
 * metres would produce an authoritative-looking accuracy that nothing measured.
 */
export default function Page() {
  return (
    <RailPage answer={satellitesAnswer}>
      {(data) => (
        <div className="space-y-6">
          <Sky detail={data?.detail} />
          <ReadingsList data={data} label="overpass" />
        </div>
      )}
    </RailPage>
  );
}

/**
 * The pass list and the geometry of it.
 *
 * ⚠️ Renders nothing at all when there is no `detail` — a participant with no folded position
 * is seeded nothing, deliberately (`routes.rs::seed_source`), and `ReadingsList` below already
 * says what an empty log means. A second empty panel here would be two explanations of one
 * absence.
 */
function Sky({ detail }) {
  if (!detail || detail.kind !== "overhead") return null;

  const passes = Array.isArray(detail.passes) ? detail.passes : [];
  // ⚠️ `sky` is absent from a server built before it existed. The pass list is still drawn,
  // and no geometry is invented to sit above it.
  const sky = detail.sky ?? null;
  const mask = sky?.mask_deg ?? detail.min_elevation_deg;

  return (
    <div className="overflow-hidden rounded-xl border border-border bg-surface/30">
      <p className="border-b border-border/60 px-5 py-2.5 text-[11px] uppercase tracking-widest text-muted/70">
        Overhead now{typeof mask === "number" ? ` · above ${mask}°` : ""}
      </p>

      {sky && <Geometry sky={sky} />}

      {passes.length === 0 ? (
        <p className="px-5 py-4 text-sm leading-relaxed text-muted">
          Nothing is above the mask at this instant. ⚠️ That is a fact about the sky right now,
          not a fault: the same request a few minutes on will usually list something.
        </p>
      ) : (
        // Five columns of figures do not fit a phone; the table scrolls sideways in its card
        // and the page does not.
        <div className="overflow-x-auto">
          <table className="w-full text-[13px] sm:text-sm">
            <thead>
              <tr className="border-t border-border/60 text-left text-[11px] uppercase tracking-widest text-muted/60">
                <th className="px-3 py-2 sm:px-5 font-normal">Catalog</th>
                <th className="px-2 py-2 text-right font-normal">Elevation</th>
                <th className="px-2 py-2 text-right font-normal">Azimuth</th>
                <th className="px-2 py-2 text-right font-normal">Range</th>
                <th className="px-3 py-2 sm:px-5 text-right font-normal">Elements</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/60 tabular-nums text-muted">
              {passes.map((p) => (
                <tr key={p.catalog_number}>
                  {/* ⭐ The NORAD catalog number is the satellite's identity, and it is what a
                      reader types into any almanac to check this row. */}
                  <td className="px-3 py-2 sm:px-5 text-light/90">{p.catalog_number}</td>
                  <td className="px-2 py-2 text-right">{degrees(p.elevation_deg)}</td>
                  <td className="px-2 py-2 text-right">{degrees(p.azimuth_deg)}</td>
                  <td className="px-2 py-2 text-right">{kilometres(p.range_km)}</td>
                  {/* ⚠️ Marked from the server's `elements_fresh`, which is core's own rule — no
                      age threshold is written in this file. */}
                  <td
                    className={`px-3 py-2 sm:px-5 text-right ${p.elements_fresh === false ? "text-primary" : ""}`}
                  >
                    {age(p.element_age_days)}
                    {p.elements_fresh === false ? " ⚠️" : ""}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

/**
 * The dilution of precision, with what it rests on and what it is not.
 *
 * ⚠️ Three states, and the middle one is the one a page usually gets wrong:
 *
 * - **figures** — four or more satellites above the mask, arranged so the solve is conditioned;
 * - **too few** — fewer than four above the mask. Four unknowns need four directions, so this
 *   is no geometry rather than a poor one, and it is said as that rather than shown as a dash;
 * - **declined** — four or more, but arranged degenerately (all at one elevation, or all in one
 *   vertical plane). The core refuses a number here because the one it could produce is
 *   rounding noise, and this panel says it refused.
 */
function Geometry({ sky }) {
  const dop = sky.dop ?? null;
  const aboveMask = sky.above_mask;
  const aboveHorizon = sky.above_horizon;
  const refused = sky.catalogue?.deep_space_refused;

  return (
    <div className="px-5 py-4">
      <p className="text-sm text-light/90">
        Sky geometry <span className="text-muted/60">— dilution of precision</span>
      </p>
      <p className="mt-1 text-[11px] text-muted/60">
        {typeof aboveHorizon === "number" && typeof aboveMask === "number"
          ? `${aboveHorizon} above the horizon, ${aboveMask} above the mask`
          : "counts not reported"}
      </p>

      {dop ? (
        <dl className="mt-3 grid grid-cols-3 gap-2 text-center sm:grid-cols-5">
          <Figure term="GDOP" value={dop.gdop} title="all four unknowns" />
          <Figure term="PDOP" value={dop.pdop} title="east, north and up" />
          <Figure term="HDOP" value={dop.hdop} title="east and north" />
          <Figure term="VDOP" value={dop.vdop} title="up" />
          <Figure term="TDOP" value={dop.tdop} title="clock offset" />
        </dl>
      ) : (
        <p className="mt-3 text-sm leading-relaxed text-muted">
          {typeof aboveMask === "number" && aboveMask < 4
            ? "No geometry to report: a solve has four unknowns — east, north, up and the receiver's clock — and fewer than four satellites are above the mask. That is none, not poor."
            : "No geometry reported: four or more satellites are above the mask, but they are arranged so that two of the unknowns cannot be told apart, and the number that would come out is rounding noise."}
        </p>
      )}

      {dop && (
        <p className="mt-3 text-[13px] leading-relaxed text-muted/80">
          A ratio, not a distance: the factor by which this arrangement would multiply a ranging
          error, resting on {dop.used} satellite{dop.used === 1 ? "" : "s"}. Lower is better
          spread; a large figure means they are bunched in one part of the sky.
        </p>
      )}

      {/* ⚠️ The caveat that outranks the others when it applies. The element set is compiled
          into the server, so it ages with the deployment; past the useful age `orbit.rs` holds
          that the elements "no longer describe the orbit at all". The list and the figures
          are still shown — they are what was computed — and this says what they are worth. */}
      {typeof sky.stale_elements === "number" && sky.stale_elements > 0 && (
        <p className="mt-2 text-[13px] leading-relaxed text-primary/90">
          ⚠️ {sky.stale_elements} of the {aboveMask} listed{" "}
          {sky.stale_elements === 1 ? "satellite was" : "satellites were"} propagated from
          elements older than {sky.max_useful_age_days} days. Past that age the published
          elements no longer describe the orbit, so those rows — and any geometry resting on
          them — describe a sky that has since moved. The element set needs re-vendoring.
        </p>
      )}

      {/* ⚠️ Driven by the server's flag, not asserted here. If `ranging` ever arrives `true` —
          which needs the deep-space model in core — this sentence stops rendering by itself
          and nobody has to remember that the page once said otherwise. */}
      {sky.ranging === false && (
        <p className="mt-2 text-[13px] leading-relaxed text-muted/70">
          ⚠️ This is not your receiver&apos;s DOP and implies no accuracy in metres. The
          satellites listed are low orbiters that broadcast no ranging signal.
          {typeof refused === "number" && refused > 0
            ? ` The navigation constellations a receiver does range against are among the ${refused} element sets the propagator refused — their orbits are beyond the model it implements, and it declines rather than approximates.`
            : ""}
        </p>
      )}
    </div>
  );
}

function Figure({ term, value, title }) {
  return (
    <div className="rounded-lg border border-border/60 bg-surface/40 px-1 py-2" title={title}>
      <dt className="text-[10px] uppercase tracking-widest text-muted/60">{term}</dt>
      <dd className="mt-0.5 text-sm tabular-nums text-light/90">{ratio(value)}</dd>
    </div>
  );
}

/**
 * ⚠️ Every formatter returns an en dash for a non-number rather than calling `toFixed` on it.
 * These values cross a process boundary, and `undefined.toFixed` takes the whole page down for
 * the sake of one missing field in one row.
 */
const isNumber = (x) => typeof x === "number" && Number.isFinite(x);

/** Two decimals below ten, one above: a DOP of 1.23 and one of 43.7 are both readable. */
function ratio(x) {
  if (!isNumber(x)) return "–";
  return x >= 10 ? x.toFixed(1) : x.toFixed(2);
}

function degrees(x) {
  return isNumber(x) ? `${x.toFixed(1)}°` : "–";
}

function kilometres(x) {
  return isNumber(x) ? `${Math.round(x).toLocaleString("en-GB")} km` : "–";
}

/**
 * Age of the element set at the instant propagated.
 *
 * ⭐ Shown per row because it is the row's own error bar: `orbit.rs` puts SGP4 at about a
 * kilometre at epoch and a few more per day after it, so a two-day-old set and a twelve-day-old
 * one are different qualities of statement about where that satellite is.
 */
function age(days) {
  if (!isNumber(days)) return "–";
  const d = Math.abs(days);
  return d < 1 ? `${Math.round(d * 24)} h old` : `${d.toFixed(1)} d old`;
}
