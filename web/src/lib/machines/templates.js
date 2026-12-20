/**
 * Starting declarations for the machines an exchange participant keeps.
 *
 * # ⚠️ Every life here is a template default
 *
 * A wearing part's life is its maker's figure. It is printed in the operator's manual and it
 * differs between two tractors of one size. The exchange has no such figures, so each template
 * carries wide defaults with `basis: "assumed"`, and every standing computed from one says
 * `assumed` beside it. Typing the manual's figure over a default makes that part `declared`.
 * `notes/48` §2.1 did the same for crop thresholds, for the same reason.
 *
 * # Which count a kind is serviced by
 *
 * A tractor, a harvester and a stationary engine are serviced by the **running hour**: they work
 * standing still, and many have no odometer. A lorry and a pickup are serviced by **distance**.
 * Some parts age by the calendar whatever the machine does. The engine takes all three counts
 * and reports which one is ahead.
 *
 * # Conditions
 *
 * A factor names a condition the engine knows (`dust`, `loaded`, `hot`, …) and says how many
 * times faster the part wears under it. The share of work done under that condition is the
 * keeper's to state. ⚠️ A share that is not stated is unknown, anywhere from never to always, so
 * the part's band widens and more parts read `inspect`. That is the honest answer to a question
 * nobody has answered, and stating the share narrows it.
 */

const band = (lo, hi) => ({ lo, hi });

function part(key, name, act, { hours, km, months, factors = [] }) {
  return {
    key,
    name,
    ...(km ? { life_km: band(...km) } : {}),
    ...(months ? { life_months: band(...months) } : {}),
    ...(hours ? { life_hours: band(...hours) } : {}),
    factors: factors.map(([condition, axis, lo, hi]) => ({ condition, axis, factor: band(lo, hi) })),
    act: { label: act },
    readable: false,
    basis: "assumed",
  };
}

/** The conditions a keeper can state a share for, with the engine's own keys. */
export const CONDITIONS = Object.freeze([
  { key: "dust", label: "In dust" },
  { key: "loaded", label: "Near full load" },
  { key: "hot", label: "In heat" },
  { key: "towing", label: "Towing" },
  { key: "stop_go", label: "Stop and go" },
]);

/** The meters a kind carries: what a reading of it can show. */
export const METERS = Object.freeze({
  hours: { key: "hours", label: "Hour meter", unit: "h" },
  km: { key: "km", label: "Odometer", unit: "km" },
});

export const KINDS = Object.freeze([
  {
    id: "tractor",
    label: "Tractor",
    carrier: "diesel",
    meters: ["hours"],
    parts: [
      part("grease", "Grease points", "Grease", { hours: [10, 50] }),
      part("engine_oil", "Engine oil and filter", "Change oil and filter", { hours: [250, 500], factors: [["dust", "hours", 1, 1.5]] }),
      part("air_filter", "Air filter element", "Replace the element", { hours: [500, 1000], factors: [["dust", "hours", 2, 4]] }),
      part("fuel_filter", "Fuel filter", "Replace the filter", { hours: [500, 1000] }),
      part("hydraulic_oil", "Transmission and hydraulic oil", "Change oil and filters", { hours: [1000, 1500], factors: [["loaded", "hours", 1, 1.5]] }),
      part("front_axle_oil", "Front axle oil", "Change the oil", { hours: [1000, 1500] }),
      part("coolant", "Coolant", "Renew the coolant", { months: [24, 48] }),
      part("battery", "Battery", "Test, and replace when weak", { months: [36, 60], factors: [["hot", "time", 1, 1.5]] }),
    ],
  },
  {
    id: "harvester",
    label: "Combine harvester",
    carrier: "diesel",
    meters: ["hours"],
    parts: [
      part("grease", "Grease points", "Grease", { hours: [10, 50] }),
      part("engine_oil", "Engine oil and filter", "Change oil and filter", { hours: [250, 500], factors: [["dust", "hours", 1, 1.5]] }),
      part("air_filter", "Air filter element", "Replace the element", { hours: [250, 500], factors: [["dust", "hours", 2, 4]] }),
      part("fuel_filter", "Fuel filter", "Replace the filter", { hours: [500, 1000] }),
      part("belts", "Drive belts", "Inspect and replace", { hours: [400, 800], factors: [["loaded", "hours", 1, 1.5]] }),
      part("chains", "Elevator and feeder chains", "Adjust, and replace when stretched", { hours: [400, 800], factors: [["dust", "hours", 1, 2]] }),
      part("hydraulic_oil", "Hydraulic oil", "Change oil and filters", { hours: [1000, 1500] }),
      part("coolant", "Coolant", "Renew the coolant", { months: [24, 48] }),
    ],
  },
  {
    id: "lorry",
    label: "Lorry",
    carrier: "diesel",
    meters: ["km", "hours"],
    parts: [
      part("engine_oil", "Engine oil and filter", "Change oil and filter", { km: [15000, 30000], months: [12, 12], factors: [["dust", "distance", 1, 1.5]] }),
      part("air_filter", "Air filter element", "Replace the element", { km: [30000, 60000], factors: [["dust", "distance", 2, 4]] }),
      part("fuel_filter", "Fuel filter", "Replace the filter", { km: [30000, 60000] }),
      part("brake_linings", "Brake linings", "Replace the linings", { km: [60000, 120000], factors: [["loaded", "distance", 1.2, 2]] }),
      part("tyres", "Tyres", "Replace the set", { km: [60000, 120000], factors: [["loaded", "distance", 1.1, 1.6]] }),
      part("gearbox_oil", "Gearbox and axle oil", "Change the oil", { km: [100000, 200000] }),
      part("coolant", "Coolant", "Renew the coolant", { months: [24, 48] }),
    ],
  },
  {
    id: "pickup",
    label: "Pickup",
    carrier: "diesel",
    meters: ["km"],
    parts: [
      part("engine_oil", "Engine oil and filter", "Change oil and filter", { km: [7500, 15000], months: [12, 12], factors: [["dust", "distance", 1, 1.5]] }),
      part("air_filter", "Air filter element", "Replace the element", { km: [15000, 40000], factors: [["dust", "distance", 2, 4]] }),
      part("brake_pads", "Brake pads", "Replace the pads", { km: [30000, 60000], factors: [["loaded", "distance", 1.2, 2]] }),
      part("tyres", "Tyres", "Replace the set", { km: [40000, 80000], factors: [["loaded", "distance", 1.1, 1.6]] }),
      part("coolant", "Coolant", "Renew the coolant", { months: [24, 48] }),
    ],
  },
  {
    id: "engine",
    label: "Pump or generator",
    carrier: "diesel",
    meters: ["hours"],
    parts: [
      part("engine_oil", "Engine oil and filter", "Change oil and filter", { hours: [100, 250], factors: [["dust", "hours", 1, 1.5]] }),
      part("air_filter", "Air filter element", "Replace the element", { hours: [250, 500], factors: [["dust", "hours", 2, 4]] }),
      part("fuel_filter", "Fuel filter", "Replace the filter", { hours: [500, 1000] }),
      part("coolant", "Coolant", "Renew the coolant", { months: [24, 48] }),
    ],
  },
]);

export const kindOf = (id) => KINDS.find((k) => k.id === id) ?? null;

/** The sentence every figure from a template carries. */
export const TEMPLATE_SOURCE = "template default, not the maker's figure";

/**
 * A machine's declaration from a template, in the engine's shape.
 *
 * `name` is what the keeper calls the machine. The parts are copied, so editing one machine's
 * figures never changes another's.
 */
export function declarationFrom(kindId, { id, name }) {
  const kind = kindOf(kindId);
  if (!kind) throw new Error(`no machine kind \`${kindId}\``);
  return {
    id,
    org: "self",
    name,
    make: "",
    body: kind.label,
    carrier: kind.carrier,
    attributes: {},
    parts: JSON.parse(JSON.stringify(kind.parts)),
    summary: "",
    published: false,
  };
}
