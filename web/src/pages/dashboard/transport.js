import RailPage from "@/components/RailPage";
import HaulBoard from "@/components/transport/HaulBoard";

/**
 * Transport: routes a consignment could take, held as bands and ranked only where they separate.
 *
 * # ⭐ What changed, and what did not
 *
 * This page rendered `<RailPage />` and nothing else for as long as it existed, because its
 * endpoint was `/api/process/transport` → `/v1/coalitions/assemble`, which is behind the
 * cohesion gate. That is still true of **coalition legs**, and `/api/process/transport` still
 * answers that gate for anyone who asks it.
 *
 * `notes/40-framework-implementation.md` §3.1 and step 4 said what the rail should show in the
 * meantime: *"the hop gradient … ranked by the cell algebra, so a route wins only when its cell
 * is separated from the runner-up. Ported as such. This becomes the `transport` rail, which is
 * currently a stub."* The library half of that was ported — `lib/silk/journey.js`, `tree.js`,
 * `probes.js` — tested, and called by nothing. `HaulBoard` is the caller.
 *
 * ⚠️ So the manifest entry's `api` moved to `/api/journey/board`, and with it the fallback gate:
 * what this page waits on is no longer the cohesion test but *a position to route from*, the
 * same thing weather and terrain wait on. Leaving `cohesion-gate` there would have told a
 * participant to wait on an experiment for a board that needs only a GPS fix — the
 * wrong-precondition gate `navigation.js` records three times over.
 *
 * ⭐ The board is a **render-prop child**, so it mounts only when the response is `ok` and
 * never has to handle a blocked payload; and it sits *below* the declaration, which says before
 * any row is read that every figure on it is a third party's assertion.
 */
export default function Page() {
  return <RailPage>{(data) => <HaulBoard data={data} />}</RailPage>;
}
