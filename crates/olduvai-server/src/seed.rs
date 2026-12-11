//! Static reference data, and the two observations it can honestly produce.
//!
//! # ⭐ Why this exists, and what it is *not*
//!
//! The satellites and flights rails answered `readings: []` for as long as they have existed,
//! and the reason was never the arithmetic. [`olduvai_core::orbit`] is complete and tested —
//! `Tle::parse`, `propagate`, `look_angles`, `overpass_windows` — and until this module it had
//! **no caller anywhere in the server**. `grep -rn "orbit\|Tle" src/` returned two lines, both
//! importing `Geodetic` and nothing else. So the `no-elements` gate was the literal truth:
//! nothing ingested an element set, so there was nothing to propagate.
//!
//! ⚠️ **This module does not fabricate readings, and that distinction is the whole design.**
//! The obvious way to light up two empty pages is to write plausible-looking regions and tracks
//! into the log. On the page those are indistinguishable from data — and the `satellites`
//! source declares itself `Source::Instrument` on the explicit grounds that *"the element set
//! and the timestamp go in the ledger, the arithmetic is published, so anyone can redo it and
//! get our bytes"*. A hand-written region carrying that provenance is not a placeholder; it is
//! a false claim to admissibility, made in the one field that exists to prevent exactly that.
//!
//! So the split here is between **static input** and **computed reading**:
//!
//! - `data/sky.tle` is a real Celestrak element set, vendored. Static.
//! - What enters the log is [`propagate`] and [`look_angles`] evaluated at the *submission
//!   instant*. Computed, checkable, and different every time it runs.
//!
//! ⭐ That is what keeps `Instrument` true: the bytes are reproducible from the vendored
//! elements and the stated timestamp by anyone holding the same published algorithm.
//!
//! # ⚠️ Flights: an aerodrome pair, and no invented aircraft
//!
//! There is no ADS-B credential, so there are no tracks, and this module does **not** invent
//! any. What it uses instead is the probe `notes/38-direction.md` §3.2 names — the nearest
//! aerodrome — and the shape that probe honestly produces.
//!
//! Two neighbouring aerodromes define a **line**, and the traffic between them crosses it. That
//! is an [`Observation::Corridor`]: *distance from a line, not a place along it*. Note 38 §3.2
//! is explicit that the airport hop must not collapse into a fix — *"an aerodrome's coordinate
//! is the aerodrome's position, not the participant's, and folding it as a `fix` would drag the
//! estimate onto a runway"*. A corridor withholds along-track position by construction, so the
//! aerodrome coordinates constrain the participant only across track, which is the only
//! direction they legitimately constrain at all.
//!
//! ⚠️ Its `Source` is [`Source::ThirdParty`], not `Instrument` — the same ruling
//! `observe/[source].js` already made for the cell source. OpenFlights is a community-maintained
//! database asserting where a runway is. Nothing here read a device.

use std::sync::OnceLock;

use olduvai_core::footprint::Footprint;
use olduvai_core::fusion::Observation;
use olduvai_core::orbit::{
    dilution_of_precision, look_angles, propagate, Dop, Geodetic, Look, Tle, Utc,
};
use olduvai_core::provenance::Source;

/// The vendored element set, compiled in.
///
/// ⚠️ Compiled in rather than read from disk at runtime, so a deployment cannot half-exist:
/// either the binary has elements or it does not build. A runtime path would introduce a third
/// state — running, but silently element-less — which is precisely the state this module was
/// written to remove.
///
/// # ⚠️ Why this is `sky.tle` and no longer Celestrak's 40-satellite `resource` group
///
/// The `resource` group propagated correctly and the rail was still empty almost everywhere,
/// which is a distinction worth recording because the two look identical from the page. Measured
/// against the deployed binary at one instant, with every satellite in the group:
///
/// | Observer | above 0° | above 10° | highest |
/// |---|---|---|---|
/// | Berlin | 2 | 0 | 6.4° |
/// | Zimbabwe | 1 | 1 | 40.1° |
/// | Tokyo | 2 | 0 | 0.8° |
/// | New York | 0 | 0 | **below the horizon** |
///
/// ⭐ So the arithmetic was right and the *sky was empty*: 40 Earth-resources satellites in
/// similar orbits leave most of the planet seeing nothing at any given moment. Lowering
/// `min_elevation_deg` was the tempting fix and is the wrong one — Berlin's best was 6.4° and New
/// York's was negative, so the threshold would have to go below the horizon to report anything,
/// and a "pass" at 2° elevation is behind the treeline and constrains nothing a farmer can use.
///
/// ⚠️ The catalogue is the variable, not the criterion. This is `visual` + `gps-ops` + `galileo` +
/// `science` + `weather` + `stations`, deduplicated by catalog number: **358 satellites, 55 kB**.
/// Those groups are chosen because they are *globally distributed by design* — navigation
/// constellations exist to be visible from everywhere at once, and `visual` is the set bright
/// enough to see by eye, which is the one claim on this page a participant can step outside and
/// check for themselves.
///
/// ⚠️ **Half of that reasoning does not yet pay out.** The two navigation groups are in the file
/// and are never overhead: their orbits are beyond the near-earth model and `propagate` refuses
/// them. [`catalogue`] counts how many — 99 of the 358 as vendored — and [`sky_now`] records what
/// that means for any geometry computed from this sky. The rail is populated by the other four
/// groups alone.
///
/// ⚠️ Deliberately **not** Celestrak's `active` group (16,062 satellites, 2.7 MB). Most of it is
/// Starlink, so a pass list would become hundreds of near-identical entries — the rail would
/// technically be full and tell a reader less than the empty one did, which is a worse failure
/// than the one being fixed here because it looks like success.
const RESOURCE_TLE: &str = include_str!("../data/sky.tle");

/// The vendored aerodrome list, compiled in for the same reason.
const AIRPORTS_CSV: &str = include_str!("../data/airports.csv");

/// One aerodrome: a named, catalogued point.
#[derive(Debug, Clone, PartialEq)]
pub struct Airport {
    pub icao: String,
    pub iata: String,
    pub name: String,
    pub at: Geodetic,
}

/// Parsed element sets, once.
fn elements() -> &'static [Tle] {
    static CACHE: OnceLock<Vec<Tle>> = OnceLock::new();
    CACHE.get_or_init(|| {
        let lines: Vec<&str> = RESOURCE_TLE.lines().map(str::trim_end).collect();
        let mut out = Vec::new();
        // ⚠️ Walks in threes but keys on the `1 `/`2 ` prefixes rather than on position: a stray
        // blank line in a vendored feed would otherwise shift every subsequent pair by one and
        // turn the whole file into parse errors.
        let mut i = 0;
        while i + 2 < lines.len() {
            let (l1, l2) = (lines[i + 1], lines[i + 2]);
            if l1.starts_with("1 ") && l2.starts_with("2 ") {
                // ⚠️ A malformed element set is skipped rather than fatal. The feed is
                // third-party text; one bad record should cost one satellite, not the rail.
                if let Ok(tle) = Tle::parse(l1, l2) {
                    out.push(tle);
                }
                i += 3;
            } else {
                i += 1;
            }
        }
        out
    })
}

/// Parsed aerodromes, once.
fn airports() -> &'static [Airport] {
    static CACHE: OnceLock<Vec<Airport>> = OnceLock::new();
    CACHE.get_or_init(|| {
        AIRPORTS_CSV
            .lines()
            .skip(1) // header
            .filter_map(|line| {
                let f: Vec<&str> = line.split(',').collect();
                if f.len() < 5 {
                    return None;
                }
                let lat: f64 = f[3].parse().ok()?;
                let lon: f64 = f[4].parse().ok()?;
                Some(Airport {
                    icao: f[0].to_string(),
                    iata: f[1].to_string(),
                    name: f[2].to_string(),
                    at: Geodetic::surface(lat, lon),
                })
            })
            .collect()
    })
}

/// Great-circle distance in km, for ranking aerodromes by proximity.
///
/// ⚠️ The one piece of coordinate arithmetic in this file, and it is a *selection* rule rather
/// than an estimate: it decides which two aerodromes are nearest and never touches a sigma or a
/// folded position. Every number that reaches the log comes from `olduvai_core`.
fn haversine_km(a: Geodetic, b: Geodetic) -> f64 {
    const R: f64 = 6371.0;
    let (p1, p2) = (a.latitude.to_radians(), b.latitude.to_radians());
    let dp = p2 - p1;
    let dl = (b.longitude - a.longitude).to_radians();
    let h = (dp / 2.0).sin().powi(2) + p1.cos() * p2.cos() * (dl / 2.0).sin().powi(2);
    2.0 * R * h.sqrt().asin()
}

/// The `n` aerodromes nearest a point, nearest first, with their distances in km.
pub fn nearest_airports(to: Geodetic, n: usize) -> Vec<(Airport, f64)> {
    let mut all: Vec<(Airport, f64)> = airports()
        .iter()
        .map(|a| (a.clone(), haversine_km(to, a.at)))
        .collect();
    all.sort_by(|x, y| x.1.partial_cmp(&y.1).unwrap_or(std::cmp::Ordering::Equal));
    all.truncate(n);
    all
}

/// What one satellite was doing overhead at one instant.
#[derive(Debug, Clone)]
pub struct Overhead {
    pub catalog_number: u32,
    pub elevation_deg: f64,
    pub azimuth_deg: f64,
    pub range_km: f64,
    pub element_age_days: f64,
}

/// Satellites above `min_elevation_deg` from `observer` at `at`, highest first.
pub fn overhead_now(observer: Geodetic, at: Utc, min_elevation_deg: f64) -> Vec<Overhead> {
    let mut out: Vec<Overhead> = elements()
        .iter()
        .filter_map(|tle| {
            let pos = propagate(tle, at).ok()?;
            let look = look_angles(observer, &pos, at);
            if look.elevation < min_elevation_deg {
                return None;
            }
            Some(Overhead {
                catalog_number: pos.catalog_number,
                elevation_deg: look.elevation,
                azimuth_deg: look.azimuth,
                range_km: look.range_km,
                element_age_days: pos.tle_epoch_age_days,
            })
        })
        .collect();
    // Highest first: the one most nearly overhead is the one a reader cares about.
    out.sort_by(|a, b| {
        b.elevation_deg
            .partial_cmp(&a.elevation_deg)
            .unwrap_or(std::cmp::Ordering::Equal)
    });
    out
}

/// The sky over one place at one instant: what is up, and how it is arranged.
#[derive(Debug, Clone)]
pub struct Sky {
    /// Satellites at or above the mask, highest first. What [`overhead_now`] returns.
    pub passes: Vec<Overhead>,
    /// Satellites at or above the geometric horizon, including those the mask excluded.
    pub above_horizon: usize,
    /// The elevation mask `passes` and `dop` were computed under, degrees.
    pub mask_deg: f64,
    /// How the satellites above the mask are arranged — see [`sky_now`] for what this is
    /// and is not a statement about. `None` when there are fewer than four, or they are
    /// arranged so that the figure would be noise.
    pub dop: Option<Dop>,
}

/// What is overhead at `at`, and the dilution of precision of that arrangement.
///
/// # ⚠️ What the DOP here describes, which is not what note 40 expected it to
///
/// `notes/40-framework-implementation.md` schedules *"DOP into the satellites rail — replaces
/// the hardcoded sigma"*, on the reading that this file states a satellite-positioning sigma
/// of 25 m as a constant. It does not, and the difference decides what this function may claim:
///
/// - **The only `25` in this file is `25_000.0` metres in [`flight_corridor`]** — the
///   across-track tolerance of the lane between two aerodromes. It is about runways. No
///   arrangement of satellites bears on it, and it is left exactly as it was.
/// - **The satellite reading's width is the `Swath` in [`satellite_observation`]** — 120 km,
///   the size of the region from which a pass is visible. That is a footprint, not a ranging
///   error, and DOP does not derive it either.
/// - ⭐ **And the satellites this server can see are not the ones a receiver ranges against.**
///   `data/sky.tle` vendors `gps-ops` and `galileo`, but every navigation satellite orbits
///   with a period far beyond the 225 minutes at which `olduvai_core::orbit` stops —
///   [`Tle::is_deep_space`] — and `propagate` refuses them rather than approximating. So
///   [`overhead_now`] has never returned one. What is overhead here is the `visual`, `science`,
///   `weather` and `stations` groups: low orbiters that broadcast no ranging signal.
///
/// So the figure returned is **the geometry of the listed satellites**: how well conditioned a
/// four-unknown solve on *those directions* would be. It is a true, recomputable property of
/// that arrangement and a fair answer to "is what is overhead spread across the sky or bunched
/// in one corner of it". ⚠️ It is not the DOP a handset is experiencing, it derives no sigma,
/// and nothing here multiplies it by a ranging error — there is no ranging to have an error.
/// [`Dop::position_sigma_m`] exists in core for the day a receiver reports its own satellites;
/// calling it here would manufacture the very constant this was meant to retire.
///
/// ⭐ **What would make note 40's sentence true** is the deep-space model (SDP4) in core, after
/// which the navigation elements already vendored would propagate and this same function,
/// restricted to them, would be a real GNSS DOP. [`Catalogue`] reports how many element sets
/// are waiting on that, so the gap is a number on the page rather than a comment in a file.
///
/// # Why one propagation pass
///
/// The pass list and the geometry are computed from the *same* looks at the *same* instant.
/// Propagating twice — once for the list, once for the DOP — would be harmless today and would
/// let the two drift the first time one call site changed its mask and the other did not.
pub fn sky_now(observer: Geodetic, at: Utc, mask_deg: f64) -> Sky {
    // The horizon, not the mask: `above_horizon` counts what the mask then excludes, and core
    // applies the mask itself so the DOP and the list cannot disagree about who was admitted.
    let up = overhead_now(observer, at, 0.0);
    let looks: Vec<Look> = up
        .iter()
        .map(|p| Look {
            elevation: p.elevation_deg,
            azimuth: p.azimuth_deg,
            range_km: p.range_km,
        })
        .collect();
    let dop = dilution_of_precision(&looks, mask_deg);
    let above_horizon = up.len();
    let passes: Vec<Overhead> = up
        .into_iter()
        .filter(|p| p.elevation_deg >= mask_deg)
        .collect();

    Sky {
        passes,
        above_horizon,
        mask_deg,
        dop,
    }
}

/// What the vendored element set contains, split by whether it can be propagated.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Catalogue {
    /// Element sets that parsed.
    pub parsed: usize,
    /// Those within the near-earth model, which [`overhead_now`] can place in the sky.
    pub near_earth: usize,
    /// Those beyond it, which are refused. ⚠️ Includes every navigation satellite in the file.
    pub deep_space: usize,
}

/// Count the vendored elements on each side of the propagator's boundary.
///
/// ⭐ A fact about the compiled-in file and the propagator, not about any place or time — so it
/// is computed from the elements alone, by the same predicate `propagate` refuses on.
pub fn catalogue() -> Catalogue {
    let parsed = elements().len();
    let deep_space = elements().iter().filter(|t| t.is_deep_space()).count();
    Catalogue {
        parsed,
        near_earth: parsed - deep_space,
        deep_space,
    }
}

/// The single observation a set of overhead passes supports.
///
/// # ⭐ Why one `Within` and not one per satellite
///
/// Each pass overhead is a separate *fact*, but they are not separate constraints on where the
/// participant is: they were all selected **because** they are visible from the observer. Folding
/// one observation per satellite would count the same geometric statement many times and shrink
/// the sigma by a factor no measurement earned.
///
/// ⚠️ That is the multiple-counting error note 36 §4.6 raises about the four position channels,
/// and here it is unambiguous — these are not independent readings, they are one reading reported
/// N ways. So the *reporting* is per-satellite and the *observation* is one region.
///
/// ⚠️ `Footprint::Swath`, deliberately wide. `characteristic_km` keys attribution to the narrow
/// dimension, and `fusion.rs` derives sigma as half of it in metres — so 120 km across track
/// yields a 60 km sigma, comfortably above the 1 km floor `routes.rs` asserts for this shape
/// because *"a swath narrows the estimate but must not pretend to a fix's precision"*. A pass is
/// visible over a very large area; a narrow swath here would claim a precision the geometry
/// never had.
///
/// Returns `None` when nothing is up, because "no satellite was overhead" constrains nothing and
/// an observation asserting otherwise would be an invention.
pub fn satellite_observation(
    observer: Geodetic,
    at: Utc,
    passes: &[Overhead],
) -> Option<Observation> {
    if passes.is_empty() {
        return None;
    }
    Some(Observation::within(
        observer,
        Footprint::Swath {
            across_track_km: 120.0,
            along_track_km: 900.0,
        },
        Source::Instrument,
        at,
    ))
}

/// The corridor implied by the two nearest aerodromes.
///
/// ⚠️ Returns `None` unless there are two *distinct* aerodromes: a corridor whose endpoints
/// coincide defines no direction, and `routes::observe` refuses it as `incoherent_observation`.
/// Checking here means a participant near a single-airport region gets an honest empty rather
/// than a 422 they cannot act on.
pub fn flight_corridor(observer: Geodetic, at: Utc) -> Option<(Observation, Vec<(Airport, f64)>)> {
    let near = nearest_airports(observer, 2);
    if near.len() < 2 {
        return None;
    }
    let (a, b) = (&near[0].0, &near[1].0);
    if haversine_km(a.at, b.at) < 1.0 {
        return None;
    }
    Some((
        Observation::corridor(
            a.at,
            b.at,
            // ⚠️ 25 km, and deliberately loose. This is a route between two fields, not a
            // measured track: the aircraft using it are somewhere in a broad lane, and a tight
            // sigma would let a *published runway coordinate* outweigh a real GPS fix.
            25_000.0,
            // ⚠️ ThirdParty, not Instrument — nothing here read a device. OpenFlights asserts
            // where a runway is, which is the standing the cell source already has.
            Source::ThirdParty,
            at,
        ),
        near,
    ))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_vendored_elements_parse() {
        // ⭐ The gate this module exists to lift: if this is empty, `no-elements` is still true.
        assert!(elements().len() >= 20, "got {}", elements().len());
    }

    #[test]
    fn the_vendored_aerodromes_parse() {
        assert!(airports().len() > 5_000, "got {}", airports().len());
    }

    #[test]
    fn nearest_aerodromes_are_ranked_geographically() {
        let harare = Geodetic::surface(-17.83, 31.05);
        let near = nearest_airports(harare, 2);
        assert_eq!(near.len(), 2);
        // ⚠️ Asserted on distance rather than on a name: the point is that the ranking is
        // geographic, and a name assertion would break when OpenFlights renames a field.
        assert!(near[0].1 < 60.0, "nearest was {} km away", near[0].1);
        assert!(near[0].1 <= near[1].1, "not sorted");
    }

    #[test]
    fn a_corridor_from_aerodromes_is_a_valid_observation() {
        let harare = Geodetic::surface(-17.83, 31.05);
        let at = Utc::from_ymd_hms(2026, 8, 24, 12, 0, 0.0);
        let (obs, near) = flight_corridor(harare, at).expect("two aerodromes near Harare");
        // ⭐ The check that matters: the shape is a corridor and it is coherent. A `fix` here
        // would drag the estimate onto a runway — note 38 §3.2.
        assert!(obs.is_valid());
        assert!(matches!(obs, Observation::Corridor { .. }));
        assert_eq!(near.len(), 2);
    }

    #[test]
    fn propagation_produces_passes_over_somewhere() {
        // ⚠️ Asserted over a set of observers rather than one: whether a satellite is up over a
        // *given* point at a *given* second is a real astronomical fact and not something a test
        // may assume. Over eight well-separated points, some must be.
        let at = Utc::from_ymd_hms(2026, 8, 24, 12, 0, 0.0);
        let observers = [
            (-17.83, 31.05),
            (51.5, -0.13),
            (40.7, -74.0),
            (35.7, 139.7),
            (-33.9, 18.4),
            (-23.5, -46.6),
            (55.8, 37.6),
            (1.35, 103.8),
        ];
        let total: usize = observers
            .iter()
            .map(|&(la, lo)| overhead_now(Geodetic::surface(la, lo), at, 10.0).len())
            .sum();
        assert!(
            total > 0,
            "no satellite above 10 deg from any of eight points"
        );
    }

    #[test]
    fn a_swath_does_not_pretend_to_a_fixs_precision() {
        // ⭐ The assertion `routes.rs` makes on the accepted-`within` path, made here too so the
        // footprint constant cannot be tightened without this failing first.
        assert!(
            Footprint::Swath {
                across_track_km: 120.0,
                along_track_km: 900.0,
            }
            .characteristic_km()
                * 500.0
                > 1000.0
        );
    }

    #[test]
    fn the_sky_and_its_geometry_come_from_one_propagation() {
        // ⭐ The list and the DOP must be about the same satellites. Checked against the two
        // functions they could otherwise have been computed from separately.
        let at = Utc::from_ymd_hms(2026, 8, 24, 12, 0, 0.0);
        for (la, lo) in [(-17.83, 31.05), (51.5, -0.13), (35.7, 139.7), (-33.9, 18.4)] {
            let here = Geodetic::surface(la, lo);
            let sky = sky_now(here, at, 10.0);

            let listed: Vec<u32> = sky.passes.iter().map(|p| p.catalog_number).collect();
            let direct: Vec<u32> = overhead_now(here, at, 10.0)
                .iter()
                .map(|p| p.catalog_number)
                .collect();
            assert_eq!(listed, direct, "the pass list changed meaning at {la},{lo}");
            assert_eq!(sky.above_horizon, overhead_now(here, at, 0.0).len());
            assert!(sky.above_horizon >= sky.passes.len());

            match sky.dop {
                // ⚠️ `used` is core's count and `passes.len()` is this file's. If they ever
                // differ, the page is showing a DOP for a different sky than the one it lists.
                Some(dop) => {
                    assert_eq!(dop.used, sky.passes.len());
                    assert_eq!(dop.visible, sky.above_horizon);
                    assert!(dop.gdop.is_finite() && dop.gdop >= dop.pdop);
                    assert!(dop.pdop >= dop.hdop && dop.hdop > 0.0);
                }
                // Declined: too few satellites, or four or more arranged degenerately. Both
                // are legitimate skies, so there is nothing further to hold this branch to.
                None => {}
            }
        }
    }

    #[test]
    fn some_sky_somewhere_has_a_geometry_to_report() {
        // ⚠️ Same caution as `propagation_produces_passes_over_somewhere`: whether four
        // satellites clear ten degrees over one point at one second is astronomy, not something
        // a test may assume. Over eight separated points and a day of hours, some must.
        let observers = [
            (-17.83, 31.05),
            (51.5, -0.13),
            (40.7, -74.0),
            (35.7, 139.7),
            (-33.9, 18.4),
            (-23.5, -46.6),
            (55.8, 37.6),
            (1.35, 103.8),
        ];
        let solvable = (0..24)
            .flat_map(|hour| {
                let at = Utc::from_ymd_hms(2026, 8, 24, hour, 0, 0.0);
                observers
                    .iter()
                    .map(move |&(la, lo)| sky_now(Geodetic::surface(la, lo), at, 10.0))
            })
            .filter(|sky| sky.dop.is_some())
            .count();
        assert!(solvable > 0, "no sky had four satellites above ten degrees");
    }

    #[test]
    fn no_navigation_satellite_is_ever_overhead_and_the_catalogue_says_why() {
        // ⭐ The finding the DOP's wording rests on, asserted so it cannot quietly stop being
        // true. The file vendors navigation constellations; the near-earth propagator refuses
        // every one of them; so nothing `overhead_now` returns is a ranging source.
        let c = catalogue();
        assert_eq!(c.parsed, elements().len());
        assert_eq!(c.near_earth + c.deep_space, c.parsed);
        assert!(
            c.deep_space > 0,
            "the vendored file is expected to carry GNSS elements"
        );
        assert!(c.near_earth > 0);

        let at = Utc::from_ymd_hms(2026, 8, 24, 12, 0, 0.0);
        let refused = elements()
            .iter()
            .filter(|t| t.is_deep_space())
            .filter(|t| propagate(t, at).is_ok())
            .count();
        assert_eq!(
            refused, 0,
            "a deep-space element set propagated; the DOP note in `sky_now` is now out of date"
        );
    }

    #[test]
    fn nothing_overhead_yields_no_observation() {
        // ⭐ The honest-empty case, asserted rather than assumed: an empty pass list must not
        // become a region, because "no satellite was overhead" constrains nothing.
        let harare = Geodetic::surface(-17.83, 31.05);
        let at = Utc::from_ymd_hms(2026, 8, 24, 12, 0, 0.0);
        assert!(satellite_observation(harare, at, &[]).is_none());
    }
}
