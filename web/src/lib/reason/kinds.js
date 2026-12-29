/**
 * Which check and which verdict a reason takes, by its kind.
 *
 * A reason with no `kind` asks for one estimate over a horizon: it is checked by asking the
 * same question of every earlier day (`check.js`) and its verdict is the narrowest estimate
 * that kept its budget (`verdict.js`). A reason about cycles checks and judges differently
 * (`cycles.js`), and this is the one place that says which.
 */

import { check } from "./check.js";
import { captureVerdict, checkCycles, scopeVerdict, stageVerdict, waveVerdict } from "./cycles.js";
import { estimator } from "./run.js";
import { verdict } from "./verdict.js";

/** Hold a reason's answer to the past. `slots` are the answer's own. */
export function checkOf(reason, extension, read, slots, params, dcs) {
  // A scope is a closure over what was stated and supplied: there is no past to hold it to.
  if (reason.kind === "scope") return { classes: {}, rows: [], first: null, last: null };
  if (reason.kind === "stage" || reason.kind === "capture" || reason.kind === "wave") return checkCycles(reason, read, slots, params, dcs, estimator(dcs, params.alpha));
  return check(reason, extension, read, params, dcs);
}

/** The exchange's verdict on a reason. */
export function verdictOf(reason, slots, checked, params) {
  if (reason.kind === "stage") return stageVerdict(reason, slots, checked);
  if (reason.kind === "capture") return captureVerdict(reason, slots, checked, params);
  if (reason.kind === "wave") return waveVerdict(reason, slots, checked);
  if (reason.kind === "scope") return scopeVerdict(reason, slots);
  return verdict(reason, slots, checked, params);
}
