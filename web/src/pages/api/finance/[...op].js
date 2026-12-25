import { authHeaders, requireSession } from "@/lib/api/session";
import { fail, forward, notImplemented, Reason } from "@/lib/api/upstream";

/**
 * Costs, levies, places, conventions and receipts — all computed upstream by
 * `dcat-ap-plus-finance` through `olduvai-server` (`crates/olduvai-server/src/finance.rs`).
 *
 * ⚠️ Session and shaping only, as `lib/api/upstream.js` requires. Nothing here builds a table,
 * decides a region or checks a digest: the lot and the records go upstream exactly as the page
 * sent them, and the answer comes back exactly as the tool wrote it.
 *
 * One file for every operation because they are one upstream module; `op` is the path after
 * `/api/finance/`. The one exception is `payments/result`, which the payment gateway posts to:
 * it has no session and must reach upstream byte for byte, so it has its own file.
 */

/** A run starts an interpreter and may solve a small economy: seconds, not milliseconds. */
const TOOL_TIMEOUT_MS = 150_000;

/**
 * `[method, pattern, upstream path, needs session]`. `conventions` is public: the constants
 * are published, so reading them should not need a participant.
 */
const ROUTES = [
  ["GET", /^setup$/, () => "/v1/finance/setup", true],
  ["GET", /^conventions$/, () => "/v1/finance/conventions", false],
  ["POST", /^(assess|jurisdiction|window)$/, (m) => `/v1/finance/${m[1]}`, true],
  ["GET", /^receipts$/, () => "/v1/finance/receipts", true],
  ["GET", /^receipts\/(\d+)$/, (m) => `/v1/finance/receipts/${m[1]}`, true],
  ["POST", /^receipts\/(\d+)\/verify$/, (m) => `/v1/finance/receipts/${m[1]}/verify`, true],
  ["POST", /^check$/, () => "/v1/foreman/check", true],
  ["POST", /^settle$/, () => "/v1/finance/settle", true],
  ["GET", /^payments$/, () => "/v1/finance/payments", true],
  ["POST", /^payments$/, () => "/v1/finance/payments", true],
  ["POST", /^payments\/([a-z0-9_-]{1,140})\/poll$/, (m) => `/v1/finance/payments/${m[1]}/poll`, true],
  // ⭐ Balances: read mine, open an account, and name a payment between two. The owner is the session's,
  // never one the page sent, and the answer holds no balance of anyone else.
  ["GET", /^balances$/, () => "/v1/finance/balances", true],
  ["POST", /^balances$/, () => "/v1/finance/balances", true],
  ["POST", /^balances\/pay$/, () => "/v1/finance/balances/pay", true],
  // The operator's money desk. The server refuses anyone who is not an operator.
  ["GET", /^balances\/desk$/, () => "/v1/finance/balances/desk", true],
  ["POST", /^balances\/(deposit|withdraw|commission)$/, (m) => `/v1/finance/balances/${m[1]}`, true],
  // ⭐ The foreman record: read it, and append a step. The server marks every step asserted.
  ["GET", /^foreman$/, () => "/v1/foreman", true],
  ["POST", /^foreman\/steps$/, () => "/v1/foreman/steps", true],
];

export const config = { api: { bodyParser: { sizeLimit: "1mb" } } };

export default async function handler(req, res) {
  const op = [].concat(req.query.op ?? []).join("/");
  const route = ROUTES.find(([method, pattern]) => method === req.method && pattern.test(op));

  if (!route) {
    return fail(res, 404, "unknown_operation", `No finance operation ${req.method} ${op}.`);
  }
  const [method, pattern, path, needsSession] = route;
  if (needsSession && requireSession(req, res)) return;

  const result = await forward(path(op.match(pattern)), {
    method,
    body: method === "POST" ? req.body ?? {} : undefined,
    headers: authHeaders(req),
    timeoutMs: TOOL_TIMEOUT_MS,
  });

  if (result.ok) return res.status(200).json({ ok: true, data: result.data });

  // ⭐ Three different failures, kept apart because each tells the reader something different:
  // the server is down; the tool is not installed (a gate, with its own entry in GATES); or the
  // tool ran and refused what was sent (shown beside the form, in the tool's own words).
  if (result.reason === Reason.UPSTREAM_UNREACHABLE || result.reason === Reason.UPSTREAM_TIMEOUT) {
    return notImplemented(res, {
      blockedBy: "upstream-unreachable",
      note: "Costs and places are computed by olduvai-server, which did not answer. This is an outage, not a statement about your entries.",
      upstream: result.reason,
    });
  }
  if (result.data?.blockedBy) {
    return notImplemented(res, { blockedBy: result.data.blockedBy, note: result.data.detail });
  }
  // A request the server could not read (a unit it does not know, a missing field) comes back as
  // plain text rather than JSON; it is still the server's answer about the entries, so show it.
  const raw = result.data?.raw;
  return res.status(result.status).json({
    ok: false,
    reason:
      result.data?.error ??
      result.data?.reason ??
      (raw && result.status < 500 ? "invalid_request" : result.reason),
    detail: result.data?.detail ?? raw ?? "The finance tool did not answer.",
  });
}
