import {
  authHeaders,
  crossOrigin,
  currentAccount,
  forgetSession,
  readSession,
  sessionCookie,
} from "@/lib/api/session";
import { fail, forward, methodNotAllowed } from "@/lib/api/upstream";

/**
 * Sign in, read who is signed in, sign out.
 *
 * `olduvai-server` holds the accounts and decides every one of these
 * (`crates/olduvai-server/src/accounts.rs`). This route does the one thing only the BFF can:
 * it keeps the session token in an `HttpOnly` cookie, so no script on any page ever holds it.
 *
 * | | |
 * |---|---|
 * | `GET` | `{ open, account }`: the account as the server sees it, or `open: false` |
 * | `POST { email, password }` | signs in and sets the cookie |
 * | `DELETE` | ends the session on the server and clears the cookie |
 *
 * ⚠️ The token is never in a response body. `GET` answers the *fact* and the account's public
 * fields; handing the value to script would defeat `HttpOnly`.
 *
 * ⚠️ There is no route here that makes an account. Accounts are by invitation, and accepting
 * one is `/api/auth/accept`.
 */
export default async function handler(req, res) {
  if (methodNotAllowed(req, res, "GET", "POST", "DELETE")) return;

  if (req.method === "GET") {
    const account = await currentAccount(req);
    // A cookie the server no longer honours is cleared, so the browser stops sending it.
    if (!account && readSession(req)) res.setHeader("set-cookie", sessionCookie("", 0));
    return res.status(200).json({ ok: true, data: { open: Boolean(account), account } });
  }

  if (crossOrigin(req, res)) return;

  if (req.method === "DELETE") {
    const session = readSession(req);
    if (session) {
      await forward("/v1/auth/signout", { method: "POST", headers: authHeaders(req) });
      forgetSession(session.token);
    }
    res.setHeader("set-cookie", sessionCookie("", 0));
    return res.status(200).json({ ok: true, data: { open: false, account: null } });
  }

  const { email, password } = req.body ?? {};
  if (typeof email !== "string" || typeof password !== "string" || !email || !password) {
    return fail(res, 400, "invalid_request", "Give your email and your password.");
  }
  // ⚠️ A longer timeout than a read: the server's password check is slow on purpose.
  const r = await forward("/v1/auth/signin", { method: "POST", body: { email, password }, timeoutMs: 20_000 });
  if (!r.ok) {
    return fail(
      res,
      r.status,
      r.data?.reason ?? r.reason,
      r.data?.detail ?? "The exchange's server did not answer. Nobody was signed in."
    );
  }
  forgetSession(readSession(req)?.token);
  res.setHeader("set-cookie", sessionCookie(r.data.session.token, r.data.session.max_age_s));
  return res.status(200).json({ ok: true, data: { open: true, account: r.data.account } });
}
