import { authHeaders, requireSession } from "@/lib/api/session";
import { fail, forward, notImplemented, Reason } from "@/lib/api/upstream";
import { shapeSession } from "@/lib/search/folly";

/**
 * Search, computed upstream by `olduvai-server` (`crates/olduvai-server/src/search.rs`):
 * spraypaint over the exchange's own words, folly over the published literature.
 *
 * ⚠️ Session and shaping only, as `lib/api/upstream.js` requires. The one shaping step is
 * `shapeSession`, which cuts folly's ~400 KB session down to what the page renders without
 * reordering or re-judging anything in it.
 *
 * `scopes`, `exchange` and `literature/probe` are public: the notes are published with the
 * code, and a probe names one public index. A literature *run* needs a participant, because it
 * is kept for whoever started it.
 */

/** A run is started and read, never waited on; these bound one request, not one run. */
const TIMEOUT_MS = 30_000;
const PROBE_TIMEOUT_MS = 50_000;

/** `[method, pattern, upstream path, needs session, timeout]`. */
const ROUTES = [
  ["GET", /^scopes$/, () => "/v1/search/scopes", false, 15_000],
  ["POST", /^exchange$/, () => "/v1/search/exchange", false, TIMEOUT_MS],
  ["POST", /^literature$/, () => "/v1/search/literature", true, TIMEOUT_MS],
  ["GET", /^literature$/, () => "/v1/search/literature", true, TIMEOUT_MS],
  ["POST", /^literature\/probe$/, () => "/v1/search/literature/probe", false, PROBE_TIMEOUT_MS],
  ["GET", /^literature\/([\w-]+)$/, (m) => `/v1/search/literature/${m[1]}`, true, TIMEOUT_MS],
  ["POST", /^literature\/([\w-]+)\/branch$/, (m) => `/v1/search/literature/${m[1]}/branch`, true, TIMEOUT_MS],
];

export const config = { api: { bodyParser: { sizeLimit: "16kb" } } };

export default async function handler(req, res) {
  const op = [].concat(req.query.op ?? []).join("/");
  const route = ROUTES.find(([method, pattern]) => method === req.method && pattern.test(op));
  if (!route) {
    return fail(res, 404, "unknown_operation", `No search operation ${req.method} ${op}.`);
  }
  const [method, pattern, path, needsSession, timeoutMs] = route;
  if (needsSession && requireSession(req, res)) return;

  const result = await forward(path(op.match(pattern)), {
    method,
    body: method === "POST" ? req.body ?? {} : undefined,
    headers: authHeaders(req),
    timeoutMs,
  });

  if (result.ok) {
    const isRun = method === "GET" && /^literature\/[\w-]+$/.test(op);
    const data = isRun ? { ...result.data, session: shapeSession(result.data?.session) } : result.data;
    return res.status(result.status === 202 ? 202 : 200).json({ ok: true, data });
  }

  // The same three failures the finance route keeps apart: the server is down; a tool is not
  // installed (a gate the operator clears); or the request itself was refused, in the
  // server's own words, shown beside the search box.
  if (result.reason === Reason.UPSTREAM_UNREACHABLE || result.reason === Reason.UPSTREAM_TIMEOUT) {
    return notImplemented(res, {
      blockedBy: "upstream-unreachable",
      note: "Search runs on olduvai-server, which did not answer. This is an outage, not a statement about your question.",
      upstream: result.reason,
    });
  }
  if (result.data?.blockedBy) {
    return notImplemented(res, { blockedBy: result.data.blockedBy, note: result.data.detail });
  }
  return res.status(result.status).json({
    ok: false,
    reason: result.data?.error ?? result.reason,
    detail: result.data?.detail ?? "The search did not answer.",
  });
}
