/**
 * The shapes behind the charts: quartiles and whiskers, a smoothed density, lines of equal
 * value over a grid, a tree from rows, a clustering, a treemap, the parts of overlapping
 * sets, flows between stages, a wavelet transform, and a point in a triangle of three
 * shares.
 *
 * Each returns numbers a chart lays out. None decides anything.
 *
 * Pure. Tests: `node --test web/src/lib/charts/charts.test.mjs`.
 */

import { finite } from "./scale.js";

const sorted = (values) => values.filter(finite).sort((a, b) => a - b);

/** The value at share `p` of a sorted list, between order statistics. */
export function quantileOf(s, p) {
  if (!s.length) return NaN;
  const at = Math.min(1, Math.max(0, p)) * (s.length - 1);
  const lo = Math.floor(at);
  const hi = Math.ceil(at);
  return s[lo] + (s[hi] - s[lo]) * (at - lo);
}

/**
 * What a box plot draws (Tukey): the quartiles and the median, whiskers to the furthest
 * values within 1.5 times the box's height of it, and the values beyond as outliers.
 */
export function boxStats(values) {
  const s = sorted(values);
  if (!s.length) return null;
  const q1 = quantileOf(s, 0.25);
  const median = quantileOf(s, 0.5);
  const q3 = quantileOf(s, 0.75);
  const reach = 1.5 * (q3 - q1);
  const low = s.find((v) => v >= q1 - reach);
  const high = [...s].reverse().find((v) => v <= q3 + reach);
  return { n: s.length, min: s[0], max: s[s.length - 1], q1, median, q3, low, high, outliers: s.filter((v) => v < low || v > high) };
}

/**
 * A smoothed density (Gaussian kernels). The width of a kernel is Silverman's rule of thumb
 * unless one is given, and is returned so a chart can state it.
 */
export function density(values, { points = 60, bandwidth = null, range = null } = {}) {
  const s = sorted(values);
  if (s.length < 2) return { rows: [], bandwidth: null, n: s.length };
  const n = s.length;
  const m = s.reduce((a, b) => a + b, 0) / n;
  const sd = Math.sqrt(s.reduce((a, b) => a + (b - m) ** 2, 0) / (n - 1));
  const iqr = quantileOf(s, 0.75) - quantileOf(s, 0.25);
  const spread = Math.min(sd, iqr > 0 ? iqr / 1.34 : sd) || sd || 1;
  const h = bandwidth ?? 0.9 * spread * n ** -0.2;
  const [lo, hi] = range ?? [s[0] - 2 * h, s[n - 1] + 2 * h];
  const rows = [];
  const k = 1 / (n * h * Math.sqrt(2 * Math.PI));
  for (let i = 0; i < points; i += 1) {
    const x = lo + ((hi - lo) * i) / (points - 1);
    let d = 0;
    for (const v of s) {
      const z = (x - v) / h;
      if (z > -5 && z < 5) d += Math.exp(-0.5 * z * z);
    }
    rows.push({ x, density: d * k });
  }
  return { rows, bandwidth: h, n };
}

/**
 * Lines of equal value over a grid (marching squares): the segments where the surface
 * through the cells' values crosses `level`. Coordinates are in cells, the centre of the
 * first cell at (0, 0), x across and y down. A cell that is not a number breaks the line.
 */
export function contour(values, rows, cols, level) {
  const out = [];
  const at = (r, c) => values[r * cols + c];
  const cross = (a, b) => (level - a) / (b - a);
  for (let r = 0; r < rows - 1; r += 1) {
    for (let c = 0; c < cols - 1; c += 1) {
      const tl = at(r, c);
      const tr = at(r, c + 1);
      const br = at(r + 1, c + 1);
      const bl = at(r + 1, c);
      if (!finite(tl) || !finite(tr) || !finite(br) || !finite(bl)) continue;
      const code = (tl >= level ? 8 : 0) | (tr >= level ? 4 : 0) | (br >= level ? 2 : 0) | (bl >= level ? 1 : 0);
      if (code === 0 || code === 15) continue;
      const top = () => [c + cross(tl, tr), r];
      const right = () => [c + 1, r + cross(tr, br)];
      const bottom = () => [c + cross(bl, br), r + 1];
      const left = () => [c, r + cross(tl, bl)];
      const seg = (a, b) => out.push([...a, ...b]);
      switch (code) {
        case 1: case 14: seg(left(), bottom()); break;
        case 2: case 13: seg(bottom(), right()); break;
        case 3: case 12: seg(left(), right()); break;
        case 4: case 11: seg(top(), right()); break;
        case 6: case 9: seg(top(), bottom()); break;
        case 7: case 8: seg(left(), top()); break;
        case 5: seg(left(), top()); seg(bottom(), right()); break;
        case 10: seg(left(), bottom()); seg(top(), right()); break;
        default: break;
      }
    }
  }
  return out;
}

/**
 * Rows as a tree by a list of keys: `{name, value, rows, children}`, `value` the count of
 * rows (or the sum of `weight(row)`). A row with a key missing stops at the level above.
 */
export function nest(rows, keys, weight = () => 1, name = "all") {
  const root = { name, value: 0, rows: [], children: new Map(), depth: 0 };
  for (const row of rows) {
    const w = weight(row);
    let node = root;
    node.value += w;
    node.rows.push(row);
    for (let d = 0; d < keys.length; d += 1) {
      const k = row[keys[d]];
      if (k == null || k === "") break;
      if (!node.children.has(k)) node.children.set(k, { name: String(k), value: 0, rows: [], children: new Map(), depth: d + 1 });
      node = node.children.get(k);
      node.value += w;
      node.rows.push(row);
    }
  }
  const settle = (n) => ({ name: n.name, value: n.value, rows: n.rows, depth: n.depth, children: [...n.children.values()].map(settle).sort((a, b) => b.value - a.value) });
  return settle(root);
}

/**
 * A tree laid out with its leaves in a row: every node gets `x` (leaves evenly spaced, a
 * parent over the middle of its children) and `y` (its depth, or its `height` when
 * `by` is "height"). Returns `{nodes, links, leaves, depth}`.
 */
export function layoutTree(root, { by = "depth" } = {}) {
  const nodes = [];
  const links = [];
  let leaf = 0;
  let deepest = 0;
  const walk = (n, depth, parent) => {
    const node = { ...n, depth, parent };
    deepest = Math.max(deepest, depth);
    const kids = (n.children ?? []).map((c) => walk(c, depth + 1, node));
    node.kids = kids;
    if (!kids.length) {
      node.x = leaf;
      leaf += 1;
    } else node.x = (kids[0].x + kids[kids.length - 1].x) / 2;
    node.y = by === "height" ? n.height ?? 0 : depth;
    nodes.push(node);
    for (const k of kids) links.push({ from: node, to: k });
    return node;
  };
  walk(root, 0, null);
  return { nodes, links, leaves: leaf, depth: deepest };
}

/**
 * Join the nearest two groups until one is left (average linkage): a tree whose inner
 * nodes carry the distance at which their two halves were joined, as `height`.
 *
 * `items` are `{name, vector}`; `distance(a, b)` compares two vectors. Quadratic in the
 * number of items at each step, so it is for tens of items, not thousands.
 */
export function cluster(items, distance) {
  let groups = items.map((it) => ({ name: it.name, height: 0, members: [it], children: [] }));
  const between = (a, b) => {
    let s = 0;
    let n = 0;
    for (const x of a.members) {
      for (const y of b.members) {
        const d = distance(x.vector, y.vector);
        if (finite(d)) {
          s += d;
          n += 1;
        }
      }
    }
    return n ? s / n : Infinity;
  };
  while (groups.length > 1) {
    let best = [0, 1, Infinity];
    for (let i = 0; i < groups.length; i += 1) {
      for (let j = i + 1; j < groups.length; j += 1) {
        const d = between(groups[i], groups[j]);
        if (d < best[2]) best = [i, j, d];
      }
    }
    const [i, j, d] = best;
    const joined = { name: "", height: Number.isFinite(d) ? d : 0, members: [...groups[i].members, ...groups[j].members], children: [groups[i], groups[j]] };
    groups = groups.filter((_, k) => k !== i && k !== j);
    groups.push(joined);
  }
  return groups[0] ?? null;
}

/** The mean absolute difference of two vectors over the places both hold a number. */
export function meanAbsolute(a, b) {
  let s = 0;
  let n = 0;
  for (let i = 0; i < Math.min(a.length, b.length); i += 1) {
    if (!finite(a[i]) || !finite(b[i])) continue;
    s += Math.abs(a[i] - b[i]);
    n += 1;
  }
  return n ? s / n : NaN;
}

/**
 * A treemap (squarified, Bruls and others 2000): each node of one level as a rectangle
 * whose area is its share of the whole, kept as near square as the row allows.
 *
 * `nodes` are `{value, …}`; returns the same objects with `x, y, w, h`.
 */
export function treemap(nodes, x, y, w, h) {
  const list = nodes.filter((n) => n.value > 0).sort((a, b) => b.value - a.value);
  const total = list.reduce((s, n) => s + n.value, 0);
  const out = [];
  if (!total || w <= 0 || h <= 0) return out;
  const scale = (w * h) / total;
  let rest = list.map((n) => ({ node: n, area: n.value * scale }));
  let box = { x, y, w, h };
  const worst = (row, side) => {
    const s = row.reduce((a, r) => a + r.area, 0);
    const big = Math.max(...row.map((r) => r.area));
    const small = Math.min(...row.map((r) => r.area));
    return Math.max((side * side * big) / (s * s), (s * s) / (side * side * small));
  };
  while (rest.length) {
    const side = Math.min(box.w, box.h);
    let row = [rest[0]];
    let i = 1;
    while (i < rest.length && worst([...row, rest[i]], side) <= worst(row, side)) {
      row = [...row, rest[i]];
      i += 1;
    }
    const s = row.reduce((a, r) => a + r.area, 0);
    if (box.w >= box.h) {
      const cw = s / box.h;
      let cy = box.y;
      for (const r of row) {
        const ch = r.area / cw;
        out.push({ ...r.node, x: box.x, y: cy, w: cw, h: ch });
        cy += ch;
      }
      box = { x: box.x + cw, y: box.y, w: box.w - cw, h: box.h };
    } else {
      const ch = s / box.w;
      let cx = box.x;
      for (const r of row) {
        const cw = r.area / ch;
        out.push({ ...r.node, x: cx, y: box.y, w: cw, h: ch });
        cx += cw;
      }
      box = { x: box.x, y: box.y + ch, w: box.w, h: box.h - ch };
    }
    rest = rest.slice(row.length);
  }
  return out;
}

/**
 * The parts of overlapping sets: for every combination of sets that holds at least one
 * member, the members that are in exactly those sets and no other.
 *
 * `sets` is `{name: iterable of members}`. Returns `{sets: [{name, size}], parts: [{sets:
 * [names], members}]}`, parts largest first.
 */
export function intersections(sets) {
  const names = Object.keys(sets);
  const where = new Map();
  for (const name of names) {
    for (const m of new Set(sets[name])) {
      if (!where.has(m)) where.set(m, []);
      where.get(m).push(name);
    }
  }
  const parts = new Map();
  for (const [member, inSets] of where) {
    const key = inSets.join("\u0000");
    if (!parts.has(key)) parts.set(key, { sets: inSets, members: [] });
    parts.get(key).members.push(member);
  }
  return {
    sets: names.map((name) => ({ name, size: new Set(sets[name]).size })),
    parts: [...parts.values()].sort((a, b) => b.members.length - a.members.length || a.sets.length - b.sets.length),
  };
}

/**
 * Flows between stages: `rows` each give a category at every stage (`stages` are field
 * names). Returns, per stage, its categories with their counts, and between neighbouring
 * stages the count of rows that go from one category to another.
 */
export function flows(rows, stages) {
  const columns = stages.map((stage) => {
    const counts = new Map();
    for (const r of rows) if (r[stage] != null) counts.set(r[stage], (counts.get(r[stage]) ?? 0) + 1);
    return { stage, categories: [...counts.entries()].map(([name, count]) => ({ name, count })) };
  });
  const links = [];
  for (let i = 0; i < stages.length - 1; i += 1) {
    const counts = new Map();
    for (const r of rows) {
      const a = r[stages[i]];
      const b = r[stages[i + 1]];
      if (a == null || b == null) continue;
      const key = `${a}\u0000${b}`;
      if (!counts.has(key)) counts.set(key, { stage: i, from: a, to: b, count: 0, rows: [] });
      const link = counts.get(key);
      link.count += 1;
      link.rows.push(r);
    }
    links.push(...counts.values());
  }
  return { columns, links };
}

/**
 * How strongly a series swings at each period, at each moment (a Morlet wavelet transform,
 * after Torrence and Compo 1998, with ω₀ = 6). The series is evenly spaced with no gaps and
 * has its mean taken off.
 *
 * Returns `{periods, times, power}`: `power[p][t]`, for `steps` moments spread over the
 * series. ⚠️ Near the two ends the transform sees the edge, not the series; `edge[p]` is how
 * many samples from an end that reaches for each period.
 */
export function wavelet(values, { periods, steps = 120, omega = 6 } = {}) {
  const n = values.length;
  const m = values.reduce((s, v) => s + v, 0) / n;
  const x = values.map((v) => v - m);
  const fourier = (4 * Math.PI) / (omega + Math.sqrt(2 + omega * omega));
  const at = Array.from({ length: Math.min(steps, n) }, (_, i) => Math.round((i * (n - 1)) / (Math.min(steps, n) - 1)));
  const power = [];
  const edge = [];
  for (const period of periods) {
    const s = period / fourier;
    const half = Math.min(n - 1, Math.ceil(4 * s));
    edge.push(Math.round(Math.SQRT2 * s));
    const norm = Math.PI ** -0.25 / Math.sqrt(s);
    const row = [];
    for (const t of at) {
      let re = 0;
      let im = 0;
      for (let k = Math.max(0, t - half); k <= Math.min(n - 1, t + half); k += 1) {
        const u = (k - t) / s;
        const g = Math.exp(-0.5 * u * u) * norm;
        re += x[k] * g * Math.cos(omega * u);
        im -= x[k] * g * Math.sin(omega * u);
      }
      row.push(re * re + im * im);
    }
    power.push(row);
  }
  return { periods, times: at, power, edge };
}

/**
 * Where three shares that add to a whole lie in a triangle: `a` at the top, `b` at the
 * bottom left, `c` at the bottom right; `[x, y]` in a unit-sided triangle, y down.
 */
export function ternary(a, b, c) {
  const total = a + b + c;
  if (!finite(total) || total <= 0) return null;
  const pa = a / total;
  const pc = c / total;
  return [pc + pa / 2, (1 - pa) * (Math.sqrt(3) / 2)];
}
