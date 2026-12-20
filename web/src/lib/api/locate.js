import { forward } from "./upstream";
import { authHeaders, currentAccount, readSession } from "./session";
import { parsePlaceParam } from "../profile/store.js";

/**
 * Where the participant is, for any route that draws something around them.
 *
 * ⚠️ **Moved here from `pages/api/feeds/[feed].js`, unchanged.** It was extracted inside that
 * file when terrain became the second feed centred on a position; the transport rail
 * (`pages/api/journey/[probe].js`) is the first caller *outside* it, and `upstream.js` is
 * explicit that a helper shared between routes lives in `lib/`, not under `pages/api`. The
 * function body and its comments below are the feed's own, byte for byte — the four checks, in
 * the same order, with the same `blockedBy` values `RailPage` and `GATES` already render.
 *
 * ⭐ The reason it is one function and not a copy per route is the reason it was extracted in
 * the first place: the check that matters most, `rests_on_observation`, is the one a second
 * implementation is likeliest to omit, because the code works without it and only lies.
 */

/**
 * Resolve the participant's folded position, or the reason there isn't one.
 *
 * Returns `{ok: true, at, estimate, declared}` or `{ok: false, response}` where `response` is
 * the already formed refusal — the caller returns it unchanged. `declared` is true when `at` is
 * a profile's place and not the folded position (see the branch below).
 *
 * ⭐ Extracted when `terrain` became the second feed centred on the participant's position, and
 * needed *the same four checks in the same order*. Duplicating them would have been four chances
 * for the two pages to drift apart on what counts as a known location — and the check that
 * matters most, `rests_on_observation`, is precisely the one a second implementation would be
 * likeliest to omit, because the code works without it and only lies.
 *
 * ⚠️ `blockedBy` values are unchanged from the weather implementation, because `RailPage` and
 * `GATES` already render them.
 */
export async function locate(req, declaration, { centredOn, allowDeclared = false }) {
  // ⚠️ Checked here rather than by `requireSession`, which would 401. A signed-out visitor
  // looking at the page should be told what the page needs, not rejected by it — and
  // `blockedBy` is the vocabulary `RailPage` already renders.
  //
  // ⭐ But it must be told the *right* thing. This branch previously answered
  // `no-observations`, which is the gate for *"you are signed in and have submitted no fix"* —
  // so a signed-out reader was told to submit a GPS fix, and submitting one would have failed
  // for a reason the page never named. ⚠️ That single mislabel cost two debugging sessions:
  // every diagnosis, mine included, chased position acquisition while the actual state was
  // *not signed in*. A gate that names the wrong precondition is worse than no gate, because
  // it is actionable and the action does not work.
  if (!readSession(req)) {
    return {
      ok: false,
      response: {
        blockedBy: "no-session",
        note: `${centredOn} is drawn around the participant's folded position, and a position is folded per participant. There is no session here, so there is no one to fold one for. ⚠️ This is not a statement about your observations — signing in is what this page is waiting on.`,
        declaration,
      },
    };
  }

  // ⭐ A profile's place, when the caller allows one and the request names one (`at=lat,lon`).
  //
  // The feeds were centred on the folded position and on nothing else, and the weather feed's
  // header says why a coordinate from the query string was refused: a grid around a place
  // nobody observed looked exactly like one around a measured position. Since note 54 a
  // profile (note 48) is what the items are reported for, and its place is one the
  // participant **declared**. That is a different thing from an observed position, so it is
  // answered as a different thing: `declared: true`, no sigma, and every caller puts both in
  // its `centre`, where the page prints "declared" beside the coordinates. It is offered only
  // to a caller that asks for it (`allowDeclared`): a route from the holding still starts
  // where the participant is.
  //
  // ⚠️ The account is confirmed with the server here. The folded-position branch below
  // confirms it by asking the server for the position; this branch asks the server nothing
  // else, so without the check a request with a made-up cookie would spend the exchange's
  // provider keys.
  if (allowDeclared && req.query?.at !== undefined) {
    const place = parsePlaceParam(String(req.query.at));
    if (!place) {
      return {
        ok: false,
        response: {
          blockedBy: "no-observations",
          note: `${centredOn} was asked for a declared place, and \`at\` was not a latitude and a longitude ("lat,lon").`,
          declaration,
        },
      };
    }
    if (!(await currentAccount(req))) {
      return {
        ok: false,
        response: {
          blockedBy: "no-session",
          note: `${centredOn} is drawn for a signed-in participant, and this session is not one the server knows. Signing in is what this page is waiting on.`,
          declaration,
        },
      };
    }
    return { ok: true, at: place, estimate: { sigma_m: null }, declared: true };
  }

  const position = await forward("/v1/position", { headers: authHeaders(req) });

  if (!position.ok) {
    return {
      ok: false,
      response: {
        blockedBy: "upstream-unreachable",
        upstream: position.reason,
        note: `The provider is reachable, but the position ${centredOn.toLowerCase()} would be centred on is folded by olduvai-server, which did not answer. This is an outage, not a statement about the ground or the weather.`,
        declaration,
      },
    };
  }

  // ⚠️ `estimate` is the wrapper the server actually sends — `routes.rs:137` returns
  // `{estimate, declaration, log_length, cache_consistent}` and every field below lives inside
  // it. Written first as `data.at ?? data.estimate.at`, which resolved correctly by accident and
  // implied a top-level shape upstream never sends; a reader would have believed the wrong
  // contract from code that worked.
  const estimate = position.data?.estimate;
  const at = estimate?.at;
  // ⭐ The check that stops anything being drawn around the prior. `/v1/position` answers 200
  // even with an empty log, returning the seed coordinate at a 200 km sigma — the honest
  // encoding of *we do not know where you are* (note 33 §7). A page must not read it as an
  // answer, and this field is what distinguishes them.
  const measured = estimate?.rests_on_observation === true;

  if (!measured || typeof at?.latitude !== "number" || typeof at?.longitude !== "number") {
    return {
      ok: false,
      response: {
        blockedBy: "no-observations",
        note: "No position has been observed yet, so there is nothing to centre on. The engine's uninformed prior is 200 km wide — far wider than anything this page draws — and sampling around it would show a precision nobody measured. Submit a GPS fix and this fills in.",
        declaration,
      },
    };
  }

  return { ok: true, at, estimate, declared: false };
}
