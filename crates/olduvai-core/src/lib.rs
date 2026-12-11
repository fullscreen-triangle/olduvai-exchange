//! Olduvai Exchange — deterministic core.
//!
//! Everything in this crate is a pure function of its inputs. No clock, no RNG, no I/O, no
//! network. That is not an aesthetic preference: the encoder must produce byte-identical
//! addresses for every caller, forever, or intrinsic addressing, auditability and ledger
//! integrity all fail *silently* (`notes/30-programming-structure.md` §1).
//!
//! The same crate is consumed three ways — natively by the server, through PyO3 by the
//! calibration harness, and through WASM by the web client — so that no second
//! implementation of the encoder can exist to drift from this one.
//!
//! # Modules
//!
//! - [`units`] — quantities that cannot be added across dimensions.
//! - [`provenance`] — per-field source and precision; where a number came from.
//! - [`coords`] — the `(S_k, S_t, S_e)` cube. ⚠️ The coordinate *functions* are
//!   deliberately absent pending the cohesion gate; see the module docs.
//! - [`address`] — the interleaved ternary encoder. The encoding is the index.
//! - [`trie`] — the ternary trie; one traversal serves every query shape.
//! - [`agent`] — separation floors, the character invariant χ, water-filled attention.
//! - [`foreman`] — the append-only activity record and its coherence check.
//! - [`proposal`] — ⭐ the *only* surface through which a model may write.
//! - [`orbit`] — SGP4 propagation. ⭐ A satellite position is a computation, not a lookup:
//!   the TLE and the timestamp go in the ledger, so anyone can recompute the answer.
//! - [`footprint`] — how much ground a reading covers, and whether that is fine enough to
//!   be *about* a given place. A reading carries its footprint the way a value carries its
//!   unit.
//! - [`fusion`] — ⭐ many weak position observations combined into one estimate that knows
//!   how good it is. Not verification: no source here is trusted enough to check another
//!   against, so the operation is combination weighted by admitted noise.
//! - [`cell`] — ⭐ the same commitment as [`fusion`], for every quantity that is not a
//!   position. A price, a journey time or a tonnage is a **band**, never a point, and two
//!   bands that overlap are not ranked — the system declines instead of inventing a number
//!   to break the tie. It also supplies the two things [`fusion`] was missing: a
//!   representation for *unknown* that composes and ranks without ever winning, and ageing,
//!   so evidence loses authority by widening rather than by an eviction rule.
//!
//! # Where AI is, and is not
//!
//! Nothing in this crate calls a model, and nothing in it ever should. A model's output
//! enters through [`proposal`], becomes a [`Field`] only when a participant confirms it,
//! and arrives at [`Source::Asserted`] — evidential weight zero. That is the whole
//! integration surface.
//!
//! The exclusions are load-bearing rather than cautious:
//!
//! - **Not in the address path.** A learned coordinate function silently re-addresses
//!   every participant when it is retrained.
//! - **Not in ranking.** Ranking is longest-common-prefix and has no parameters. A learned
//!   reranker would set every exchange rate invisibly — `Φ_R`, with the weights *as* the
//!   policy.
//! - **Not in synthesis.** A synthesized entry must be recomputable from the ledger years
//!   later by someone who does not have the model.
//!
//! What a model may do is read a document and *suggest* a value, or read prose and suggest
//! a partial [`agent::Self_`]. Both are inspected before use. [`foreman`] and [`agent`] are
//! deterministic despite being the "agent" layer — χ is a graph invariant, attention is
//! bisection on a Lagrange multiplier. That is what lets an agent live inside the core.
//!
//! ⭐ [`orbit`] is the same argument reached from the other side, and is worth stating
//! because a "satellite" module is exactly where a model would otherwise be reached for.
//! A third party's soil-moisture *retrieval* is [`Source::Asserted`] — we take it on faith.
//! A position propagated from a published TLE is [`Source::Instrument`], because the TLE and
//! the timestamp are in the ledger and the arithmetic is published, so anyone can redo it
//! and get our bytes. **Public feed in, our computation out.** That is the only route by
//! which the satellite rail produces evidence rather than context, and it is a route a
//! learned propagator would close.
//!
//! # Build order
//!
//! `notes/30-programming-structure.md` §7 makes the cohesion test a real gate. Steps 4–6
//! (query engine and deterministic synthesis, gate and ledger, DSL) are not in this crate
//! yet, and must not be started until the gate passes.
//!
//! [`agent`], [`foreman`] and [`proposal`] do not jump that gate: none of them depends on
//! a coordinate function, so they are step-1 work that happens to have been reached late.
//!
//! [`orbit`] and [`footprint`] qualify on the same grounds. Neither takes a coordinate
//! function or produces one. ⚠️ [`footprint`] in particular is the *guard* on that path
//! rather than a user of it: [`footprint::Reading::is_distinguishing_for`] is what stops a
//! reading too coarse to separate two participants from ever reaching an address, which is a
//! thing to have in place *before* the coordinate functions exist rather than after.
//!
//! ⚠️ **[`fusion`] does not qualify on those grounds, and needs its own argument.** A fused
//! position is exactly the sort of quantity `S_k` would be derived from, so unlike the two
//! above it genuinely sits on the coordinate path rather than beside it.
//!
//! It stays behind the gate by stopping short of the step that matters. The module produces a
//! position and an uncertainty and offers **no** function mapping either to a coordinate, a
//! [`Trit`], or an [`Address`] — the gate is on coordinate *functions*, not on the
//! measurements they would one day consume. ⭐ The one bridge it exposes,
//! [`fusion::Estimate::extent`], points away from the address path rather than towards it: it
//! feeds [`footprint::Reading::is_distinguishing_for`], so a badly located participant makes
//! readings *less* admissible. Building a guard's input before the thing being guarded is the
//! right order; the check on this module is that the arrow keeps pointing that way.
//!
//! ⭐ **[`cell`] clears the gate more easily than [`fusion`] does**, and for a reason worth
//! recording rather than assuming. It is scalar interval arithmetic over quantities that are
//! not positions — prices, durations, masses — so it never touches `S_k` and offers no map
//! from anything to a [`Trit`] or an [`Address`]. What it does supply is the *decline*
//! procedure ([`cell::rank`]), and a decline is the opposite of an unearned coordinate: it is
//! the refusal to produce one. ⚠️ The check to keep applying is that no function here ever
//! grows a return type in the address family.

#![forbid(unsafe_code)]
#![warn(missing_debug_implementations)]

pub mod address;
pub mod agent;
pub mod cell;
pub mod coords;
pub mod footprint;
pub mod foreman;
pub mod fusion;
pub mod orbit;
pub mod proposal;
pub mod provenance;
pub mod trie;
pub mod units;

pub use address::{Address, ParseAddressError, Trit, FULL_DEPTH};
pub use agent::{
    character_invariant, realised_floor, water_fill, AgentCheck, AgentError, Regime, Scene, Self_,
    Separation, WaterFill,
};
// ⚠️ `Cell` and `Ranking` are re-exported bare because nothing else in the crate claims
// either name. `CellUnit` is *not* shortened to `Unit`, which `units` already owns — the
// two are unrelated (one tags an interval, one forbids cross-dimension addition) and a
// shared name would suggest they compose.
pub use cell::{
    clock_floor_from_sources, compose, compose_worst, is_stale, rank, staleness_widening, Cell,
    CellError, CellUnit, Ranking, Stamp, DEFAULT_CLOCK_FLOOR_MS, HEADWAY_MS, MIN_HALF_WIDTH,
};
pub use coords::{Axis, CoordinateFn, Coordinates, Normalisers, OutOfRange};
pub use footprint::{great_circle_km, Extent, Footprint, Reading, Resolution};
// `Outcome` is deliberately *not* re-exported from either module: `foreman::Outcome`
// (commit/observe/decline) and `proposal::Outcome` (accepted/corrected/rejected) are
// different things, and a single bare `Outcome` at the crate root would make call sites
// ambiguous to a reader even where the compiler could resolve them.
pub use foreman::{
    beta_declaration, check_cycle, Activity, Closure, Coherence, Cycle, Leg, Phase, Record, Step,
};
pub use fusion::{Estimate, Observation, MIN_SIGMA_M, UNINFORMED_SIGMA_M};
pub use orbit::{
    look_angles, overpass_windows, propagate, Geodetic, Look, OrbitError, Overpass, Position, Tle,
    Utc,
};
pub use proposal::{Confirmation, DriftReport, Proposal, Proposer, ResolvedProposal};
pub use provenance::{Confidence, Field, Precision, Source};
pub use trie::{Fallback, Trie};
pub use units::{Bags, Days, Km, Ratio, TonneDay, TonneKm, Tonnes, Unit};

/// ⭐ The authored constants of this crate, as published (`conventions.json` beside
/// `Cargo.toml`).
///
/// Note 20: *"Whoever controls `Φ_R` controls the exchange rates"* — so the numbers a person
/// chose are versioned and published rather than read out of the source by whoever cares to.
/// Each entry carries its value, unit and reason. ⚠️ The file is a statement about this code,
/// and [`tests::conventions_match_the_code`] fails the build the moment one of them drifts
/// from the constant it describes.
pub const CONVENTIONS_JSON: &str = include_str!("../conventions.json");

#[cfg(test)]
mod tests {
    use super::*;
    use crate::footprint::{Extent, Reading, Resolution};
    use crate::provenance::Source;

    fn published() -> std::collections::BTreeMap<String, f64> {
        let entries: Vec<serde_json::Value> =
            serde_json::from_str(CONVENTIONS_JSON).expect("conventions.json is JSON");
        entries
            .iter()
            .map(|e| {
                (
                    e["name"].as_str().expect("name").to_string(),
                    e["value"].as_f64().expect("value"),
                )
            })
            .collect()
    }

    #[test]
    fn conventions_match_the_code() {
        let p = published();
        let expect: &[(&str, f64)] = &[
            (
                "provenance.weight.placeholder",
                Source::Placeholder.weight(),
            ),
            ("provenance.weight.asserted", Source::Asserted.weight()),
            ("provenance.weight.third-party", Source::ThirdParty.weight()),
            ("provenance.weight.instrument", Source::Instrument.weight()),
            (
                "provenance.weight.commercial-record",
                Source::CommercialRecord.weight(),
            ),
            (
                "provenance.weight.weighbridge",
                Source::Weighbridge.weight(),
            ),
            (
                "foreman.unknown-precision-beta",
                foreman::UNKNOWN_PRECISION_BETA,
            ),
            (
                "footprint.extent.point-of-delivery",
                Extent::POINT_OF_DELIVERY.across_km,
            ),
            (
                "footprint.extent.smallholding",
                Extent::SMALLHOLDING.across_km,
            ),
            ("footprint.extent.field", Extent::FIELD.across_km),
            ("footprint.extent.district", Extent::DISTRICT.across_km),
            ("footprint.marginal-factor", Resolution::MARGINAL_FACTOR),
            ("footprint.marginal-discount", Reading::MARGINAL_DISCOUNT),
            ("fusion.uninformed-sigma", fusion::UNINFORMED_SIGMA_M),
            ("fusion.min-sigma", fusion::MIN_SIGMA_M),
            ("cell.headway", cell::HEADWAY_MS),
            ("cell.default-clock-floor", cell::DEFAULT_CLOCK_FLOOR_MS),
            ("orbit.max-useful-tle-age", orbit::Tle::MAX_USEFUL_AGE_DAYS),
            ("agent.max-parts", agent::MAX_PARTS as f64),
            ("address.full-depth", address::FULL_DEPTH as f64),
        ];
        assert_eq!(
            p.len(),
            expect.len(),
            "every published entry is checked, and only those"
        );
        for (name, value) in expect {
            assert_eq!(p.get(*name), Some(value), "{name} drifted from the code");
        }
    }
}
