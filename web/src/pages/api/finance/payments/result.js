import { fail, forward } from "@/lib/api/upstream";

/**
 * Where the payment gateway posts a payment's status (`PAYNOW_RESULT_URL`).
 *
 * ⚠️ **No session, and the body is not parsed.** The gateway is not a participant, and its
 * message is authenticated by its own hash over its values in the order it sent them. Parsing
 * the form and re-encoding it could reorder or re-escape a value and break that hash, so the
 * raw text goes upstream inside a JSON envelope and `dcat-ap-plus-finance payment-result`
 * verifies it, records it, and confirms it by polling the gateway. Nothing here reads a field.
 */
export const config = { api: { bodyParser: false } };

const LIMIT = 16 * 1024;

function raw(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on("data", (c) => {
      size += c.length;
      if (size > LIMIT) {
        reject(new Error("too large"));
        req.destroy();
      } else chunks.push(c);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

export default async function handler(req, res) {
  if (req.method !== "POST") {
    res.setHeader("allow", "POST");
    return fail(res, 405, "method_not_allowed", "The gateway posts here.");
  }
  let body;
  try {
    body = await raw(req);
  } catch {
    return fail(res, 413, "too_large", "Not a gateway status.");
  }
  const result = await forward("/v1/finance/payments/result", {
    method: "POST",
    body: { body },
    timeoutMs: 60_000,
  });
  // ⚠️ A non-2xx answer makes the gateway send the status again, up to ten times: right for an
  // outage, and harmless for a forgery, which is refused each time.
  if (result.ok) return res.status(200).json({ ok: true });
  return res.status(result.status >= 400 ? result.status : 502).json({ ok: false, reason: result.data?.error ?? result.reason });
}
