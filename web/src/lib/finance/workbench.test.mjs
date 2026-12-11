/**
 * Run: `node --test web/src/lib/finance/workbench.test.mjs`
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import {
  figures,
  inputSteps,
  lotFromRecord,
  matches,
  paletteItems,
  problems,
  related,
  saleRequest,
  stepOf,
} from "./workbench.js";

const base = "urn:x-olduvai:lot/maize-a/";
const answer = {
  base,
  currency: "USD",
  result: {
    agents: [{ agent: `${base}party/haulier`, kind: "firm", label: "Haulier" }],
    activities: [
      {
        activity: `${base}step/deliver`,
        label: "Delivery",
        embodied: {
          "urn:x-olduvai:dimension/outlay": { lower: 846.67, upper: 1428, rests_on: [`direct-cost:${base}step/harvest|x`] },
        },
      },
    ],
    statements: [
      {
        firm: `${base}party/haulier`,
        dimension: "urn:x-olduvai:dimension/outlay",
        own: { lower: 180, upper: 180 },
        true: { lower: 846.67, upper: 1428 },
        status: "solved",
        reasons: [],
        rests_on: [],
      },
    ],
    places: [
      {
        activity: `${base}step/deliver`,
        region: null,
        reason: "margin-below-threshold",
        sources: [{ sensors: ["cell", "gps"], rows: ["fix-1", "tower-1"], possible: ["a", "b"] }],
        rests_on_claim: true,
      },
    ],
    tax: {
      label: "produce levy",
      liabilities: [
        {
          firm: `${base}party/haulier`,
          own: { lower: 20, upper: 24 },
          attributed: { lower: 0, upper: 0 },
          total: { lower: 20, upper: 24 },
          assessed: "0",
          status: "undecided",
          reasons: ["assumed-input"],
          rests_on: [`place:${base}step/deliver`],
        },
      ],
    },
  },
};
const steps = [
  { id: "harvest", party: "farm" },
  { id: "deliver", party: "haulier" },
];

test("an IRI names its step only under the lot's base", () => {
  assert.equal(stepOf(`${base}step/deliver`, base), "deliver");
  assert.equal(stepOf("urn:x-olduvai:lot/other/step/deliver", base), null);
  assert.deepEqual(inputSteps([`place:${base}step/deliver`, `direct-cost:${base}step/harvest|d`], base), ["deliver", "harvest"]);
});

test("every figure names the steps it concerns, and a selection follows them", () => {
  const rows = figures(answer, steps);
  const embodied = rows.find((r) => r.groupKind === "embodied");
  assert.deepEqual(embodied.concerns, ["deliver", "harvest"]);
  const levy = rows.find((r) => r.groupKind === "levy");
  assert.deepEqual(levy.concerns, ["deliver"]);
  assert.equal(levy.assessed, "0");
  const statementRows = rows.filter((r) => r.groupKind === "statement");
  assert.deepEqual(statementRows.map((r) => r.label), ["own", "true"]);
  // Selecting the harvest selects the embodied outlay that rests on its estimated outlay.
  assert.deepEqual(related(rows, ["harvest"]), [embodied.key]);
  assert.equal(rows.find((r) => r.groupKind === "place").status, "undecided");
});

test("a foreman record becomes a lot of the participant's own steps, outlays left blank", () => {
  const record = {
    steps: [
      { tick: 0, activity: "harvested", quantity: { value: 20, unit: "tonnes", source: "asserted", precision: 0.1 } },
      { tick: 1, activity: "dispatched", quantity: { value: 19, unit: "tonnes", source: "asserted", precision: null } },
      { tick: 2, activity: "dispatched", quantity: { value: 18, unit: "tonnes", source: "asserted", precision: null }, supersedes: 1, note: "re-weighed" },
    ],
    superseded: [1],
  };
  const lot = lotFromRecord(record, { lot: "season", period: "2026-12" });
  assert.deepEqual(lot.steps.map((s) => s.id), ["harvested-0", "dispatched-2"]);
  assert.equal(lot.steps[0].quantityLower, "18");
  assert.equal(lot.steps[0].quantityUpper, "22");
  assert.equal(lot.steps[0].basis, "supplied");
  assert.equal(lot.steps[1].quantityUpper, "");
  assert.equal(lot.steps[1].basis, "assumed");
  assert.equal(lot.steps[1].label, "re-weighed");
  assert.equal(lot.steps[1].outlayLower, "");
  assert.deepEqual(lot.uses, [{ step: "dispatched-2", uses: "harvested-0", quantityLower: "18", quantityUpper: "22", basis: "supplied" }]);
});

test("a sale is refused field by field, and kept as strings for the tool", () => {
  const parties = [{ id: "farm" }];
  const bad = saleRequest({ sale: "S 1", seller: "x", buyer: "", lines: [{ item: "", unit: "t", quantityLower: "a", unitPrice: "" }] }, parties);
  assert.equal(bad.errors.length, 6);
  const good = saleRequest(
    { sale: "s-1", seller: "farm", buyer: "Mills", lines: [{ item: "maize", unit: "t", quantityLower: "10", quantityUpper: "", unitPrice: "250.5" }] },
    parties,
  );
  assert.deepEqual(good.sale.lines[0], { item: "maize", unit: "t", quantity: "10", unit_price: "250.5" });
  const banded = saleRequest(
    { sale: "s-1", seller: "farm", buyer: "Mills", lines: [{ item: "maize", unit: "t", quantityLower: "10", quantityUpper: "12", unitPrice: "1" }] },
    parties,
  );
  assert.deepEqual(banded.sale.lines[0].quantity, { lower: "10", upper: "12" });
});

test("problems list what is not solved, and a broken chain is an error", () => {
  const rows = figures(answer, steps);
  const list = problems({ rows, setup: { illustrative: ["regions.csv"] }, chain: { intact: false, broken_at: 3 } });
  assert.ok(list.some((p) => p.message.includes("undecided")));
  assert.ok(list.some((p) => p.message.includes("regions.csv is illustrative")));
  assert.ok(list.some((p) => p.severity === "error" && p.message.includes("entry 3")));
});

test("the palette finds by every word in any order", () => {
  const items = paletteItems({ steps, rows: figures(answer, steps), payments: [], receipts: [], views: [{ id: "lot", label: "Lot" }] });
  assert.ok(items.some((i) => i.kind === "step" && i.id === "deliver"));
  assert.ok(matches({ kind: "figure", label: "levy of haulier › liability" }, "haulier levy"));
  assert.ok(!matches({ kind: "figure", label: "levy of haulier › liability" }, "farm"));
});
