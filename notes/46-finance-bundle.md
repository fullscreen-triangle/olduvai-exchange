# 46 — Costs, levies and places: dcat-ap-plus-finance inside the exchange

`dcat-ap-plus-finance` computes embodied, attributed and hidden costs along provenance
chains. Every value is an interval with a status (solved, undecided, declined) and the list
of assumed inputs it rests on. It also decides which declared region an activity took place
in, using a margin over independent sources, and it refutes claimed windows against shadow
bearings. This note records how the exchange uses it and where the boundaries are.

## 1. What is built

| Item | Where | UI |
|---|---|---|
| Embodied outlay of every step of a lot, cost statement of every party, levy | `POST /v1/finance/assess` runs `dcat-ap-plus-finance statements` | Costs |
| Region of a step by a margin of independent sources | `POST /v1/finance/jurisdiction` runs `tool jurisdiction` | Places |
| Refutation of a claimed window by shadows | `POST /v1/finance/window` runs `tool window` | Places |
| Sources merged when their sensors share an ancestor | `foreman::Ancestry`, `check_cycle_with`; `POST /v1/foreman/check` | Foreman → Check a cycle |
| Published constants | `crates/olduvai-core/conventions.json` (a test fails on drift); `data/finance/conventions.json` | Conventions |
| A recomputable receipt for every answer | `GET /v1/finance/receipts`, `POST …/:n/verify` | Receipts |

A lot is described in the foreman's closed set of activities (`foreman::Activity`). The
server writes it into the tool's tables, runs the tool in a scratch directory and relays the
answer unchanged. `crates/olduvai-server/src/finance.rs` holds the mapping. The backend-for-frontend route is
`web/src/pages/api/finance/[...op].js`, and the form shaping is `web/src/lib/finance/shape.js`.

## 2. Why this does not cross the gate

None of these routes maps a position to an address. A region decision maps a position to a
row of a declared table that sets a levy, and it reads no coordinate function. If a region is
ever used to place a participant in the trie, that use belongs behind the cohesion gate.

## 3. What a participant's word is, here

Every outlay, quantity, claim and evidence row is entered by the participant. The tool keeps
that visible:

- an outlay marked `assumed` appears in `rests_on` of every value it reaches;
- an undecided region carries the claim as `place:<step>`;
- the pages print these lists in words beside the numbers.

Sensor dependencies a participant adds can only merge sources. The browser's GPS and the
tower lookup are declared to share the handset (`data/finance/sensors.csv`). However many
fixes a participant imports, they are therefore one source, and one source never decides a
region.

## 4. Receipts

A receipt keeps every file the tool read, the request, the tool version and the SHA-256 of the
answer. Recompute runs it again from those bytes. A mismatch is reported with both versions
and never repaired. Receipts are held in memory, per participant and append-only, until the
ledger (note 30 §7 step 5) exists.

## 5. Open

- ⚠️ `data/finance/regions.csv` and `tax_rates.csv` are illustrative. Every page says so,
  and they must be replaced by the declared table of the body that sets the levy.
- `bags` carry no levy per tonne; the tool reports `unit-mismatch` rather than guess a weight.
- The foreman record has no store yet (`GET /v1/foreman` answers an empty record), so a lot is
  entered on the Costs page rather than read from the record.

## 6. Running it

Install `dcat-ap-plus-finance`, or set `OLDUVAI_FINANCE_CMD`, for example
`uv run --project <path> dcat-ap-plus-finance`. Without it the finance pages show the
`no-finance-tool` gate. `OLDUVAI_FINANCE_TEST_CMD` turns on the server test that runs the
real tool, and `OLDUVAI_SERVER_BIND` moves the server off `127.0.0.1:8080`.
