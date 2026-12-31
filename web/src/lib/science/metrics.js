/**
 * Measures of how well bands held, and of what an answer rests on.
 *
 * - how much narrower a band became ([`contraction`]);
 * - how often past bands held the value that then came ([`coverage`]);
 * - how far point values lay from a reference ([`errors`]);
 * - how many steps a quantity stands from a reading ([`depths`]);
 * - which original sensors a quantity rests on ([`ancestry`]), and how many of its paths
 *   share none ([`independent`]).
 *
 * ⚠️ A narrower band is not a more accurate one: `coverage` is what holds a band to what
 * happened. Two paths that end in the same sensor are one observation counted twice, which
 * is why `independent` counts sensors and not paths.
 *
 * Pure. Tests: `node --test web/src/lib/science/science.test.mjs`.
 */

const finite = (x) => typeof x === "number" && Number.isFinite(x);

/** `1 - final / initial`, or `null` when the first width is not a positive finite number. */
export function contraction(initialWidth, finalWidth) {
  if (!finite(initialWidth) || !finite(finalWidth) || !(initialWidth > 0)) return null;
  return 1 - finalWidth / initialWidth;
}

/**
 * The share of rows whose `actual` lies in `[low, high]`. Rows with an end or the value
 * missing are counted apart, never as misses.
 */
export function coverage(rows) {
  let within = 0;
  let below = 0;
  let above = 0;
  let unknown = 0;
  for (const r of rows) {
    if (!finite(r.low) || !finite(r.high) || !finite(r.actual)) unknown += 1;
    else if (r.actual < r.low) below += 1;
    else if (r.actual > r.high) above += 1;
    else within += 1;
  }
  const n = within + below + above;
  return { n, within, below, above, unknown, share: n ? within / n : null };
}

/** Mean signed error, mean absolute error and root mean square error of `estimate - reference`. */
export function errors(pairs) {
  const d = pairs.filter(([e, r]) => finite(e) && finite(r)).map(([e, r]) => e - r);
  if (!d.length) return { n: 0, bias: null, mae: null, rmse: null };
  const n = d.length;
  return {
    n,
    bias: d.reduce((s, x) => s + x, 0) / n,
    mae: d.reduce((s, x) => s + Math.abs(x), 0) / n,
    rmse: Math.sqrt(d.reduce((s, x) => s + x * x, 0) / n),
  };
}

/**
 * How many steps each node stands from a node nothing leads to, along the longest way.
 *
 * `edges` are `[from, to]`. A node with no incoming edge has depth 0. A node on a cycle, or
 * reached only through one, has no depth: it is in `cyclic`.
 */
export function depths(edges) {
  const into = new Map();
  const out = new Map();
  const nodes = new Set();
  for (const [from, to] of edges) {
    nodes.add(from);
    nodes.add(to);
    into.set(to, (into.get(to) ?? 0) + 1);
    if (!out.has(from)) out.set(from, []);
    out.get(from).push(to);
  }
  const depth = new Map();
  const queue = [...nodes].filter((n) => !into.has(n));
  for (const n of queue) depth.set(n, 0);
  const left = new Map(into);
  while (queue.length) {
    const n = queue.shift();
    for (const to of out.get(n) ?? []) {
      depth.set(to, Math.max(depth.get(to) ?? 0, depth.get(n) + 1));
      left.set(to, left.get(to) - 1);
      if (left.get(to) === 0) queue.push(to);
    }
  }
  const cyclic = [...nodes].filter((n) => (left.get(n) ?? 0) > 0);
  for (const n of cyclic) depth.delete(n);
  return { depth, cyclic };
}

/**
 * The original sources each node rests on: the nodes with no incoming edge that lead to it.
 * A source rests on itself. Returns a `Map` from node to a sorted list.
 */
export function ancestry(edges) {
  const from = new Map();
  const nodes = new Set();
  for (const [a, b] of edges) {
    nodes.add(a);
    nodes.add(b);
    if (!from.has(b)) from.set(b, []);
    from.get(b).push(a);
  }
  const memo = new Map();
  const of = (n, seen) => {
    if (memo.has(n)) return memo.get(n);
    const parents = from.get(n);
    if (!parents) {
      memo.set(n, [n]);
      return [n];
    }
    if (seen.has(n)) return [];
    seen.add(n);
    const all = new Set();
    for (const p of parents) for (const s of of(p, seen)) all.add(s);
    seen.delete(n);
    const list = [...all].sort();
    memo.set(n, list);
    return list;
  };
  const result = new Map();
  for (const n of nodes) result.set(n, of(n, new Set()));
  return result;
}

/**
 * The most paths that can be chosen so that no two share a sensor.
 *
 * `paths` are lists of sensors. Three estimates that all read one instrument give 1. The
 * search is exhaustive, so it is for a handful of paths (at most twenty).
 */
export function independent(paths) {
  const sets = paths.map((p) => new Set(p)).filter((s) => s.size > 0);
  if (sets.length > 20) throw new Error("independent() is for at most twenty paths");
  let best = 0;
  const disjoint = (a, b) => {
    for (const x of a) if (b.has(x)) return false;
    return true;
  };
  const grow = (i, chosen) => {
    if (chosen.length + (sets.length - i) <= best) return;
    if (i === sets.length) {
      best = Math.max(best, chosen.length);
      return;
    }
    if (chosen.every((c) => disjoint(c, sets[i]))) grow(i + 1, [...chosen, sets[i]]);
    grow(i + 1, chosen);
  };
  grow(0, []);
  return best;
}
