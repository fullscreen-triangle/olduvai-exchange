//! HTTP surface over `olduvai-core`.
//!
//! ⚠️ **Transport only.** Every endpoint in `notes/30-programming-structure.md` §6 is a
//! thin translation from JSON to a core call and back. No encoding, no ranking, no
//! synthesis rule lives here — if it did, the web client (which calls the same core
//! through WASM) could disagree with the server about a participant's address, and
//! nothing would detect it.
//!
//! # ⭐ Which routes are live, and why those and not the others
//!
//! The address-path endpoints are still stubbed, and must stay that way until the cohesion
//! gate passes (§7 step 3). Wiring them to placeholder logic would create exactly the second
//! implementation this architecture exists to prevent.
//!
//! The position and foreman routes in [`routes`] are live, on `olduvai-core`'s own argument
//! (see its crate doc, *"Build order"*): `fusion` sits *on* the coordinate path but stops
//! short of it, exposing no function that maps a position to a coordinate, a `Trit` or an
//! `Address`. ⚠️ The test to keep applying as routes are added here is not "does this touch a
//! position" but **"does this expose a mapping from a position to an address"**. The moment
//! one does, it belongs behind the gate with the rest.
//!
//! `foreman` qualifies more simply: it never depended on a coordinate function at all.

use axum::{
    routing::{get, post},
    Json, Router,
};
use serde_json::json;

/// ⭐ Costs, levies and places, computed by `dcat-ap-plus-finance` over what a participant
/// enters, with a receipt for every answer. Transport only: the tool is the computation, and
/// none of it maps a position to an address.
/// ⭐ Who a bearer token is, checked: accounts by invitation, sessions, and the gate that
/// hands every route a verified account id in place of whatever string the caller sent.
mod accounts;
mod finance;
mod participant;
/// ⭐ The running position filter. Storage and ordering only — every arithmetic step is a
/// call into `olduvai_core::fusion`. See the module doc for why that is not a breach of the
/// transport-only rule above.
mod positions;
mod record;
mod routes;
/// ⭐ Search over the exchange's own words (spraypaint, compiled in, over a copied list of
/// files) and over the published literature (folly, an external command). Neither ranks a
/// participant, and nothing either finds becomes evidence.
mod search;
mod seed;

async fn health() -> Json<serde_json::Value> {
    Json(json!({
        "status": "ok",
        "core_version": env!("CARGO_PKG_VERSION"),
        // Absent until a CoordinateFn exists. Clients must treat a null here as
        // "addresses are not yet meaningful", not as a default.
        "coordinate_fn": serde_json::Value::Null,
    }))
}

/// The router, built separately from `main` so the tests can drive it without a socket.
pub fn app(state: routes::AppState) -> Router {
    app_with(state, search::SearchState::from_env())
}

/// [`app`] over a search state the caller holds, so `main` can warm it.
fn app_with(state: routes::AppState, search: search::SearchState) -> Router {
    Router::new()
        .route("/health", get(health))
        .route("/v1/position", get(routes::position))
        // ⚠️ Same path, two verbs, and they are not symmetric: `POST` appends a reading to the
        // log, `GET` reports what this source has already contributed. Splitting them onto
        // different paths would suggest they are different resources, and they are not — they
        // are the write and the read of one.
        .route(
            "/v1/observe/:source",
            post(routes::observe).get(routes::readings),
        )
        // ⭐ A read that reads. `/v1/observe/flights` reports aerodromes too, and folds a
        // corridor while it does; this one is for a caller that wants the list and nothing
        // written. See `routes::aerodromes`.
        .route("/v1/aerodromes", get(routes::aerodromes))
        // The sky over a declared place (a profile's). Computes, and folds nothing.
        .route("/v1/sky", get(routes::sky))
        // A satellite's track from elements the caller supplies. Computes, and folds nothing.
        .route("/v1/orbit/track", post(routes::orbit_track))
        .with_state(state)
        .merge(finance::router(finance::FinanceState::from_env()))
        // ⭐ The foreman record, kept per participant and replayed after a restart when
        // `OLDUVAI_STATE_DIR` is set. See `record`.
        .merge(record::router(record::RecordState::from_env()))
        .merge(search::router(search))
}

/// The router the server runs: every route of [`app`] behind the accounts gate, and the
/// accounts' own routes beside them.
///
/// ⚠️ [`app`] alone takes any bearer string as a participant. It is what the route tests
/// drive, and it must never be what listens: `main` serves this one.
pub fn served(state: routes::AppState, accounts: accounts::AccountsState) -> Router {
    served_with(state, accounts, search::SearchState::from_env())
}

fn served_with(
    state: routes::AppState,
    accounts: accounts::AccountsState,
    search: search::SearchState,
) -> Router {
    app_with(state, search)
        .merge(accounts::router(accounts.clone()))
        .layer(axum::middleware::from_fn_with_state(
            accounts,
            accounts::gate,
        ))
}

#[tokio::main]
async fn main() {
    tracing_subscriber::fmt::init();

    let accounts = accounts::AccountsState::from_env();
    // ⚠️ `eprintln!`, not `tracing`, for the two lines below. `tracing_subscriber::fmt::init`
    // with the `env-filter` feature prints nothing below ERROR unless `RUST_LOG` is set
    // (measured: a start with it unset logged no line at all), and a first-run link that is
    // only printed at the right log level is a server nobody can get into.
    if !accounts.durable() {
        eprintln!(
            "olduvai-server: OLDUVAI_STATE_DIR is not set, so accounts are kept in memory and a restart forgets them"
        );
    }
    // ⭐ While no operator exists, the way to make one is a link in this output, valid until
    // it is used or the server restarts. `accounts::AccountsState::first_run` says why.
    if let Some(token) = accounts.first_run(accounts::now()) {
        let origin = std::env::var("OLDUVAI_PUBLIC_ORIGIN")
            .unwrap_or_else(|_| "http://localhost:3000".into());
        eprintln!(
            "olduvai-server: no operator account exists. Open this link once to make one: {}/join#{}",
            origin.trim_end_matches('/'),
            token
        );
    }

    // ⭐ The search corpus is built now, in the background, so the first search does not pay
    // for it (`search::SearchState::warm`).
    let search = search::SearchState::from_env();
    search.warm();

    let app = served_with(routes::AppState::new(), accounts, search);

    // ⚠️ Loopback by default; `OLDUVAI_SERVER_BIND` moves the port (a second instance beside a
    // running one), and binding beyond loopback is a deployment decision, not a default.
    let bind = std::env::var("OLDUVAI_SERVER_BIND").unwrap_or_else(|_| "127.0.0.1:8080".into());
    let listener = tokio::net::TcpListener::bind(&bind)
        .await
        .unwrap_or_else(|e| panic!("bind {bind}: {e}"));

    tracing::info!("olduvai-server listening on http://{bind}");
    axum::serve(listener, app).await.expect("serve");
}
