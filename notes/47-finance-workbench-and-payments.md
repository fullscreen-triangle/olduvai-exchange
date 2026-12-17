# 47 — The finance workbench, a durable foreman record, and payments

Note 46 put costs, levies and places behind `olduvai-server`. This note adds three
things: a foreman record that survives a restart, the settlement and collection of a sale,
and one workbench page for all of it. Every amount is computed by `dcat-ap-plus-finance`.
The exchange holds a session, a file path and a lock, and computes no money of its own.

## 1. What is built

| Item | Where | UI |
|---|---|---|
| Foreman record: append a step, read the record | `GET /v1/foreman`, `POST /v1/foreman/steps` (`record.rs`) | Finance → Foreman |
| Consignment cycle: latest dispatched against latest delivered, same unit | `foreman::consignment`, checked by `check_cycle` | Finance → Foreman |
| A lot built from the record | `lotFromRecord` in `web/src/lib/finance/workbench.js` | Foreman → "Use as the lot" |
| Invoice, levy withholding, remittances of a sale | `POST /v1/finance/settle` runs `tool settle` | Finance → Sale |
| Collection through Paynow (web checkout or a mobile wallet) | `POST /v1/finance/payments` runs `tool pay` | Finance → Sale |
| Gateway callback, confirmed by polling | `POST /api/finance/payments/result` → `tool payment-result` | none (gateway only) |
| A participant's payments and the ledger's chain | `GET /v1/finance/payments`, `POST …/:reference/poll` | Finance → Sale, Problems panel |

The old pages (costs, places, receipts, conventions, payments) redirect into
`/dashboard/finance?view=…`.

## 2. What is stored, and what is not

Both stores live under `OLDUVAI_STATE_DIR`. Without it, the foreman record is kept in
memory only and the payment routes refuse with the `no-durable-ledger` gate.

- `$OLDUVAI_STATE_DIR/foreman/<sha256 of the bearer token>.jsonl`: one participant's steps, append-only and
  replayed on start. The token itself is never written.
- `$OLDUVAI_STATE_DIR/finance/payments.jsonl`: the payment ledger, owned by the tool. Each line carries the
  sha256 of the line before it, and `verify` reports the first broken link. The tool
  refuses to append to a broken chain.

A payer is named in the ledger by the first 16 hex digits of the sha256 of the token. A
wallet number is stored as its last three digits. The buyer's email and the integration
key are never stored.

⚠️ A session token is random and lasts 8 hours, so a new session is a new participant. A
foreman record therefore survives a restart of the server, but not a new sign-in, which is
the identity gap of note 36 §1.1. Closing it needs verified identity, not a different
file name.

## 3. How a payment is made

1. `settle` computes the invoice from the lot and the sale. The withholding is the
   seller firm's assessed levy, the lower endpoint of its liability interval. A person
   is never liable. A quantity given as an interval makes the invoice uncollectable,
   and the invoice says why.
2. `pay` recomputes the invoice and sends its total, never a figure from the browser.
   It refuses an uncollectable invoice, a currency other than the gateway's, a zero
   total, and an invoice that is already paid.
3. The gateway posts its result to `/api/finance/payments/result`. The tool checks the
   SHA-512 hash with the integration key and then polls the gateway before it records a
   state. A forged or altered body is refused and records nothing.
4. The remittances (seller's share, levy) are recorded with `remit` when they are paid
   out. Paynow has no payout interface, so moving that money is a step outside the
   exchange; the ledger records that it happened.

States are `pending`, `paid`, `failed`, `refused`, `disputed`, `refunded`, and
`inconsistent` when the gateway reports an amount other than the invoice total.

## 4. The workbench

Each view of `/dashboard/finance` has three linked columns. In the lot view they are what
the participant entered, every figure the tool computed from it, and the tool's answer with
the receipt that lets anyone compute it again. Selecting a step in one column marks the
figures that rest on it in the others. A bottom panel shows problems (each with the step it concerns), the lineage
of the selected figure, and the checks that ran. `Ctrl+P` opens a command palette, and
`Ctrl+B` and `Ctrl+J` toggle the side bar and the panel. The view and the selection are
kept in the address bar, so a link reopens the same figure.

## 5. Running it

```bash
# server (systemd drop-in on the deployment: olduvai-server.service.d/finance.conf)
OLDUVAI_FINANCE_CMD=/opt/dcat-ap-plus-finance/bin/dcat-ap-plus-finance
OLDUVAI_FINANCE_DIR=/srv/olduvai/crates/olduvai-server/data/finance
OLDUVAI_STATE_DIR=/var/lib/olduvai
PAYNOW_RESULT_URL=https://exchange.groupbench.com/api/finance/payments/result
PAYNOW_RETURN_URL=https://exchange.groupbench.com/dashboard/finance?view=sale
PAYNOW_CURRENCY=USD
# /etc/olduvai/paynow.env, root-only, never in git:
PAYNOW_INTEGRATION_ID=…
PAYNOW_INTEGRATION_KEY=…
```

`OLDUVAI_FINANCE_DIR` is set explicitly because its default is the crate directory at build
time. A tree built in one place and moved to another would otherwise read its tables from
a path that no longer exists.

Until both credentials are set, the Sale view shows the `no-payment-gateway` gate and
takes no money. ⚠️ **They are not set on the deployment** (measured 17 December 2026, note 52
§3.6): the file holds comments only. `sh scripts/paynow.sh status` says which settings the
running engine has, and `sh scripts/paynow.sh set` asks for the two values, puts them in that
file and restarts the engine. Paynow decides between test and live mode per integration. In test mode
only the merchant's own account can pay, and the test wallet numbers in Paynow's
developer documentation give fixed outcomes.

## 6. Open

- `regions.csv` and `tax_rates.csv` are still illustrative, so no levy computed here is
  owed. A real deployment needs the tables a revenue authority has declared.
- Holding a buyer's money before paying the seller may need a licence where the exchange
  operates. That is a legal question, and the code does not answer it.
- Identity (§2). Until a participant is verified, a payment ties a sale to a session and
  not to a person.
