import { authHeaders, crossOrigin, forgetSession, readSession, requireSession, sessionCookie } from "@/lib/api/session";
import { fail, forward, methodNotAllowed } from "@/lib/api/upstream";

/**
 * Invitations and accounts, forwarded to `olduvai-server` (`accounts.rs`), which decides all of
 * it. This route adds two things: the session cookie, on the two operations that open a
 * session, and the refusal of a request another site's page sent.
 *
 * | Route | Who | What |
 * |---|---|---|
 * | `POST invitation { token }` | anyone holding a link | what the invitation offers |
 * | `POST accept { token, email, name, password }` | anyone holding a link | makes the account, signs in |
 * | `POST password { current, new }` | signed in | changes it; every other session ends |
 * | `GET invites`, `POST invites` | operator | list; make one — its token is in that answer only |
 * | `POST invites/:id/revoke` | operator | withdraw a pending invitation |
 * | `GET accounts`, `POST accounts/:id/disabled` | operator | list; disable or restore |
 * | `POST accounts/:id/reset` | operator | a link for a new password — its token is in that answer only |
 * | `POST reset { token, password }` | anyone holding that link | sets the password, signs in |
 *
 * ⚠️ An invitation's token travels in a request **body**, never a path or a query: a URL is
 * written to access logs. For the same reason the link a person opens carries it after `#`,
 * which a browser does not send (`pages/join.js`).
 *
 * ⚠️ "Operator" is checked by the server on every one of these. This file does not look at a
 * role: a check here would be a second answer to a question the server already answers.
 */

const ID = /^[a-z]+_[0-9a-f]{8,64}$/;

/** `[method, upstream path, needs a session, opens a session]`, or `null`. */
function route(method, op) {
  const [a, b, c] = op;
  if (method === "POST" && op.length === 1) {
    if (a === "invitation") return ["/v1/auth/invitation", false, false];
    if (a === "accept") return ["/v1/auth/accept", false, true];
    if (a === "reset") return ["/v1/auth/reset", false, true];
    if (a === "password") return ["/v1/auth/password", true, true];
    if (a === "invites") return ["/v1/auth/invites", true, false];
  }
  if (method === "GET" && op.length === 1 && (a === "invites" || a === "accounts")) {
    return [`/v1/auth/${a}`, true, false];
  }
  if (method === "POST" && op.length === 3 && ID.test(b)) {
    if (a === "invites" && c === "revoke") return [`/v1/auth/invites/${b}/revoke`, true, false];
    if (a === "accounts" && c === "disabled") return [`/v1/auth/accounts/${b}/disabled`, true, false];
    if (a === "accounts" && c === "reset") return [`/v1/auth/accounts/${b}/reset`, true, false];
  }
  return null;
}

export default async function handler(req, res) {
  if (methodNotAllowed(req, res, "GET", "POST")) return;
  const op = Array.isArray(req.query.op) ? req.query.op : [];
  const found = route(req.method, op);
  if (!found) return fail(res, 404, "not_found", "No such account operation.");
  const [path, needsSession, opensSession] = found;

  if (req.method === "POST" && crossOrigin(req, res)) return;
  if (needsSession && requireSession(req, res)) return;

  const r = await forward(path, {
    method: req.method,
    body: req.method === "POST" ? req.body ?? {} : undefined,
    headers: needsSession ? authHeaders(req) : {},
    // ⚠️ Accepting an invitation and changing a password hash a password, slowly on purpose.
    timeoutMs: opensSession ? 20_000 : undefined,
  });
  if (!r.ok) {
    return fail(
      res,
      r.status,
      r.data?.reason ?? r.reason,
      r.data?.detail ?? "The exchange's server did not answer, so nothing was changed."
    );
  }
  if (opensSession) {
    forgetSession(readSession(req)?.token);
    res.setHeader("set-cookie", sessionCookie(r.data.session.token, r.data.session.max_age_s));
    // ⚠️ The token stays in the cookie. The body carries the account and nothing else.
    return res.status(200).json({ ok: true, data: { open: true, account: r.data.account } });
  }
  return res.status(200).json({ ok: true, data: r.data });
}
