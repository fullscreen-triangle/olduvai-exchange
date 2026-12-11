/**
 * Session reading for the BFF.
 *
 * # What a session is now
 *
 * A participant has an **account** on `olduvai-server` (`crates/olduvai-server/src/accounts.rs`):
 * an email, a name, a role and a password verifier, made by accepting an operator's invitation.
 * Signing in opens a session there and returns its token. This file is where the BFF holds that
 * token: in an `HttpOnly` cookie, forwarded as `Authorization: Bearer …` and never decoded here.
 *
 * ⭐ **The BFF verifies nothing itself.** `olduvai-server` resolves the token on every request
 * (`accounts::gate`) and answers 401 for one it did not issue, one that ended, or one whose
 * account was disabled. So a cookie a browser made up passes [`requireSession`] — which only
 * asks whether there is a cookie to forward — and is refused one hop later by the only thing
 * that can know. A second check written here would be a second answer to the same question.
 *
 * ⚠️ That holds for a route that forwards to the server. A route that spends something of its
 * own — a metered provider, a model — has no later hop to refuse for it, and must call
 * [`requireAccount`], which asks the server.
 *
 * ⚠️ Callers must still handle `null`: a signed-out visitor is the ordinary case, not an error.
 */

import { Reason, fail, forward } from "./upstream";

export const SESSION_COOKIE = "olduvai_session";

/**
 * Returns `{ token }`, or `null` when the browser sent no session cookie.
 *
 * ⚠️ The token is returned for forwarding and nothing more. It carries no name and nothing in
 * it can be read; who it belongs to is the server's answer ([`currentAccount`]).
 */
export function readSession(req) {
  const raw = req.cookies?.[SESSION_COOKIE];
  if (!raw) return null;
  return { token: raw };
}

/**
 * Guard a route that forwards to `olduvai-server`.
 *
 * Returns `true` when the request was rejected, so callers read as
 * `if (requireSession(req, res)) return;`
 */
export function requireSession(req, res) {
  const session = readSession(req);
  if (session) return false;

  fail(res, 401, Reason.UNAUTHENTICATED, "Sign in to use the exchange. Accounts are by invitation.");
  return true;
}

/** Headers that carry the session upstream, for use with `forward`. */
export function authHeaders(req) {
  const session = readSession(req);
  return session ? { authorization: `Bearer ${session.token}` } : {};
}

/**
 * ⚠️ How long an answer from the server about a token is reused, in milliseconds. Authored:
 * long enough that a page making six requests asks once, short enough that a disabled account
 * or a sign-out elsewhere is noticed within the half minute.
 */
const ACCOUNT_TTL_MS = 30_000;
const known = new Map();

/**
 * The account behind this request's session, as the server sees it, or `null`.
 *
 * `{ id, email, name, role, created_at, disabled }`. A failure to reach the server is `null`
 * too: a route that cannot confirm who is asking does not proceed as if it had.
 */
export async function currentAccount(req) {
  const session = readSession(req);
  if (!session) return null;
  const hit = known.get(session.token);
  const now = Date.now();
  if (hit && hit.until > now) return hit.account;
  const r = await forward("/v1/auth/me", { headers: authHeaders(req) });
  const account = r.ok ? r.data?.account ?? null : null;
  // ⚠️ Bounded, so a stream of made-up cookies cannot grow it without limit.
  if (known.size > 5000) known.clear();
  known.set(session.token, { account, until: now + ACCOUNT_TTL_MS });
  return account;
}

/** Forget what was learned about a token: on sign-out, and whenever a token is replaced. */
export function forgetSession(token) {
  if (token) known.delete(token);
}

/**
 * Guard a route that spends something of the BFF's own. Returns the account, or `null` after
 * answering 401 (or 403 when `operator` is asked for and the account is not one).
 */
export async function requireAccount(req, res, { operator = false } = {}) {
  const account = await currentAccount(req);
  if (!account) {
    fail(res, 401, Reason.UNAUTHENTICATED, "Sign in to use the exchange. Accounts are by invitation.");
    return null;
  }
  if (operator && account.role !== "operator") {
    fail(res, 403, "forbidden", "This is an operator's page.");
    return null;
  }
  return account;
}

/**
 * The session cookie.
 *
 * `HttpOnly` so script cannot read it, `SameSite=Lax` so it is not sent cross-site, `Path=/` so
 * the API routes see it. ⚠️ `Secure` is set only outside development: on `http://localhost` a
 * browser drops a `Secure` cookie silently, and the failure looks exactly like a server that
 * did not set one.
 */
export function sessionCookie(value, maxAgeS) {
  const parts = [`${SESSION_COOKIE}=${value}`, "Path=/", "HttpOnly", "SameSite=Lax", `Max-Age=${maxAgeS}`];
  if (process.env.NODE_ENV === "production") parts.push("Secure");
  return parts.join("; ");
}

/**
 * Refuse a state-changing request that a page on another origin sent.
 *
 * `SameSite=Lax` already keeps the cookie off cross-site POSTs. This is the second check: a
 * browser names the page that sent a request in `Origin`, and a sign-in, a sign-out or an
 * invitation that did not come from this site's own pages is not one this site asked for.
 * ⚠️ A request with no `Origin` (a script, a test) is let through: the header is a browser's
 * statement, and its absence is not a forgery.
 *
 * Returns `true` when the request was rejected.
 */
export function crossOrigin(req, res) {
  const origin = req.headers?.origin;
  if (!origin) return false;
  let host;
  try {
    host = new URL(origin).host;
  } catch {
    host = null;
  }
  const mine = req.headers["x-forwarded-host"] ?? req.headers.host;
  if (host && mine && host === mine) return false;
  fail(res, 403, "cross_origin", "This request did not come from the exchange's own pages.");
  return true;
}
