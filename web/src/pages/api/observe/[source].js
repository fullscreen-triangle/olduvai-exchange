import { methodNotAllowed, fail, notImplemented, forward, Reason } from "@/lib/api/upstream";
import { requireSession, authHeaders } from "@/lib/api/session";
import { parsePlaceParam } from "@/lib/profile/store";

/**
 * Position observation sources: terrain, satellites, flights, gps.
 *
 * # Why these are one route and not four
 *
 * `notes/31-dashboard-design.md` item 2 lists them as four rail entries with four unrelated
 * examples — a three-geo terrain renderer, a satellite.js globe, an OpenFlights arc map, and
 * nothing at all for GPS. Implemented as four routes they would become four integrations
 * that happen to draw maps.
 *
 * ⭐ They are one route because they are one *input*. Note 33: a farmer's drawn boundary, an
 * aerodrome reference point and an overflying aircraft are not three integrations but three
 * shapes of the same thing. Each of these sources produces an `olduvai_core::fusion::
 * Observation`, and the fusion layer combines them. The route that receives them should make
 * that visible rather than hide it behind four files.
 *
 * # ⭐ The obligation: an observation declares what it constrains, not what it knows
 *
 * The single most important thing in note 33:
 *
 * > *"Aircrafts are not a positioning check, but another gps instrument. We do not check any
 * > gps against another gps... the fact that the aeroplane has flown above a point, means
 * > that, we now have a gps track in that direction, thats all."*
 *
 * ⚠️ So `constrains` below is not documentation. It is the shape of the `Observation` this
 * source may produce, and it is the thing that stops a flight track being flattened into a
 * point. A `corridor` says the participant is near a line and says **nothing** about where
 * along it. Anyone wiring a provider here who returns a lat/lng for a flight has discarded
 * the only honest part of the reading.
 *
 * # ⚠️ No source here is a check on any other
 *
 * There is no reference source in this table and there is not going to be one. Every entry
 * carries a `sigma` — its admitted noise — and the filter weights by that. A route that
 * compared two of these and picked a winner would be implementing verification, which is a
 * category error here, and it would also be admissibility logic in the BFF, which
 * `lib/api/upstream.js` forbids outright.
 *
 * # Where the arithmetic lives
 *
 * Not here. `olduvai_core::fusion::Estimate::update` is the only implementation of the
 * update step. This route forwards; it does not fold.
 *
 * ⚠️ **This paragraph used to claim the update was "reached natively by the server and through
 * WASM by this browser", and the second half was false.** `crates/olduvai-wasm` exports eleven
 * functions — `encode`, `decode`, `agent_check`, `water_fill`, `accept_proposal` and friends —
 * and **none of them comes from `fusion` or `orbit`**. There is also no built wasm package
 * anywhere under `web/`: no `pkg/`, no `.wasm`, no `wasm-pack` step in `package.json`. The
 * browser folds nothing today; every fold happens in the server process.
 *
 * ⭐ Recorded rather than quietly deleted because of how the sentence came to be written: it
 * described the intended design, in the present tense, at a time when the design was the only
 * thing that existed. That is the failure mode note 34 §5 named in a different layer — a
 * sentence nothing type-checks — and here it would have sent a reader hunting for a WASM call
 * that is not there. If `fusion` is ever exported and a package is built into `web/`, the
 * original sentence becomes true and this warning comes out.
 */

/**
 * The declared observation sources.
 *
 * ⭐ `constrains` matches an `Observation` variant in `olduvai-core` — `fix`, `corridor` or
 * `within` — with no exceptions. It used to carry `overpass` for the satellite source, which
 * was a category error hiding in a table: an overpass is a *computation about a window*, not
 * an observation of the participant, and `crates/olduvai-server/src/routes.rs` refuses it. The
 * distinction survives in the source's `note`, where it belongs, rather than in a field the
 * server validates against.
 *
 * `sigma` is the source's honest one-sigma error in metres, or a range where it depends on
 * the reading. ⚠️ Stated here as prose rather than as a number the code uses: the real value
 * arrives per-reading from the provider, and a constant in the BFF would be a threshold in
 * the BFF.
 */
const SOURCES = {
  terrain: {
    label: "Terrain",
    constrains: "within",
    source: "asserted",
    units: { elevation: "m", slope: "deg", resolution: "m" },
    envKey: "OLDUVAI_TERRAIN_API_KEY",
    sigma: "half the tile's characteristic width, treated as one sigma",
    note:
      "Elevation and slope under the holding. ⚠️ A terrain tile constrains position only as a region — it says the holding is somewhere within the tile, at the tile's own resolution. A 30 m DEM cell and a 90 m one are different observations, and the resolution must arrive with the reading rather than be assumed. Whether a tile is fine enough to distinguish two neighbouring holdings is decided by footprint::Reading::is_distinguishing_for, not here.",
  },
  satellites: {
    label: "Satellites",
    // ⚠️ `within`, not `overpass` — corrected once the upstream route existed to disagree
    // with. An overpass is not an observation of the participant at all; it is the window in
    // which a sensor could have seen them. What enters the log is the *reading taken during*
    // that window, and a reading covers ground, so it is a region. `crates/olduvai-server/
    // src/routes.rs` enforces this, and while it stood as `overpass` here this route was
    // telling anyone wiring a provider to send a shape that would be refused with 422.
    constrains: "within",
    // ⭐ Not `asserted`. This is the one entry in the table that produces evidence, and the
    // reason is the whole "public feed in, our computation out" argument: the element set and
    // the timestamp go in the ledger, the arithmetic is published, so anyone can redo it and
    // get our bytes. A third party's *retrieval* from the same satellite would be `asserted`.
    source: "instrument",
    // ⭐ `dop` is declared because the server now reports it, and a figure the page draws must
    // be one the declaration has named. ⚠️ Its unit is the absence of one: a dilution of
    // precision is a ratio — position error per unit of ranging error — and writing "m" here
    // would be the exact misreading the note below exists to prevent.
    units: { elevation: "deg", azimuth: "deg", range: "km", dop: "ratio" },
    envKey: null,
    sigma: "propagation error grows with age of the element set",
    /**
     * ⚠️ **The second half of this note is new, and it is a correction to a plan rather than a
     * feature.** `notes/40` §3.1 scheduled *"DOP into the satellites rail — replaces the
     * hardcoded sigma"*, expecting a satellite-positioning sigma of 25 m in `seed.rs`. There is
     * none. The only 25 there is the 25 km across-track tolerance of the **flights** corridor,
     * which no sky geometry bears on; and the satellites that would make a DOP a statement
     * about a GNSS fix — GPS, Galileo — are vendored but never propagated, because their orbits
     * are beyond the near-earth model `olduvai-core::orbit` implements and it refuses them
     * rather than approximating.
     *
     * ⭐ So what is reported is the geometry of the satellites actually listed, labelled as
     * that. The server sends `sky.ranging: false` and the count of element sets it refused, and
     * `pages/dashboard/satellites.js` renders both next to the figure — the number is never
     * shown without the sentence saying what it is not.
     */
    note:
      "What passes overhead, propagated from published two-line elements by olduvai-core::orbit. ⚠️ An overpass is not itself a position observation of the participant — it is the window in which a sensor could have seen them. It becomes an observation only when a reading is taken during that window, and that reading carries its own footprint. ⚠️ The dilution of precision shown with the pass list describes how those listed satellites are spread across the sky. It is not your receiver's DOP and implies no accuracy in metres: the satellites listed are low orbiters that broadcast no ranging signal, and the navigation constellations a receiver does range against are beyond the propagator and are not among them.",
  },
  /**
   * ⚠️ **Rewritten to describe what this source actually is now, which is not what it said.**
   *
   * Every field below except `constrains` described an **ADS-B track feed**: `source:
   * "instrument"`, an `envKey` of `OLDUVAI_ADSB_API_KEY`, and a note about *"the two reported
   * points are a sample of a flight path"*. That was an accurate description of an integration
   * that does not exist — the key is unset in every environment and nothing ever read a track.
   *
   * ⭐ What `crates/olduvai-server/src/seed.rs` now folds is the probe `notes/38-direction.md`
   * §3.2 names instead: the **two nearest aerodromes**, from a vendored OpenFlights list. Two
   * aerodromes define a line, and the traffic between them crosses it — so the shape is
   * unchanged and everything else about the source is different.
   *
   * ⚠️ The old wording was not merely stale, it was the specific kind of stale that misleads: a
   * reader seeing `instrument` beside a corridor would conclude an aircraft had been tracked
   * overhead. **Nothing here observed an aircraft.** A published runway coordinate is an
   * assertion by a community database, which is `third_party` — the same ruling `cell` already
   * carries below, for the same reason.
   */
  flights: {
    label: "Flights",
    // ⭐ Unchanged, and the one field that survived the rewrite intact. A corridor withholds
    // along-track position by construction, which is exactly why an aerodrome pair may be folded
    // at all: note 38 §3.2 forbids the airport hop collapsing into a `fix`, because *"an
    // aerodrome's coordinate is the aerodrome's position, not the participant's, and folding it
    // as a `fix` would drag the estimate onto a runway"*.
    constrains: "corridor",
    // ⚠️ `third_party`, not `instrument`. See the block comment above — OpenFlights asserts where
    // a runway is; no device was read. `provenance.rs` orders `ThirdParty` below `Instrument`
    // deliberately and that ordering "must not be reordered casually".
    source: "third_party",
    // ⚠️ No `track` or `altitude`: neither is observed. An aerodrome pair yields two catalogued
    // points and the across-track tolerance of the lane between them.
    units: { separation: "m", distance: "km" },
    // ⭐ `null` — the corridor is computed from a list compiled into the binary, so there is no
    // credential to wait on and the `no-provider` gate must not fire. While this named
    // `OLDUVAI_ADSB_API_KEY` (unset everywhere), a working rail would still have reported
    // "no provider configured" on any upstream hiccup, sending someone to buy a feed the page
    // does not use.
    envKey: null,
    sigma:
      "25 km across track, and along-track is unconstrained by construction — deliberately loose, because a route between two fields is not a measured track",
    note:
      "⭐ The two nearest aerodromes, from the vendored OpenFlights list, taken as the ends of a lane. A corridor is a direction, not a place: it says the holding lies near the line and says nothing about where along it, and the constraint extends beyond both ends because the two points are endpoints of a route rather than of the traffic using it. ⚠️ No aircraft was observed and none is claimed — there is no ADS-B feed here. What is folded is a published runway pair, which is a third party's assertion about geography, not a reading off an instrument.",
  },
  /**
   * ⭐ Added because the GPS entry above is the only `fix` source, and it answers for nobody
   * who cannot get a GPS fix — indoors, under cloud, on a feature phone, or with location
   * services switched off. In every one of those cases each page falls back to the uninformed
   * 200 km prior, which is the state the participant reported as *"the system does not know my
   * position"*. A 3 km tower fix is not a good position and is enormously better than none.
   */
  cell: {
    label: "Cell tower",
    // ⭐ `fix`, the same variant GPS produces — a point with a sigma, not a new shape. The
    // difference between the two is entirely in the sigma, which is what the filter weights
    // by, so no special case is needed anywhere downstream for a coarse fix to behave
    // correctly against a fine one.
    constrains: "fix",
    /**
     * ⚠️ **`third_party`, not `instrument`, and the distinction is the point of the field.**
     *
     * `provenance.rs` documents `Instrument` as *"read from a device: a scale, a sensor, a GPS
     * trace"* and `ThirdParty` as *"attested by another participant with no stake in this
     * transaction"*. Nothing here reads a device. A handset reports which mast it is attached
     * to, and OpenCellID — a crowd-sourced database — asserts where that mast stands. That is
     * an attestation, and the enum's ordering places it below `Instrument` deliberately.
     *
     * ⚠️ Recording it as `instrument` would rank a database lookup level with a GPS trace in
     * the evidential ordering the enum doc warns "must not be reordered casually". This is
     * precisely the case that ordering was authored to separate.
     */
    source: "third_party",
    units: { latitude: "deg", longitude: "deg", range: "m" },
    // ⚠️ An array, not a string: the supplied key is spelled `OPENCELL_ID_API_KEY` and this
    // file was written against `OPENCELLID_API_KEY`. `lib/api/opencellid.js` documents why both
    // are accepted rather than one being declared canonical. If they disagreed, this page would
    // report "no provider" for a key that the client can read — the worst of both.
    envKey: ["OPENCELLID_API_KEY", "OPENCELL_ID_API_KEY"],
    sigma: "half the tower's reported cell radius, floored at 1 m — typically 1 to 10 km",
    note:
      "A position derived from the cell tower a handset is attached to, via OpenCellID. ⚠️ It locates the *tower*, not the participant: a mast serves everyone in its cell, so the honest reading is 'somewhere within a few kilometres of this mast'. The reported cell radius is halved before use as a sigma, because a radius is closer to a bound than to a standard deviation and an overconfident coarse fix would outweigh a genuine GPS one and drag the estimate onto a mast.",
  },
  gps: {
    label: "GPS",
    constrains: "fix",
    source: "instrument",
    units: { latitude: "deg", longitude: "deg", accuracy: "m" },
    envKey: null,
    sigma: "as reported by the receiver, floored at 1 m",
    note:
      "Fixes recorded on a handset or receiver, each with the accuracy the device reported. ⚠️ A receiver claiming centimetre accuracy over a farm is floored at one metre before use: such a claim takes the filter's gain to 1.0 and erases every other observation, and a source claiming it is more likely misconfigured than exceptional.",
  },
};

/**
 * Is a source's credential present?
 *
 * ⚠️ `envKey` may be a single name or a list of accepted spellings. The list exists because a
 * key supplied under one name and read under another is invisible from both sides — each file is
 * internally consistent — and the page then reports `no-provider` for a credential that was
 * given. `lib/api/opencellid.js` carries the full account; this is the enforcement of it.
 */
function keyPresent(envKey) {
  const names = Array.isArray(envKey) ? envKey : [envKey];
  return names.some((n) => {
    const v = process.env[n];
    return typeof v === "string" && v.trim().length > 0;
  });
}

export default async function handler(req, res) {
  // ⚠️ `POST` is accepted now that `/v1/observe/:source` exists upstream. The two verbs are
  // the write and the read of one resource, which is why they share a path here as they do
  // there — a separate `/submit` route would suggest two resources and invite the two to
  // drift apart on which source may produce which shape.
  if (methodNotAllowed(req, res, "GET", "POST")) return;

  const { source } = req.query;
  const spec = SOURCES[source];

  if (!spec) {
    return fail(
      res,
      404,
      "unknown_source",
      `No observation source named "${source}". Known sources: ${Object.keys(SOURCES).join(", ")}.`
    );
  }

  if (requireSession(req, res)) return;

  // ⭐ The sky over a profile's place (`at=lat,lon`), for the satellites source alone.
  //
  // The rail's own question is *what does this source say about where I am*, and answering it
  // folds a region into the participant's log. A profile's place is declared, may be in
  // another country, and says nothing about where the participant is; so it is asked of a
  // different server route, `/v1/sky`, which computes and folds nothing
  // (`crates/olduvai-server/src/routes.rs`). The answer has the same `detail`, no readings,
  // and `centre.declared: true`.
  if (source === "satellites" && req.method === "GET" && req.query.at !== undefined) {
    const place = parsePlaceParam(String(req.query.at));
    if (!place) {
      return fail(res, 422, "invalid_place", "`at` is a latitude and a longitude: \"lat,lon\".");
    }
    const sky = await forward(`/v1/sky?lat=${place.latitude}&lon=${place.longitude}`, { headers: authHeaders(req) });
    const declaration = {
      source: spec.source,
      label: spec.label,
      constrains: null,
      sigma: spec.sigma,
      units: spec.units,
      readings: [],
      note:
        "What is above the profile's place now, propagated from published two-line elements by olduvai-core::orbit for an observer standing there. ⚠️ The place is declared, not observed: this says nothing about where you are, and nothing here enters your position log. ⚠️ The dilution of precision describes how the listed satellites are spread across the sky. It is not a receiver's and implies no accuracy in metres: the satellites listed are low orbiters that broadcast no ranging signal.",
      centre: { latitude: place.latitude, longitude: place.longitude, sigma_m: null, declared: true },
    };
    if (sky.ok) {
      return res.status(200).json({ ok: true, data: { readings: [], detail: sky.data, declaration } });
    }
    if (sky.status >= 400 && sky.status < 500 && sky.data?.reason) {
      return res.status(sky.status).json({ ok: false, ...sky.data });
    }
    return notImplemented(res, {
      blockedBy: "upstream-unreachable",
      note: "The sky over a place is computed by olduvai-server, which did not answer. This is an outage, not a statement about the sky.",
      upstream: sky.reason,
      declaration,
    });
  }

  const result = await forward(`/v1/observe/${source}`, {
    method: req.method,
    body: req.method === "POST" ? req.body : undefined,
    headers: authHeaders(req),
  });

  if (result.ok) {
    /**
     * ⭐ The upstream body passes through with the declared facts about the source attached.
     * Those facts are prose and units — what a reader needs to interpret a reading — and they
     * are the only thing this route adds. It does not touch `estimate`, `readings`, or any
     * number the server computed.
     *
     * # ⚠️ Why this is wrapped in `{ok, data}`, and why it was not
     *
     * This returned the payload **bare** — no `ok` — while every other route in the BFF answers
     * `{ok: true, data}` on success (`feeds/[feed].js`) or `{ok: false, …}` on failure (`fail`,
     * `notImplemented` in `lib/api/upstream.js`). `RailPage` branches on exactly that field:
     *
     * ```js
     * body.ok ? { status: "ready", data: body.data } : { status: "blocked", body }
     * ```
     *
     * ⭐ So a **successful** observe response — readings and all — fell into the `blocked`
     * branch and rendered a gate. That is the worst possible direction for this bug to point:
     * the failure is silent, it looks exactly like an honest empty, and it survives any amount
     * of correct work upstream. The satellites and flights rails could have been answering
     * perfectly and the pages would still have reported that nothing was ingested.
     *
     * ⚠️ Fixed here rather than in `RailPage` deliberately. Loosening the component to accept a
     * bare body would make *every* route's contract optional, and the next route to forget the
     * envelope would then fail somewhere else instead — this route is the one outlier and the
     * convention it broke is the one worth keeping.
     */
    return res.status(result.status).json({
      ok: true,
      data: {
        ...result.data,
        declaration: {
          source: spec.source,
          label: spec.label,
          constrains: spec.constrains,
          sigma: spec.sigma,
          units: spec.units,
          // ⭐ Carried so the declaration's "Readings" row counts what actually came back,
          // rather than reporting `none` beside a list the page is drawing.
          readings: result.data?.readings ?? [],
          ...(result.data?.declaration ?? {}),
        },
      },
    });
  }

  // ⚠️ A rejection the server *authored* is forwarded verbatim rather than being flattened
  // into a gate. `wrong_shape` and `incoherent_observation` are answers, and turning them into
  // "not implemented yet" would tell a provider being wired up that the feature is missing
  // when in fact their reading was refused for a stated reason.
  if (result.status >= 400 && result.status < 500 && result.data?.reason) {
    return res.status(result.status).json(result.data);
  }

  // ⚠️ An outage is reported as an outage, and never as a fact about the data.
  //
  // Reaching here with `upstream_unreachable` and reporting `no-observations` would render the
  // headline "Nothing observed yet" — a claim about the log — when the truth is that nothing
  // was asked. A participant with a hundred readings would be told they had none, and the
  // failure would look like an honest epistemic limit, which is the most flattering possible
  // lie about a deployment. The provider gates below describe things genuinely not built; a
  // stopped server is not one of them.
  const unreachable =
    result.reason === Reason.UPSTREAM_UNREACHABLE || result.reason === Reason.UPSTREAM_TIMEOUT;

  /**
   * Sources with no `envKey` need no provider — they are blocked on ingestion instead, and
   * saying "no provider" for them would send someone to configure an API that does not exist.
   *
   * ⚠️ **`no-elements` is gone, because it can no longer be true of a running server.**
   *
   * That branch read `source === "satellites" ? "no-elements" : …`, and it was correct for as
   * long as nothing ingested an element set. `crates/olduvai-server/src/seed.rs` now compiles
   * one in with `include_str!`, which was chosen precisely so *"a deployment cannot half-exist:
   * either the binary has elements or it does not build"*. ⭐ So a server that answered this
   * request at all has elements, and a server that has none does not exist — the only remaining
   * reason to reach here is an outage, which the branch above already names.
   *
   * ⚠️ Leaving it would have been the third instance of the mistake `navigation.js` records
   * twice (`model-too-slow` split from `no-model`, `upstream-unreachable` from
   * `no-observations`): **a gate is read as a diagnosis, so a gate naming the wrong
   * precondition is worse than a vague one, because it is actionable and the action cannot
   * work.** Here it would have told a reader to ingest a TLE set that is already in the binary.
   */
  const gate = unreachable
    ? "upstream-unreachable"
    : spec.envKey
      ? keyPresent(spec.envKey)
        ? null
        : "no-provider"
      : "no-observations";

  return notImplemented(res, {
    blockedBy: gate ?? "no-observations",
    // ⚠️ The source's own note explains why *this source* is hard, which is the wrong thing to
    // say about an outage — it would read as the reason nothing is shown when the reason is
    // that nothing was asked. The note is still worth having under a real gate, where it does
    // explain the block.
    note: unreachable
      ? `${spec.label} readings are folded by olduvai-server, which did not answer. This is an outage, not a statement about what has been observed.`
      : spec.note,
    // ⚠️ The gate is the *fallback*, reached when upstream is unreachable or erroring — not
    // the default path any more. Keeping it means a dead server degrades to an honest "not
    // available" instead of a stack trace, which is the same promise the page already makes.
    upstream: result.reason,
    // Shape-compatible with a live response, so the view renders one way rather than two.
    // ⭐ `constrains` is carried even when empty: it is the fact about this source that does
    // not depend on there being any readings.
    declaration: {
      source: spec.source,
      label: spec.label,
      constrains: spec.constrains,
      sigma: spec.sigma,
      units: spec.units,
      readings: [],
    },
  });
}
