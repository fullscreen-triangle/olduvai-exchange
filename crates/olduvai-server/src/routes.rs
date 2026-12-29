//! The endpoints the web client's BFF forwards to.
//!
//! # ⭐ Why these three exist while the rest are still stubbed
//!
//! The crate doc says the routes stay stubbed until the cohesion gate passes, and that is
//! still true of everything on the address path. These three are not on it, and the argument
//! is `olduvai-core`'s own, made in the crate doc under *"Build order"*:
//!
//! > *"[`fusion`] does not qualify on those grounds, and needs its own argument. ... It stays
//! > behind the gate by stopping short of the step that matters. The module produces a position
//! > and an uncertainty and offers **no** function mapping either to a coordinate, a `Trit`, or
//! > an `Address`."*
//!
//! ⚠️ So the test these routes must keep passing is not "do they touch positions" — they do —
//! but **do they expose anything that maps a position to a coordinate, a trit or an address**.
//! They do not, and nothing may be added here that does. `Estimate::extent` is deliberately
//! not on the wire: it is the *guard's* input, and putting it on a JSON response would invite
//! a client to treat it as a coordinate precursor rather than as an admissibility argument.
//!
//! # ⚠️ Transport only, and the mechanical test for it
//!
//! Same test `positions.rs` applies to itself: **no floating-point arithmetic on a position or
//! a sigma appears in this file.** Every number in every response below is read straight off an
//! [`Estimate`] that `olduvai_core::fusion` produced. If a `*`, `/` or `sqrt` ever appears near
//! a coordinate here, a second implementation has been born.
//!
//! ⭐ That is why [`estimate_body`] hands back `sigma_m` rather than, say, a radius in
//! kilometres: the conversion is arithmetic, and arithmetic on a sigma is the exact thing this
//! file is forbidden to do. A client that wants kilometres divides by a thousand itself, and
//! has the unit name in `units` to tell it what it divided.
//!
//! # What a blocked response looks like from up here
//!
//! Nothing here returns a 503. The BFF does that, from its own manifest, when this server is
//! unreachable or answers with an error. ⭐ An **empty** answer from these routes is not an
//! error and must not be shaped like one: a participant with no observations has an
//! `Estimate::uninformed`, which is a real estimate carrying a 200 km sigma, and `200 km` is
//! the encoding of *we do not know where you are* rather than a missing value.
//!
//! ⚠️ The one thing that would break that is returning `200 OK` with nulls. Then the client
//! could not tell "no observations" from "the field was omitted", and the honest 200 km would
//! be the first casualty.

use std::sync::{Arc, RwLock};

use axum::{
    extract::{Path, Query, State},
    http::{HeaderMap, StatusCode},
    Json,
};
use olduvai_core::fusion::{Estimate, Observation, MIN_SIGMA_M, UNINFORMED_SIGMA_M};
use olduvai_core::orbit::{Geodetic, Tle, Utc};
use serde_json::{json, Value};

use crate::participant::Participant;
use crate::positions::Positions;
use crate::seed;

/// Shared server state.
///
/// ⚠️ An `RwLock` over an in-memory map, which is the honest shape for what this is: a
/// process-lifetime cache with no persistence. The log is supposed to be the truth and a
/// truth that dies with the process is not one — ⭐ but the missing piece is the *ledger*,
/// not a database, and reaching for Postgres now would be building the wrong durable thing.
/// [`Positions`] keeps the full log precisely so that whatever persists it later can replay
/// it and get the same fold.
#[derive(Clone, Default)]
pub struct AppState {
    positions: Arc<RwLock<Positions>>,
}

impl AppState {
    pub fn new() -> AppState {
        AppState {
            positions: Arc::new(RwLock::new(Positions::new())),
        }
    }
}

impl std::fmt::Debug for AppState {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("AppState").finish_non_exhaustive()
    }
}

/// The failure shape. Matches what the BFF's `forward` already expects to parse.
fn error(status: StatusCode, reason: &str, detail: &str) -> (StatusCode, Json<Value>) {
    (status, Json(json!({ "reason": reason, "detail": detail })))
}

/// ⚠️ Where a participant's fold starts when they have no observations yet.
///
/// **Authored, and not a position claim.** `Estimate::uninformed` pairs it with
/// [`UNINFORMED_SIGMA_M`] — 200 km — so the first real observation moves the estimate almost
/// entirely to itself; the core's own test `the_prior_does_not_compete_with_a_real_observation`
/// is the guarantee. It is here rather than in core because "which country is this deployment
/// serving" is a deployment fact, not a mathematical one.
///
/// ⭐ It is reported on the wire as `seed`, distinct from `at`, so nobody reads the seed as an
/// observation. When `observation_count` is zero, `at` *is* the seed and the response says so.
const SEED: Geodetic = Geodetic {
    latitude: -19.0154,
    longitude: 29.1549,
    altitude_km: 0.0,
};

// ---------------------------------------------------------------------------
// GET /v1/position
// ---------------------------------------------------------------------------

/// The fused estimate for the calling participant.
///
/// ⭐ Answers `200` even with no observations. See the module doc: the uninformed prior is a
/// result, not an absence, and the `rests_on_observation: false` plus the 200 km sigma say
/// everything a 503 would have said while remaining shape-compatible with a live answer.
pub async fn position(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    let participant = require_participant(&headers)?;

    let positions = state.positions.read().expect("positions lock");
    let estimate = positions
        .estimate(participant.key())
        .unwrap_or_else(|| Estimate::uninformed(SEED));

    // ⚠️ Checked on read, not assumed. `Positions::verify` refolds the log and compares
    // exactly; a mismatch means the incremental path has diverged from the definition, which
    // is a bug rather than a condition to handle — so it is reported rather than smoothed
    // over. The estimate is still returned: refusing to answer would hide the discrepancy
    // from the only person positioned to notice it.
    let consistent = positions.verify(participant.key());
    let count = positions
        .log(participant.key())
        .map(<[_]>::len)
        .unwrap_or(0);

    Ok(Json(json!({
        "estimate": estimate_body(&estimate),
        "declaration": declaration_body(&estimate),
        "log_length": count,
        "cache_consistent": consistent,
    })))
}

// ---------------------------------------------------------------------------
// POST /v1/observe/:source
// ---------------------------------------------------------------------------

/// One reading from one source, appended to the participant's log.
///
/// # ⭐ Why the source is in the path and the shape is in the body
///
/// The path segment says *where the reading came from*; the `kind` tag inside the observation
/// says *what it constrains*. Those are genuinely different questions and collapsing them
/// would lose the interesting case: a flight track and a farmer's drawn boundary are different
/// sources, but a terrain tile and that drawn boundary are the same *shape* — both are
/// `within`.
///
/// ⚠️ So this route checks that the pair is one the source is allowed to produce, and rejects
/// the rest. Without that check, a caller wiring the flights provider could post a `fix` and
/// the filter would fold it isotropically — silently inventing the along-track position that
/// `Corridor` exists to withhold. That is not a hypothetical: it is the single mistake note 33
/// is written to prevent, and it would produce a *tighter* sigma, so it would look like an
/// improvement.
pub async fn observe(
    State(state): State<AppState>,
    Path(source): Path<String>,
    headers: HeaderMap,
    Json(observation): Json<Observation>,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    let participant = require_participant(&headers)?;

    let allowed = allowed_shapes(&source).ok_or_else(|| {
        error(
            StatusCode::NOT_FOUND,
            "unknown_source",
            &format!(
                "No observation source named \"{source}\". Known sources: {}.",
                SOURCES
                    .iter()
                    .map(|(n, _)| *n)
                    .collect::<Vec<_>>()
                    .join(", ")
            ),
        )
    })?;

    let shape = shape_of(&observation);
    if !allowed.contains(&shape) {
        return Err(error(
            StatusCode::UNPROCESSABLE_ENTITY,
            "wrong_shape",
            &format!(
                "The \"{source}\" source constrains {}, but this reading is a \"{shape}\". \
                 A source may not submit a shape it cannot observe: folding a track as a point \
                 would invent the along-track position the corridor exists to withhold.",
                allowed.join(" or ")
            ),
        ));
    }

    // ⚠️ Rejected here rather than being allowed through as inert. `Estimate::update` treats an
    // incoherent observation as a no-op, which is right for a log being refolded years later —
    // but at the point of *submission* the caller can still fix it, and accepting it silently
    // would mean a provider misconfiguration shows up as "no readings" rather than as an error.
    if !observation.is_valid() {
        return Err(error(
            StatusCode::UNPROCESSABLE_ENTITY,
            "incoherent_observation",
            "The reading is not a coherent observation: a non-finite coordinate, a negative \
             sigma, or a corridor whose two points coincide and so define no direction.",
        ));
    }

    let mut positions = state.positions.write().expect("positions lock");
    // ⭐ The one call that advances an estimate, and it is a call into core.
    let estimate = positions.observe(participant.key(), SEED, observation);
    let count = positions
        .log(participant.key())
        .map(<[_]>::len)
        .unwrap_or(0);
    let consistent = positions.verify(participant.key());

    Ok(Json(json!({
        "accepted": true,
        "source": source,
        "constrains": shape,
        "estimate": estimate_body(&estimate),
        "declaration": declaration_body(&estimate),
        "log_length": count,
        "cache_consistent": consistent,
    })))
}

// ---------------------------------------------------------------------------
// GET /v1/observe/:source
// ---------------------------------------------------------------------------

/// What this source has contributed to the calling participant's log.
///
/// ⚠️ Filters the participant's *own* log by shape rather than by source, because the log
/// records observations and not their provenance chain. That is a real limitation and it is
/// stated rather than hidden: `terrain` and a farmer's drawn boundary both produce `within`
/// and this endpoint cannot currently tell them apart. Fixing it means the log entries carry
/// their source, which is a change to the core's `Observation` and belongs there, not in a
/// filter here.
pub async fn readings(
    State(state): State<AppState>,
    Path(source): Path<String>,
    headers: HeaderMap,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    let participant = require_participant(&headers)?;

    let allowed = allowed_shapes(&source).ok_or_else(|| {
        error(
            StatusCode::NOT_FOUND,
            "unknown_source",
            &format!("No observation source named \"{source}\"."),
        )
    })?;

    // ⭐ The seed sources ingest here, before the read, and the ordering is the whole
    // argument. See `seed_source` for why an ingest is a write on a GET.
    let detail = seed_source(&state, &participant, &source);

    let positions = state.positions.read().expect("positions lock");
    let readings: Vec<&Observation> = positions
        .log(participant.key())
        .unwrap_or(&[])
        .iter()
        .filter(|o| allowed.contains(&shape_of(o)))
        .collect();

    Ok(Json(json!({
        "source": source,
        "constrains": allowed,
        "readings": readings,
        // ⚠️ Present only for the two seeded sources, and it names what was computed
        // rather than restating the reading. A satellite pass list and an aerodrome pair are
        // facts a reader can check against an almanac and a map; the folded region and corridor
        // are not, on their own, legible as either.
        "detail": detail,
    })))
}

/// Fold this source's own reading into the participant's log, and describe what produced it.
///
/// # ⭐ Why an ingest happens on a GET, which is not something to do casually
///
/// `readings` answers by filtering the participant's log by shape. So a computed reading that
/// is *not* in the log cannot be reported by it — and reporting one outside the log would be
/// worse than not reporting it at all: the page would show a reading beside an estimate that
/// reading never influenced, which is exactly the divergence [`Positions::verify`] exists to
/// detect. A displayed reading and a folded reading have to be the same object.
///
/// The alternative was a background task folding these on a timer. That is the better design
/// eventually and it is not available now: there is no scheduler, no persistence, and
/// [`Positions`] is in-memory, so a timer would fold readings for participants who are not
/// there and lose them on restart. A GET is a participant asking *what does this source say
/// about me right now*, and answering it truthfully means computing it and folding it.
///
/// # ⚠️ Idempotency, and why it is keyed on the log rather than a flag
///
/// A rail page refetches on every navigation and on every `olduvai:position-recorded` event.
/// Folding a fresh region each time would shrink sigma by a factor no measurement earned —
/// the same multiple-counting error `seed::satellite_observation` refuses *within* one call.
/// So this folds at most one observation of this source's shape per participant, and detects
/// that by asking the log, not by keeping a side table of who has been seeded. A side table
/// would be a second source of truth about the log's contents, and the two would drift.
///
/// ⚠️ Returns `None` for every source but the two seeded ones, and for a participant whose
/// position is still the uninformed prior — centring a swath on [`SEED`] would report
/// satellites over Zimbabwe to a reader in Lisbon, which is a fabrication with a real number
/// attached.
fn seed_source(state: &AppState, participant: &Participant, source: &str) -> Option<Value> {
    let shape = match source {
        "satellites" => "within",
        "flights" => "corridor",
        _ => return None,
    };

    // ⚠️ Read lock first, dropped before the write. Taking the write lock unconditionally would
    // serialise every GET on the two seeded rails behind one another for no reason, and the
    // common case after the first call is "already seeded, nothing to do".
    let (centre, already) = {
        let positions = state.positions.read().expect("positions lock");
        let estimate = positions.estimate(participant.key())?;
        // ⭐ The gate. A zero count means no observation has been folded, so there is no
        // measured place to centre on and any region drawn here would be about the `SEED`
        // constant rather than about the participant.
        if estimate.observation_count == 0 {
            return None;
        }
        let already = positions
            .log(participant.key())
            .unwrap_or(&[])
            .iter()
            .any(|o| shape_of(o) == shape);
        (estimate.at, already)
    };

    // ⚠️ The wall clock, not the estimate's `as_of`. The reading being computed is "what is
    // overhead *now*", and stamping it with the age of the position fix would date a fresh
    // propagation to whenever the participant last recorded one.
    let at = Utc::from_unix(
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_secs_f64())
            .unwrap_or(0.0),
    );

    match source {
        "satellites" => {
            // ⭐ One propagation yields both the pass list and how those passes are arranged, so
            // the geometry reported below is always the geometry of the satellites listed.
            let sky = seed::sky_now(centre, at, MIN_ELEVATION_DEG);
            let passes = &sky.passes;
            let catalogue = seed::catalogue();
            if !already {
                if let Some(obs) = seed::satellite_observation(centre, at, passes) {
                    state.positions.write().expect("positions lock").observe(
                        participant.key(),
                        SEED,
                        obs,
                    );
                }
            }
            // ⭐ Reported whether or not anything was folded this call. The pass list is a fact
            // about the sky at this instant and is true again on the next request; the
            // observation is folded once. Suppressing the detail after the first fold would
            // make a working page look empty on its second visit.
            Some(json!({
                "kind": "overhead",
                "at_julian": at.julian(),
                "min_elevation_deg": MIN_ELEVATION_DEG,
                "sky": sky_body(&sky, catalogue),
                "passes": passes_body(passes),
            }))
        }
        "flights" => {
            let (obs, near) = seed::flight_corridor(centre, at)?;
            if !already {
                state.positions.write().expect("positions lock").observe(
                    participant.key(),
                    SEED,
                    obs,
                );
            }
            Some(json!({
                "kind": "aerodromes",
                "at_julian": at.julian(),
                // ⚠️ Named `airports` and not `flights`: nothing here observed an aircraft, and
                // a key called `flights` carrying two runway coordinates would invite exactly
                // the misreading `seed.rs` was written to avoid.
                "airports": near
                    .iter()
                    .map(|(a, km)| json!({
                        "icao": a.icao,
                        "iata": a.iata,
                        "name": a.name,
                        "latitude": a.at.latitude,
                        "longitude": a.at.longitude,
                        "distance_km": km,
                    }))
                    .collect::<Vec<_>>(),
            }))
        }
        _ => None,
    }
}

/// The elevation below which a satellite is not reported, degrees.
///
/// ⚠️ Authored, and previously an unnamed `10.0` written twice in `seed_source`. It is a
/// reporting threshold rather than a quantity anything is derived from: `seed.rs` records why
/// it was not lowered to fill an empty rail — a pass at 2° *"is behind the treeline and
/// constrains nothing a farmer can use"*. Named so the pass list and the geometry below are
/// visibly computed under one mask.
const MIN_ELEVATION_DEG: f64 = 10.0;

/// The sky's arrangement, read straight off what `olduvai_core::orbit` computed.
///
/// # ⚠️ Why `ranging` is on the wire, and why it is `false`
///
/// A dilution of precision reads as a statement about a GNSS fix, and here it is not one. The
/// satellites this server propagates are low orbiters; every navigation satellite in the
/// vendored file is beyond the near-earth propagator and refused — see `seed::sky_now`, which
/// carries the full account, and the `catalogue` counts beside it. So the figures describe how
/// the *listed* satellites are spread and nothing about any receiver, and the response says
/// so in a field a client can branch on rather than in prose it would have to trust.
///
/// ⭐ `ranging` is derived, not typed: it is true only if no element set was refused as
/// deep-space, which is the condition under which the navigation constellations could have
/// been among the satellites the geometry was computed from. The day core gains the
/// deep-space model this turns over by itself; nobody has to remember to edit a literal.
///
/// ⚠️ Same rule as the rest of this file: every number below is copied from a struct that
/// core or `seed` produced. There is no `sigma` here because there is none to report — a DOP
/// becomes metres only when multiplied by a ranging error, and that multiplication is
/// arithmetic on a sigma, which lives in core and which nothing has a ranging error to feed.
fn sky_body(sky: &seed::Sky, catalogue: seed::Catalogue) -> Value {
    json!({
        "mask_deg": sky.mask_deg,
        "above_horizon": sky.above_horizon,
        "above_mask": sky.passes.len(),
        // ⚠️ How many of the satellites the geometry rests on were propagated from elements
        // past `Tle::MAX_USEFUL_AGE_DAYS`. The element set is compiled into the binary, so it
        // ages with the build: on a deployment older than a fortnight this equals `above_mask`,
        // and the figures below describe an arrangement the real sky has since left. Reported
        // rather than acted on here — whether a stale sky should yield no geometry at all is a
        // rule about admissibility, and belongs in core beside `Position::precision`.
        "stale_elements": sky
            .passes
            .iter()
            .filter(|p| !Tle::is_within_useful_age(p.element_age_days))
            .count(),
        "max_useful_age_days": Tle::MAX_USEFUL_AGE_DAYS,
        // ⚠️ `null`, not zeros and not a large sentinel, when there is no geometry: fewer than
        // four satellites above the mask, or an arrangement core declined as degenerate.
        "dop": sky.dop.map(|d| json!({
            "gdop": d.gdop,
            "pdop": d.pdop,
            "hdop": d.hdop,
            "vdop": d.vdop,
            "tdop": d.tdop,
            "used": d.used,
            "visible": d.visible,
        })),
        "ranging": catalogue.deep_space == 0,
        "catalogue": {
            "parsed": catalogue.parsed,
            "near_earth": catalogue.near_earth,
            "deep_space_refused": catalogue.deep_space,
        },
    })
}

/// The pass list as it goes on the wire, one row per satellite above the mask.
fn passes_body(passes: &[seed::Overhead]) -> Vec<Value> {
    passes
        .iter()
        .map(|p| {
            json!({
                "catalog_number": p.catalog_number,
                "elevation_deg": p.elevation_deg,
                "azimuth_deg": p.azimuth_deg,
                "range_km": p.range_km,
                "element_age_days": p.element_age_days,
                // ⚠️ Core's verdict, not a comparison made here. Past the useful age
                // `orbit::Position::precision` collapses to unknown — the elements "no
                // longer describe the orbit at all" — and a row drawn without this flag
                // looks exactly like one propagated from this morning's set.
                "elements_fresh": Tle::is_within_useful_age(p.element_age_days),
            })
        })
        .collect()
}

// ---------------------------------------------------------------------------
// GET /v1/sky?lat=&lon=
// ---------------------------------------------------------------------------

/// What is above a **declared** place now: the same pass list and sky geometry the satellites
/// rail reports, for an observer standing where the caller says.
///
/// # ⭐ Why this is its own route and not a parameter of `GET /v1/observe/satellites`
///
/// That route answers *what does this source say about where I am*: it is centred on the
/// participant's folded position and, on its first call, folds a region into their log
/// ([`seed_source`]). A profile (notes 48 and 54) names a place the participant **declared**:
/// a field they farm, a depot, a market. It may be in another country from where they are
/// sitting. Asking the sky above it is a computation about that place and says nothing about
/// where the participant is, so it must not touch their log. Same reasoning as
/// [`aerodromes`], and `the_sky_over_a_declared_place_folds_nothing` holds it to that.
///
/// # ⚠️ What is and is not checked about the place
///
/// A latitude within ±90 and a longitude within ±180, both finite. The altitude is taken as
/// zero: the caller has none to give that this server could check, and at the ranges of a low
/// orbiter a few hundred metres of ground move an elevation angle by hundredths of a degree.
/// Anything else is `422`, with the reason. There is no default place: an absent or unreadable
/// coordinate answered with the sky over [`SEED`] would be a confident list about a country
/// nobody asked for.
///
/// The body is `detail` of the satellites rail without the fold: `kind`, `at_julian`,
/// `min_elevation_deg`, `sky`, `passes`, plus the `observer` it was computed for and
/// `declared: true`, so a client cannot mistake it for the observed one.
pub async fn sky(
    headers: HeaderMap,
    Query(query): Query<std::collections::HashMap<String, String>>,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    require_participant(&headers)?;

    let read = |name: &str, limit: f64| -> Result<f64, (StatusCode, Json<Value>)> {
        query
            .get(name)
            .and_then(|v| v.trim().parse::<f64>().ok())
            .filter(|v| v.is_finite() && v.abs() <= limit)
            .ok_or_else(|| {
                error(
                    StatusCode::UNPROCESSABLE_ENTITY,
                    "invalid_place",
                    &format!("`{name}` must be a number of degrees within ±{limit}."),
                )
            })
    };
    let observer = Geodetic {
        latitude: read("lat", 90.0)?,
        longitude: read("lon", 180.0)?,
        altitude_km: 0.0,
    };

    let at = now_utc();
    let sky = seed::sky_now(observer, at, MIN_ELEVATION_DEG);
    Ok(Json(json!({
        "kind": "overhead",
        "declared": true,
        "observer": { "latitude": observer.latitude, "longitude": observer.longitude },
        "at_julian": at.julian(),
        "min_elevation_deg": MIN_ELEVATION_DEG,
        "sky": sky_body(&sky, seed::catalogue()),
        "passes": passes_body(&sky.passes),
    })))
}

// ---------------------------------------------------------------------------
// POST /v1/orbit/track
// ---------------------------------------------------------------------------

/// ⚠️ The most samples one track may hold. Authored, and it is a page length: two days of a
/// low orbiter at one sample a minute is 2,880, and a scene drawn from more than a few
/// thousand points per satellite gains nothing a reader can see.
const MAX_TRACK_SAMPLES: usize = 3000;

/// What a caller sends to have a track computed.
#[derive(Debug, serde::Deserialize)]
pub struct TrackRequest {
    /// The two lines of an element set, as published.
    line1: String,
    line2: String,
    /// The first and last instant, as Unix seconds.
    from_unix: f64,
    to_unix: f64,
    /// Seconds between samples.
    step_s: f64,
    /// A place to give each sample its elevation above, when both are present.
    lat: Option<f64>,
    lon: Option<f64>,
}

/// Where a satellite is at each of a run of instants, propagated from elements **the caller
/// supplies**.
///
/// # ⭐ Why the elements come in the request
///
/// The element set compiled into this binary (`data/sky.tle`) is static: it is right for the
/// weeks around the day it was vendored and wrong by tens of kilometres a month later
/// ([`Tle::MAX_USEFUL_AGE_DAYS`]). A scene of *this week's* passes needs this week's elements,
/// and those are public. So the caller fetches them, hands both lines over, and gets back
/// what `olduvai_core::orbit` makes of them. The arithmetic stays here, where it is published
/// and tested; the elements and the instants are in the request, so anyone can redo it.
///
/// # What is refused, each with its reason
///
/// Lines that are not an element set (the parser's own sentence); a window that is empty,
/// backwards or not finite; a step under one second; more than [`MAX_TRACK_SAMPLES`] samples;
/// an orbit beyond the near-earth model; and a propagation that fails at any instant.
/// Nothing is truncated to fit: a track with samples silently dropped from its end would look
/// like a satellite that stopped.
///
/// ⚠️ `fresh` is false when either end of the window is further than
/// [`Tle::MAX_USEFUL_AGE_DAYS`] from the elements' epoch. The samples are still returned, with
/// the age at both ends, so the caller can say how old the elements were; it must not draw
/// such a track as if it were known to the kilometre.
///
/// Folds nothing and reads no log: it is a computation about a satellite.
pub async fn orbit_track(
    headers: HeaderMap,
    Json(req): Json<TrackRequest>,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    require_participant(&headers)?;
    let unprocessable = |reason: &str, detail: &str| error(StatusCode::UNPROCESSABLE_ENTITY, reason, detail);

    let tle = Tle::parse(req.line1.trim_end(), req.line2.trim_end())
        .map_err(|e| unprocessable("invalid_elements", &e.to_string()))?;
    if !(req.from_unix.is_finite() && req.to_unix.is_finite() && req.to_unix > req.from_unix) {
        return Err(unprocessable(
            "invalid_window",
            "`from_unix` and `to_unix` must be finite, and the second later than the first.",
        ));
    }
    if !(req.step_s.is_finite() && req.step_s >= 1.0) {
        return Err(unprocessable("invalid_step", "`step_s` must be at least one second."));
    }
    let count = ((req.to_unix - req.from_unix) / req.step_s).floor() as usize + 1;
    if count > MAX_TRACK_SAMPLES {
        return Err(unprocessable(
            "too_many_samples",
            &format!(
                "This window and step make {count} samples; a track holds at most {MAX_TRACK_SAMPLES}. \
                 Ask for a shorter window or a longer step."
            ),
        ));
    }
    if tle.is_deep_space() {
        return Err(unprocessable(
            "beyond_model",
            "This orbit's period is beyond the near-earth model the propagator implements.",
        ));
    }
    let observer = match (req.lat, req.lon) {
        (Some(lat), Some(lon)) if lat.is_finite() && lon.is_finite() && lat.abs() <= 90.0 && lon.abs() <= 180.0 => {
            Some(Geodetic { latitude: lat, longitude: lon, altitude_km: 0.0 })
        }
        (None, None) => None,
        _ => {
            return Err(unprocessable(
                "invalid_place",
                "`lat` and `lon` must both be given, in degrees within ±90 and ±180, or both left out.",
            ))
        }
    };

    let round = |v: f64, places: i32| {
        let k = 10f64.powi(places);
        (v * k).round() / k
    };
    let mut samples = Vec::with_capacity(count);
    for i in 0..count {
        let unix = req.from_unix + i as f64 * req.step_s;
        let at = Utc::from_unix(unix);
        let position = olduvai_core::orbit::propagate(&tle, at)
            .map_err(|e| unprocessable("not_propagated", &e.to_string()))?;
        let mut sample = vec![
            json!(round(unix, 3)),
            json!(round(position.geodetic.latitude, 5)),
            json!(round(position.geodetic.longitude, 5)),
            json!(round(position.geodetic.altitude_km, 3)),
        ];
        if let Some(observer) = observer {
            let look = olduvai_core::orbit::look_angles(observer, &position, at);
            sample.push(json!(round(look.elevation, 2)));
        }
        samples.push(Value::Array(sample));
    }
    let age_from = tle.age_days(Utc::from_unix(req.from_unix));
    let age_to = tle.age_days(Utc::from_unix(req.to_unix));
    Ok(Json(json!({
        "kind": "track",
        "catalog_number": tle.catalog_number,
        "epoch_julian": tle.epoch_julian(),
        "period_minutes": tle.period_minutes(),
        "age_days": { "from": age_from, "to": age_to },
        "fresh": Tle::is_within_useful_age(age_from) && Tle::is_within_useful_age(age_to),
        "useful_age_days": Tle::MAX_USEFUL_AGE_DAYS,
        "step_s": req.step_s,
        "columns": if observer.is_some() {
            json!(["unix", "latitude", "longitude", "altitude_km", "elevation_deg"])
        } else {
            json!(["unix", "latitude", "longitude", "altitude_km"])
        },
        "observer": observer.map(|o| json!({ "latitude": o.latitude, "longitude": o.longitude })),
        "samples": samples,
    })))
}

/// The wall clock as the propagator takes it.
fn now_utc() -> Utc {
    Utc::from_unix(
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_secs_f64())
            .unwrap_or(0.0),
    )
}

// ---------------------------------------------------------------------------
// GET /v1/aerodromes
// ---------------------------------------------------------------------------

/// ⚠️ How many aerodromes the list carries. Authored, and it is a page length rather than a
/// claim: eight is enough that a holding between two regional fields sees both and the
/// international one behind them. The transport board asks for candidates, not for a ranking,
/// and whatever is cut off here is further away than everything that is not.
const AERODROME_COUNT: usize = 8;

/// The aerodromes nearest the calling participant, nearest first.
///
/// # ⭐ Why this is its own route and not `GET /v1/observe/flights`
///
/// That route already reports the two nearest aerodromes — and **folds a corridor between them
/// into the participant's log while doing so**. [`seed_source`] explains why an ingest happens
/// on that GET and why it is not something to do casually. The transport rail needs the list
/// and must not pay for it with a write: a participant opening a board of destinations has not
/// asked *what does the flights source say about where I am*, and a corridor appearing in their
/// log because they looked at a list of markets would be an observation nobody made.
///
/// So this reads [`seed::nearest_airports`] and touches nothing. It takes no write lock, and
/// `the_aerodrome_list_folds_nothing` holds it to that.
///
/// # ⚠️ An aerodrome here is a destination, never a position
///
/// `notes/38-direction.md` §3.2: *"an aerodrome's coordinate is the aerodrome's position, not
/// the participant's."* Nothing in this response is an [`Observation`] and none of it may be
/// submitted as one. It is a catalogue lookup keyed on a place the participant was already
/// known to be.
///
/// # ⚠️ An unlocated participant gets an empty list, and is told why
///
/// Same gate as [`seed_source`], for the same reason: with no observation folded, the estimate
/// is the [`SEED`] constant, and the eight aerodromes nearest *that* would be a confident list
/// about the wrong country. `located: false` beside an empty list says the list is empty because
/// nothing is known, which is different from there being no aerodromes.
pub async fn aerodromes(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    let participant = require_participant(&headers)?;

    let centre = {
        let positions = state.positions.read().expect("positions lock");
        positions
            .estimate(participant.key())
            .filter(|estimate| estimate.observation_count > 0)
            .map(|estimate| estimate.at)
    };

    let near = match centre {
        Some(centre) => seed::nearest_airports(centre, AERODROME_COUNT),
        None => Vec::new(),
    };

    Ok(Json(json!({
        "located": centre.is_some(),
        // ⚠️ `third_party`, the ruling `observe/[source].js` already carries for this list:
        // OpenFlights asserts where a runway is, and no device was read.
        "source": "third_party",
        "airports": near
            .iter()
            .map(|(a, km)| json!({
                "icao": a.icao,
                "iata": a.iata,
                "name": a.name,
                "latitude": a.at.latitude,
                "longitude": a.at.longitude,
                // Read off the selection rule unchanged. Great-circle, in km — a sort key
                // for this list, not a driving distance.
                "distance_km": km,
            }))
            .collect::<Vec<_>>(),
    })))
}

// ---------------------------------------------------------------------------
// Shared shaping
// ---------------------------------------------------------------------------

fn require_participant(headers: &HeaderMap) -> Result<Participant, (StatusCode, Json<Value>)> {
    Participant::from_headers(headers).ok_or_else(|| {
        error(
            StatusCode::UNAUTHORIZED,
            "unauthenticated",
            "No participant. Identity on the exchange is a ledger participant, and that \
             service is not built.",
        )
    })
}

/// The wire shape of an estimate.
///
/// ⚠️ Every field is read off the [`Estimate`] unchanged. No unit conversion, no rounding, no
/// derived radius — see the module doc for why that restriction is the whole point of this
/// file rather than an inconvenience in it.
fn estimate_body(estimate: &Estimate) -> Value {
    json!({
        "at": {
            "latitude": estimate.at.latitude,
            "longitude": estimate.at.longitude,
        },
        "sigma_m": estimate.sigma_m,
        "as_of": estimate.as_of,
        "observation_count": estimate.observation_count,
        "strongest_source": estimate.strongest_source,
        "is_informed": estimate.is_informed(),
        "rests_on_observation": estimate.rests_on_observation(),
        // ⭐ The seed, named separately so nobody mistakes an unobserved position for a
        // measured one. When `observation_count` is 0, `at` equals this.
        "seed": {
            "latitude": SEED.latitude,
            "longitude": SEED.longitude,
        },
    })
}

/// The declaration line, in the shape `RailPage.js` already renders.
///
/// ⭐ `source` is the *strongest contributing* provenance, not a constant. An estimate built
/// entirely from a participant's own assertions declares `asserted` however tight its sigma
/// became — which is `Estimate::rests_on_observation` put on the wire, and the reason
/// `RailPage`'s provenance caption had to stop being hardcoded.
fn declaration_body(estimate: &Estimate) -> Value {
    json!({
        "source": estimate
            .strongest_source
            .map(|s| serde_json::to_value(s).unwrap_or(Value::Null))
            .unwrap_or(Value::String("asserted".into())),
        "label": "Position estimate",
        "constrains": "estimate",
        "sigma": estimate.declaration(),
        "units": { "latitude": "deg", "longitude": "deg", "sigma_m": "m" },
        "rests_on_observation": estimate.rests_on_observation(),
        "readings": [],
        // ⚠️ Published so a client can state the floor rather than infer it from a suspiciously
        // round number. Both are authored constants in core with reasons attached.
        "bounds": { "uninformed_sigma_m": UNINFORMED_SIGMA_M, "min_sigma_m": MIN_SIGMA_M },
    })
}

/// Which observation shapes each source may submit.
///
/// ⭐ Mirrors `web/src/pages/api/observe/[source].js`, and the duplication is deliberate: the
/// BFF's copy is *documentation for a reader* and this one is *enforcement*. If they disagree
/// this one wins, because a check in the BFF is admissibility logic in the BFF, which
/// `lib/api/upstream.js` forbids outright.
///
/// ⚠️ `satellites` submits `within`, not an `overpass`. An overpass is not an observation of
/// the participant at all — it is the window in which a sensor could have seen them. What
/// enters the log is the *reading taken during* that window, and a reading covers ground, so
/// it is a region.
const SOURCES: &[(&str, &[&str])] = &[
    ("terrain", &["within"]),
    ("satellites", &["within"]),
    ("flights", &["corridor"]),
    ("gps", &["fix"]),
    // ⭐ `cell` submits a `fix`, the same shape as `gps`, and that is not a loosening. The two
    // differ entirely in their sigma — kilometres against metres — and sigma is what the filter
    // weights by, so a coarse fix needs no separate shape to behave correctly against a fine one.
    //
    // ⚠️ What it does *not* share with `gps` is provenance: a tower fix is `Source::ThirdParty`,
    // because a crowd-sourced database asserting where a mast stands is an attestation and not a
    // device reading. That distinction is carried on the observation itself, not in this table,
    // which governs shape alone.
    ("cell", &["fix"]),
];

fn allowed_shapes(source: &str) -> Option<Vec<&'static str>> {
    SOURCES
        .iter()
        .find(|(name, _)| *name == source)
        .map(|(_, shapes)| shapes.to_vec())
}

/// The `kind` tag of an observation, matching its serde representation.
fn shape_of(observation: &Observation) -> &'static str {
    match observation {
        Observation::Fix { .. } => "fix",
        Observation::Corridor { .. } => "corridor",
        Observation::Within { .. } => "within",
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::body::Body;
    use axum::http::{Request, StatusCode};
    use http_body_util::BodyExt;
    use tower::ServiceExt;

    async fn call(req: Request<Body>) -> (StatusCode, Value) {
        let app = crate::app(AppState::new());
        send(app, req).await
    }

    async fn send(app: axum::Router, req: Request<Body>) -> (StatusCode, Value) {
        let res = app.oneshot(req).await.expect("router");
        let status = res.status();
        let bytes = res.into_body().collect().await.expect("body").to_bytes();
        let value = if bytes.is_empty() {
            Value::Null
        } else {
            serde_json::from_slice(&bytes).expect("json")
        };
        (status, value)
    }

    fn get(path: &str, who: Option<&str>) -> Request<Body> {
        let mut b = Request::builder().method("GET").uri(path);
        if let Some(who) = who {
            b = b.header("authorization", format!("Bearer {who}"));
        }
        b.body(Body::empty()).unwrap()
    }

    fn post(path: &str, who: Option<&str>, body: Value) -> Request<Body> {
        let mut b = Request::builder()
            .method("POST")
            .uri(path)
            .header("content-type", "application/json");
        if let Some(who) = who {
            b = b.header("authorization", format!("Bearer {who}"));
        }
        b.body(Body::from(body.to_string())).unwrap()
    }

    fn a_fix() -> Value {
        json!({
            "kind": "fix",
            "at": { "latitude": -17.83, "longitude": 31.05, "altitude_km": 0.0 },
            "sigma_m": 30.0,
            "source": "instrument",
            // ⚠️ `Utc` is `#[serde(transparent)]` over an f64 Julian day — a bare number on the
            // wire, not an object. Wrapping it would deserialise into nothing and every one of
            // these tests would fail at the boundary rather than at what it means to assert.
            "taken_at": 2_460_000.5,
        })
    }

    #[tokio::test]
    async fn health_still_answers() {
        let (status, body) = call(get("/health", None)).await;
        assert_eq!(status, StatusCode::OK);
        assert_eq!(body["status"], "ok");
        // ⚠️ Still null, and must stay null until a CoordinateFn exists.
        assert!(body["coordinate_fn"].is_null());
    }

    #[tokio::test]
    async fn every_route_requires_a_participant() {
        for path in [
            "/v1/position",
            "/v1/observe/gps",
            "/v1/foreman",
            "/v1/aerodromes",
        ] {
            let (status, body) = call(get(path, None)).await;
            assert_eq!(
                status,
                StatusCode::UNAUTHORIZED,
                "{path} answered anonymously"
            );
            assert_eq!(body["reason"], "unauthenticated");
        }
    }

    #[tokio::test]
    async fn an_unobserved_participant_gets_the_uninformed_prior_not_a_null() {
        // ⭐ The property the whole design of this endpoint rests on: emptiness is a *result*.
        let (status, body) = call(get("/v1/position", Some("farm-1"))).await;
        assert_eq!(status, StatusCode::OK);
        assert_eq!(body["estimate"]["observation_count"], 0);
        assert_eq!(body["estimate"]["is_informed"], false);
        assert_eq!(body["estimate"]["rests_on_observation"], false);
        assert_eq!(body["estimate"]["sigma_m"], UNINFORMED_SIGMA_M);
        // ⚠️ Not null. A null here would be indistinguishable from an omitted field, and the
        // honest 200 km would be the first thing lost.
        assert!(body["estimate"]["at"]["latitude"].is_number());
        assert_eq!(
            body["estimate"]["at"]["latitude"],
            body["estimate"]["seed"]["latitude"]
        );
        assert!(body["declaration"]["sigma"]
            .as_str()
            .unwrap()
            .contains("has not been measured"));
    }

    #[tokio::test]
    async fn a_fix_moves_the_estimate_and_the_log_records_it() {
        let app = crate::app(AppState::new());
        let (status, body) = send(
            app.clone(),
            post("/v1/observe/gps", Some("farm-1"), a_fix()),
        )
        .await;
        assert_eq!(status, StatusCode::OK, "{body}");
        assert_eq!(body["accepted"], true);
        assert_eq!(body["constrains"], "fix");
        assert_eq!(body["log_length"], 1);
        assert_eq!(body["cache_consistent"], true);
        // The prior does not compete: one 30 m fix against 200 km should own the result.
        assert!(body["estimate"]["sigma_m"].as_f64().unwrap() < 31.0);
        assert_eq!(body["estimate"]["rests_on_observation"], true);

        // And it is still there on a subsequent read.
        let (status, body) = send(app, get("/v1/position", Some("farm-1"))).await;
        assert_eq!(status, StatusCode::OK);
        assert_eq!(body["estimate"]["observation_count"], 1);
        assert_eq!(body["log_length"], 1);
    }

    #[tokio::test]
    async fn a_source_may_not_submit_a_shape_it_cannot_observe() {
        // ⭐ The check that matters most here. Posting a `fix` to the flights source would fold
        // a track isotropically and invent the along-track position `Corridor` withholds — and
        // it would produce a *tighter* sigma, so it would look like an improvement.
        let (status, body) = call(post("/v1/observe/flights", Some("farm-1"), a_fix())).await;
        assert_eq!(status, StatusCode::UNPROCESSABLE_ENTITY);
        assert_eq!(body["reason"], "wrong_shape");
        assert!(body["detail"].as_str().unwrap().contains("corridor"));
    }

    #[tokio::test]
    async fn a_rejected_reading_does_not_enter_the_log() {
        // ⚠️ The rejection must be a rejection, not a warning attached to an accepted write.
        let app = crate::app(AppState::new());
        let (status, _) = send(
            app.clone(),
            post("/v1/observe/flights", Some("farm-1"), a_fix()),
        )
        .await;
        assert_eq!(status, StatusCode::UNPROCESSABLE_ENTITY);

        let (_, body) = send(app, get("/v1/position", Some("farm-1"))).await;
        assert_eq!(body["log_length"], 0);
        assert_eq!(body["estimate"]["observation_count"], 0);
    }

    #[tokio::test]
    async fn an_incoherent_observation_is_refused_at_submission() {
        // A corridor whose endpoints coincide defines no direction. `Estimate::update` treats
        // it as inert; at submission the caller can still fix it, so it is an error.
        let degenerate = json!({
            "kind": "corridor",
            "from": { "latitude": -17.83, "longitude": 31.05, "altitude_km": 0.0 },
            "to": { "latitude": -17.83, "longitude": 31.05, "altitude_km": 0.0 },
            "sigma_m": 2000.0,
            "source": "instrument",
            "taken_at": 2_460_000.5,
        });
        let (status, body) = call(post("/v1/observe/flights", Some("farm-1"), degenerate)).await;
        assert_eq!(status, StatusCode::UNPROCESSABLE_ENTITY);
        assert_eq!(body["reason"], "incoherent_observation");
    }

    #[tokio::test]
    async fn a_corridor_is_accepted_by_flights_and_constrains_across_track() {
        let corridor = json!({
            "kind": "corridor",
            "from": { "latitude": -18.5, "longitude": 31.0, "altitude_km": 0.0 },
            "to": { "latitude": -17.0, "longitude": 31.0, "altitude_km": 0.0 },
            "sigma_m": 2000.0,
            "source": "instrument",
            "taken_at": 2_460_000.5,
        });
        let (status, body) = call(post("/v1/observe/flights", Some("farm-1"), corridor)).await;
        assert_eq!(status, StatusCode::OK, "{body}");
        assert_eq!(body["constrains"], "corridor");
        assert_eq!(body["estimate"]["observation_count"], 1);
    }

    #[tokio::test]
    async fn a_region_is_accepted_by_satellites_and_leaves_a_wide_sigma() {
        // ⭐ The satellites source submits `within`, not an overpass: an overpass is the window
        // in which a sensor *could* have seen the participant, and what enters the log is the
        // reading taken during it — which covers ground, so it is a region.
        let within = json!({
            "kind": "within",
            "centre": { "latitude": -17.83, "longitude": 31.05, "altitude_km": 0.0 },
            "footprint": { "kind": "swath", "across_track_km": 25.0, "along_track_km": 800.0 },
            "source": "instrument",
            "taken_at": 2_460_000.5,
        });
        let (status, body) = call(post("/v1/observe/satellites", Some("farm-1"), within)).await;
        assert_eq!(status, StatusCode::OK, "{body}");
        assert_eq!(body["constrains"], "within");
        // ⚠️ A swath narrows the estimate but must not pretend to a fix's precision. The
        // across-track width is kilometres, and the sigma has to still show that.
        assert!(body["estimate"]["sigma_m"].as_f64().unwrap() > 1_000.0);
    }

    #[tokio::test]
    async fn participants_do_not_see_each_others_positions() {
        // ⚠️ The reason the participant is read from the header and never from the body.
        let app = crate::app(AppState::new());
        let (status, _) = send(
            app.clone(),
            post("/v1/observe/gps", Some("farm-1"), a_fix()),
        )
        .await;
        assert_eq!(status, StatusCode::OK);

        let (_, body) = send(app, get("/v1/position", Some("farm-2"))).await;
        assert_eq!(body["estimate"]["observation_count"], 0);
        assert_eq!(body["log_length"], 0);
    }

    #[tokio::test]
    async fn assertions_never_report_themselves_as_measured() {
        // ⭐ A pile of asserted readings can produce a tight sigma. The declaration must still
        // say `asserted`, which is the fact `RailPage`'s provenance caption renders.
        let app = crate::app(AppState::new());
        for i in 0..5 {
            let mut obs = a_fix();
            obs["source"] = json!("asserted");
            obs["taken_at"] = json!(2_460_000.5 + f64::from(i) * 0.01);
            let (status, _) = send(app.clone(), post("/v1/observe/gps", Some("farm-1"), obs)).await;
            assert_eq!(status, StatusCode::OK);
        }
        let (_, body) = send(app, get("/v1/position", Some("farm-1"))).await;
        assert!(body["estimate"]["sigma_m"].as_f64().unwrap() < 30.0);
        assert_eq!(body["estimate"]["rests_on_observation"], false);
        assert_eq!(body["declaration"]["source"], "asserted");
        assert!(body["declaration"]["sigma"]
            .as_str()
            .unwrap()
            .contains("stated rather than measured"));
    }

    #[tokio::test]
    async fn an_unknown_source_is_a_404_that_names_the_known_ones() {
        let (status, body) = call(post("/v1/observe/shipping", Some("farm-1"), a_fix())).await;
        assert_eq!(status, StatusCode::NOT_FOUND);
        assert_eq!(body["reason"], "unknown_source");
        assert!(body["detail"].as_str().unwrap().contains("gps"));
    }

    /// ⚠️ **The second half was asserted against `flights` and now asks `terrain`, and the swap
    /// is a real change in what this test can claim.**
    ///
    /// It read: submit a `fix` to `gps`, then ask `flights` and expect **zero** readings. That
    /// passed because `flights` had no ingestion path at all — the log contained exactly one
    /// observation, a `fix`, and `corridor` matched nothing.
    ///
    /// ⭐ [`seed_source`] gives `flights` one. A participant with a folded position now gets an
    /// aerodrome corridor on the first GET, so the count is 1, and **that is the feature
    /// working**. Asserting 0 here would have pinned the rail shut: the next person to make the
    /// flights page answer would have had to delete a passing test to do it, which is how a
    /// test stops describing a requirement and starts describing whatever was true when it was
    /// written.
    ///
    /// ⚠️ So the *claim* is preserved and its subject moved. What this test is for is that the
    /// log is filtered **by shape** — one log, several sources, no leakage between them — and
    /// that needs a source which seeds nothing, or the seeding masks the filtering. `terrain`
    /// constrains `within` and has no ingestion path, so it isolates the property exactly as
    /// `flights` used to.
    #[tokio::test]
    async fn readings_are_filtered_to_the_source_that_could_have_produced_them() {
        let app = crate::app(AppState::new());
        send(
            app.clone(),
            post("/v1/observe/gps", Some("farm-1"), a_fix()),
        )
        .await;

        let (status, body) = send(app.clone(), get("/v1/observe/gps", Some("farm-1"))).await;
        assert_eq!(status, StatusCode::OK);
        assert_eq!(body["readings"].as_array().unwrap().len(), 1);

        // The same log, asked about through a source that constrains a different shape and
        // seeds nothing of its own.
        let (_, body) = send(app, get("/v1/observe/terrain", Some("farm-1"))).await;
        assert_eq!(body["readings"].as_array().unwrap().len(), 0);
    }

    /// ⭐ The property the swap above gave up, asserted directly instead of as a side effect.
    ///
    /// A participant with a folded position asks `flights`, and gets a corridor that was not
    /// there before — computed from the vendored aerodrome list rather than submitted. This is
    /// the rail the whole seeding change exists to light up, so it is asserted rather than left
    /// to be inferred from a page.
    ///
    /// ⚠️ Asserted on **shape and idempotency**, not on a coordinate. Which aerodromes are
    /// nearest a test coordinate is a fact about OpenFlights and may change when the list is
    /// re-vendored; that the reading is a corridor, and that asking twice does not fold twice,
    /// are facts about this server.
    #[tokio::test]
    async fn a_seeded_source_folds_once_and_reports_every_time() {
        let app = crate::app(AppState::new());
        // A position first — `seed_source` refuses to centre anything on the `SEED` constant.
        send(
            app.clone(),
            post("/v1/observe/gps", Some("farm-1"), a_fix()),
        )
        .await;

        let (status, first) = send(app.clone(), get("/v1/observe/flights", Some("farm-1"))).await;
        assert_eq!(status, StatusCode::OK);
        assert_eq!(first["readings"].as_array().unwrap().len(), 1);
        assert_eq!(first["readings"][0]["kind"], "corridor");
        // ⚠️ `third_party`, not `instrument`: a published runway pair is an assertion about
        // geography and nothing here read a device.
        assert_eq!(first["readings"][0]["source"], "third_party");
        assert_eq!(first["detail"]["kind"], "aerodromes");
        assert_eq!(first["detail"]["airports"].as_array().unwrap().len(), 2);

        /*
         * ⭐ The multiple-counting guard. A rail page refetches on every navigation and on every
         * `olduvai:position-recorded` event, so a second fold per visit would shrink sigma by a
         * factor no measurement earned — and it would do so invisibly, since each individual
         * response looks correct.
         */
        let (_, second) = send(app, get("/v1/observe/flights", Some("farm-1"))).await;
        assert_eq!(second["readings"].as_array().unwrap().len(), 1);
        // ⚠️ The detail is still reported on the second call. Suppressing it after the first
        // fold would make a working page look empty on its second visit.
        assert_eq!(second["detail"]["airports"].as_array().unwrap().len(), 2);
    }

    /// ⭐ The satellites rail reports how the sky is arranged, and says what that is not.
    ///
    /// ⚠️ Asserted on shape and on the relations between fields, never on a DOP value: the
    /// number is a fact about the sky at the instant the test runs, so on some runs there is
    /// no geometry at all and `dop` is correctly `null`.
    #[tokio::test]
    async fn the_satellites_rail_reports_sky_geometry_without_claiming_a_fix() {
        let app = crate::app(AppState::new());
        send(
            app.clone(),
            post("/v1/observe/gps", Some("farm-1"), a_fix()),
        )
        .await;

        let (status, body) = send(app, get("/v1/observe/satellites", Some("farm-1"))).await;
        assert_eq!(status, StatusCode::OK);

        let detail = &body["detail"];
        assert_eq!(detail["kind"], "overhead");
        let sky = &detail["sky"];
        let listed = detail["passes"].as_array().unwrap().len() as u64;

        assert_eq!(sky["mask_deg"], detail["min_elevation_deg"]);
        assert_eq!(sky["above_mask"].as_u64().unwrap(), listed);
        assert!(sky["above_horizon"].as_u64().unwrap() >= listed);

        // ⚠️ Staleness is counted from the same per-row flag the page draws, so the summary
        // and the rows cannot disagree about how much of the sky is out of date.
        let stale_rows = detail["passes"]
            .as_array()
            .unwrap()
            .iter()
            .filter(|p| p["elements_fresh"] == false)
            .count() as u64;
        assert_eq!(sky["stale_elements"].as_u64().unwrap(), stale_rows);
        assert_eq!(sky["max_useful_age_days"], Tle::MAX_USEFUL_AGE_DAYS);

        // ⚠️ The claim that keeps the figure honest: nothing here is a ranging source, because
        // the vendored navigation elements are all beyond the propagator.
        assert_eq!(sky["ranging"], false);
        assert!(sky["catalogue"]["deep_space_refused"].as_u64().unwrap() > 0);
        assert_eq!(
            sky["catalogue"]["near_earth"].as_u64().unwrap()
                + sky["catalogue"]["deep_space_refused"].as_u64().unwrap(),
            sky["catalogue"]["parsed"].as_u64().unwrap()
        );

        if sky["dop"].is_null() {
            // No geometry is an answer, and it must not be dressed as a number.
            assert!(sky.get("sigma_m").is_none());
        } else {
            let dop = &sky["dop"];
            assert_eq!(dop["used"].as_u64().unwrap(), listed);
            assert!(listed >= 4);
            let figure = |k: &str| dop[k].as_f64().unwrap();
            assert!(figure("gdop") >= figure("pdop"));
            assert!(figure("pdop") >= figure("hdop"));
            assert!(figure("pdop") >= figure("vdop"));
            assert!(figure("hdop") > 0.0 && figure("tdop") > 0.0);
        }

        // ⚠️ No sigma in metres anywhere in the sky block. A DOP times an assumed ranging
        // error would be an authored number wearing a derived one's clothes.
        assert!(sky.get("sigma_m").is_none());
        assert!(sky["dop"].get("sigma_m").is_none());
    }

    /// ⚠️ The gate that stops a seeded reading being about the `SEED` constant.
    ///
    /// An unobserved participant's estimate is the uninformed prior, centred on a constant in
    /// this file. Folding an aerodrome corridor around that would report airports near Zimbabwe
    /// to a reader in Lisbon — a fabrication with two real ICAO codes attached to it, which is
    /// considerably worse than an empty rail.
    #[tokio::test]
    async fn an_unobserved_participant_is_seeded_nothing() {
        let (status, body) = call(get("/v1/observe/flights", Some("nowhere-yet"))).await;
        assert_eq!(status, StatusCode::OK);
        assert_eq!(body["readings"].as_array().unwrap().len(), 0);
        assert!(body["detail"].is_null());
    }

    #[tokio::test]
    async fn the_aerodrome_list_is_empty_for_an_unobserved_participant_and_says_why() {
        // ⚠️ The failure this guards: eight aerodromes around the `SEED` constant, returned to
        // someone the engine has never located, looking exactly like a real answer.
        let (status, body) = call(get("/v1/aerodromes", Some("farm-1"))).await;
        assert_eq!(status, StatusCode::OK);
        assert_eq!(body["located"], false);
        assert_eq!(body["airports"].as_array().unwrap().len(), 0);
    }

    #[tokio::test]
    async fn the_aerodrome_list_is_nearest_first_and_carries_what_a_reader_needs() {
        let app = crate::app(AppState::new());
        let (status, _) = send(
            app.clone(),
            post("/v1/observe/gps", Some("farm-1"), a_fix()),
        )
        .await;
        assert_eq!(status, StatusCode::OK);

        let (status, body) = send(app, get("/v1/aerodromes", Some("farm-1"))).await;
        assert_eq!(status, StatusCode::OK);
        assert_eq!(body["located"], true);
        assert_eq!(body["source"], "third_party");

        let airports = body["airports"].as_array().unwrap();
        assert_eq!(airports.len(), AERODROME_COUNT);
        let km: Vec<f64> = airports
            .iter()
            .map(|a| a["distance_km"].as_f64().unwrap())
            .collect();
        assert!(
            km.windows(2).all(|w| w[0] <= w[1]),
            "not nearest-first: {km:?}"
        );
        for a in airports {
            assert!(a["name"].as_str().is_some_and(|n| !n.is_empty()));
            assert!(a["latitude"].is_number() && a["longitude"].is_number());
        }
        // ⚠️ Asserted on order and shape, not on which aerodromes — the list is vendored data
        // and re-vendoring it must not break a test about a route.
    }

    /// Terra's elements of 28 December 2026, as Celestrak published them.
    const TERRA: (&str, &str) = (
        "1 25994U 99068A   26362.96643583  .00000180  00000+0  44159-4 0  9999",
        "2 25994  97.9204  44.5723 0005729 127.2829 352.8263 14.62737889438055",
    );
    /// 29 December 2026, 00:00 UTC.
    const DAY: f64 = 1_798_502_400.0;

    fn track(from: f64, to: f64, step: f64) -> Value {
        json!({ "line1": TERRA.0, "line2": TERRA.1, "from_unix": from, "to_unix": to, "step_s": step })
    }

    /// ⭐ A track is the core's propagation at each instant asked for, from the elements sent.
    #[tokio::test]
    async fn a_track_is_propagated_from_the_elements_sent() {
        let app = crate::app(AppState::new());
        let (status, body) = send(
            app.clone(),
            post("/v1/orbit/track", Some("farm-1"), track(DAY, DAY + 6000.0, 60.0)),
        )
        .await;
        assert_eq!(status, StatusCode::OK, "{body}");
        assert_eq!(body["kind"], "track");
        assert_eq!(body["catalog_number"], 25994);
        assert_eq!(body["fresh"], true);
        let samples = body["samples"].as_array().unwrap();
        assert_eq!(samples.len(), 101);
        assert_eq!(samples[0][0], DAY);
        assert_eq!(samples[100][0], DAY + 6000.0);
        // A sun-synchronous orbit near 700 km (Terra has been let down a little from its 705):
        // every sample is in that shell, and in a little over one turn the track reaches both
        // high latitudes.
        let mut north = f64::MIN;
        let mut south = f64::MAX;
        for s in samples {
            let alt = s[3].as_f64().unwrap();
            assert!((670.0..740.0).contains(&alt), "altitude {alt}");
            north = north.max(s[1].as_f64().unwrap());
            south = south.min(s[1].as_f64().unwrap());
        }
        assert!(north > 80.0 && south < -80.0, "{south}..{north}");
        let period = body["period_minutes"].as_f64().unwrap();
        assert!((98.0..99.5).contains(&period), "period {period}");
        // The same instant through the core directly gives the same point.
        let tle = Tle::parse(TERRA.0, TERRA.1).unwrap();
        let direct = olduvai_core::orbit::propagate(&tle, Utc::from_unix(DAY + 600.0)).unwrap();
        assert!((samples[10][1].as_f64().unwrap() - direct.geodetic.latitude).abs() < 1e-4);
        assert!((samples[10][2].as_f64().unwrap() - direct.geodetic.longitude).abs() < 1e-4);
        assert_eq!(body["columns"].as_array().unwrap().len(), 4);

        // With a place, each sample carries its elevation above that place.
        let mut with_place = track(DAY, DAY + 600.0, 60.0);
        with_place["lat"] = json!(-25.0197);
        with_place["lon"] = json!(31.4969);
        let (status, body) = send(app.clone(), post("/v1/orbit/track", Some("farm-1"), with_place)).await;
        assert_eq!(status, StatusCode::OK, "{body}");
        assert_eq!(body["columns"][4], "elevation_deg");
        assert_eq!(body["samples"][0].as_array().unwrap().len(), 5);
        assert_eq!(body["observer"]["latitude"], -25.0197);

        // And it folds nothing: the participant's log is as empty as before they asked.
        let (_, position) = send(app, get("/v1/position", Some("farm-1"))).await;
        assert_eq!(position["log_length"], 0, "{position}");
    }

    /// Old elements are answered and marked, not refused: the caller is told how old.
    #[tokio::test]
    async fn a_track_far_from_the_elements_epoch_is_not_fresh() {
        let app = crate::app(AppState::new());
        let later = DAY + 60.0 * 86_400.0;
        let (status, body) = send(app, post("/v1/orbit/track", Some("farm-1"), track(later, later + 600.0, 60.0))).await;
        assert_eq!(status, StatusCode::OK, "{body}");
        assert_eq!(body["fresh"], false);
        assert!(body["age_days"]["from"].as_f64().unwrap() > 59.0);
        assert_eq!(body["useful_age_days"], 14.0);
    }

    /// What is refused, each with its reason, and nothing truncated to fit.
    #[tokio::test]
    async fn a_track_refuses_what_it_cannot_compute() {
        let app = crate::app(AppState::new());
        let (status, _) = send(app.clone(), post("/v1/orbit/track", None, track(DAY, DAY + 600.0, 60.0))).await;
        assert_eq!(status, StatusCode::UNAUTHORIZED);

        let mut bad = track(DAY, DAY + 600.0, 60.0);
        bad["line1"] = json!("1 25994U 99068A   26362.96643583");
        let (status, body) = send(app.clone(), post("/v1/orbit/track", Some("farm-1"), bad)).await;
        assert_eq!(status, StatusCode::UNPROCESSABLE_ENTITY);
        assert_eq!(body["reason"], "invalid_elements");
        assert!(body["detail"].as_str().unwrap().contains("69"), "{body}");

        for (request, reason) in [
            (track(DAY, DAY, 60.0), "invalid_window"),
            (track(DAY + 600.0, DAY, 60.0), "invalid_window"),
            (track(DAY, DAY + 600.0, 0.5), "invalid_step"),
            (track(DAY, DAY + 86_400.0 * 3.0, 60.0), "too_many_samples"),
        ] {
            let (status, body) = send(app.clone(), post("/v1/orbit/track", Some("farm-1"), request)).await;
            assert_eq!(status, StatusCode::UNPROCESSABLE_ENTITY, "{body}");
            assert_eq!(body["reason"], reason, "{body}");
        }

        let mut half = track(DAY, DAY + 600.0, 60.0);
        half["lat"] = json!(-25.0);
        let (status, body) = send(app, post("/v1/orbit/track", Some("farm-1"), half)).await;
        assert_eq!(status, StatusCode::UNPROCESSABLE_ENTITY);
        assert_eq!(body["reason"], "invalid_place", "{body}");
    }

    /// ⭐ The sky over a profile's place: computed for the place asked, and nothing folded.
    #[tokio::test]
    async fn the_sky_over_a_declared_place_folds_nothing() {
        let app = crate::app(AppState::new());
        send(
            app.clone(),
            post("/v1/observe/gps", Some("farm-1"), a_fix()),
        )
        .await;
        let (_, before) = send(app.clone(), get("/v1/position", Some("farm-1"))).await;

        // Gaborone: a place the participant declared, not where their fix is.
        let (status, body) = send(
            app.clone(),
            get("/v1/sky?lat=-24.6545&lon=25.9086", Some("farm-1")),
        )
        .await;
        assert_eq!(status, StatusCode::OK, "{body}");
        assert_eq!(body["kind"], "overhead");
        assert_eq!(body["declared"], true);
        assert_eq!(body["observer"]["latitude"], -24.6545);
        assert_eq!(body["observer"]["longitude"], 25.9086);
        let listed = body["passes"].as_array().unwrap().len() as u64;
        assert_eq!(body["sky"]["above_mask"].as_u64().unwrap(), listed);
        assert_eq!(body["sky"]["mask_deg"], body["min_elevation_deg"]);
        assert_eq!(body["sky"]["ranging"], false);

        let (_, after) = send(app.clone(), get("/v1/position", Some("farm-1"))).await;
        assert_eq!(after["log_length"], before["log_length"]);
        assert_eq!(after["estimate"], before["estimate"]);

        // ⚠️ No default place: a missing or unreadable coordinate is refused, never answered
        // with the sky over somewhere else.
        for bad in [
            "/v1/sky",
            "/v1/sky?lat=-24.6",
            "/v1/sky?lat=91&lon=0",
            "/v1/sky?lat=0&lon=181",
            "/v1/sky?lat=north&lon=0",
            "/v1/sky?lat=NaN&lon=0",
        ] {
            let (status, body) = send(app.clone(), get(bad, Some("farm-1"))).await;
            assert_eq!(status, StatusCode::UNPROCESSABLE_ENTITY, "{bad}: {body}");
            assert_eq!(body["reason"], "invalid_place", "{bad}");
        }

        // And it is for participants, like every other route.
        let (status, _) = send(app, get("/v1/sky?lat=0&lon=0", None)).await;
        assert_eq!(status, StatusCode::UNAUTHORIZED);
    }

    #[tokio::test]
    async fn the_aerodrome_list_folds_nothing() {
        // ⭐ The reason this route exists apart from `/v1/observe/flights`, which folds a
        // corridor on its first GET. Reading the list any number of times must leave the log
        // and the estimate exactly as they were.
        let app = crate::app(AppState::new());
        send(
            app.clone(),
            post("/v1/observe/gps", Some("farm-1"), a_fix()),
        )
        .await;
        let (_, before) = send(app.clone(), get("/v1/position", Some("farm-1"))).await;

        for _ in 0..3 {
            let (status, _) = send(app.clone(), get("/v1/aerodromes", Some("farm-1"))).await;
            assert_eq!(status, StatusCode::OK);
        }

        let (_, after) = send(app.clone(), get("/v1/position", Some("farm-1"))).await;
        assert_eq!(after["log_length"], before["log_length"]);
        assert_eq!(after["estimate"], before["estimate"]);

        // And the flights rail has still contributed nothing, because nobody asked it.
        let (_, position) = send(app, get("/v1/position", Some("farm-1"))).await;
        assert_eq!(position["log_length"], 1);
    }

    #[tokio::test]
    async fn the_foreman_answers_an_empty_record_rather_than_failing() {
        let (status, body) = call(get("/v1/foreman", Some("farm-1"))).await;
        assert_eq!(status, StatusCode::OK);
        assert_eq!(body["cycles"].as_array().unwrap().len(), 0);
        // ⚠️ Coherence is not truth, and the declaration must say so.
        assert!(body["declaration"]["note"]
            .as_str()
            .unwrap()
            .contains("Coherence is not truth"));
    }

    #[tokio::test]
    async fn the_declaration_publishes_the_bounds_it_was_computed_under() {
        let (_, body) = call(get("/v1/position", Some("farm-1"))).await;
        assert_eq!(body["declaration"]["bounds"]["min_sigma_m"], MIN_SIGMA_M);
        assert_eq!(
            body["declaration"]["bounds"]["uninformed_sigma_m"],
            UNINFORMED_SIGMA_M
        );
    }

    #[test]
    fn every_declared_source_maps_to_a_real_observation_variant() {
        // ⚠️ Guards the one place this file restates something core owns. A typo in SOURCES
        // would silently reject every reading from that source as the wrong shape.
        let shapes = ["fix", "corridor", "within"];
        for (name, allowed) in SOURCES {
            assert!(!allowed.is_empty(), "{name} declares no shape");
            for s in *allowed {
                assert!(shapes.contains(s), "{name} declares unknown shape {s}");
            }
        }
    }
}
