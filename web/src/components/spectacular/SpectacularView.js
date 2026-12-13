import { useEffect, useLayoutEffect, useRef, useState } from "react";

import { draw } from "@/lib/spectacular/runtime";

/**
 * spectacular's linked views, mounted on a spec and its columns.
 *
 * Props:
 *   - `spec(columns)` — a function from the number of grid columns the panel has room for
 *     (4 at 900 px and wider, 2 below that, 1 under 520 px) to a spec. A function, not a value, because the layout
 *     is part of the spec and only the panel knows its width.
 *   - `columns` — wire columns (`lib/spectacular/wire.js`).
 *   - `onSelect(rows)` — the indices of the rows that pass every brush, as a `Set`, or `null`
 *     when nothing is brushed. With a spec `key`, `onKeys(keys)` gets the key values instead
 *     (a `Set` of strings, or `null`).
 *   - `selectKeys` — a `Set` of key values to select from outside (`Handle.select`), or `null`
 *     to clear that selection. Needs a spec with a `key`.
 *   - `reset` — a value whose change clears every brush. spectacular's views keep their own
 *     brush state, so clearing means remounting.
 *   - `onHandle(handle|null)` — the live handle, for callers that need `toSVG()`.
 *
 * # ⭐ The mount logic is raw2dcat's
 *
 * `raw2dcat/web/src/components/Crossfilter.tsx` solved the three things that go wrong when a
 * WASM-backed view is mounted from React, and this follows it:
 *
 *   1. **It waits for a width.** spectacular sizes its grid when it mounts. Mounted inside a
 *      tab that is not yet shown, it measures zero and lays every view out at the minimum.
 *      A `ResizeObserver` holds the mount until the panel has a width.
 *   2. **A host element per mount.** A mount still resolving when the next one starts must
 *      not draw into the next one's element, so each mount gets a fresh child and removes it.
 *   3. **A late handle is destroyed on arrival.** If the effect was cleaned up while `draw`
 *      was resolving, the handle that arrives belongs to nobody, and keeping it would leak a
 *      worker.
 *
 * # ⚠️ No spinner that can spin forever
 *
 * Before the first mount there is a one-line "Drawing…", and every failure replaces it with
 * the reason (`not available: …`), including a spec the runtime refused, with its problems.
 * A blank panel would read as "no data", which is a different claim.
 *
 * # ⚠️ Echoes are suppressed
 *
 * Pushing a selection in with `select(keys)` fires the views' update, which would report the
 * same selection back through `onKeys` and, in a parent that pushes what it receives, loop. A
 * report equal to the last pushed set is therefore not passed up.
 */
export default function SpectacularView({ spec, columns, onSelect, onKeys, selectKeys = null, reset, onHandle, minHeight = 240 }) {
  const el = useRef(null);
  const handleRef = useRef(null);
  const pushed = useRef(null);
  const callbacks = useRef({});
  callbacks.current = { onSelect, onKeys, onHandle };

  const [grid, setGrid] = useState(null);
  const [state, setState] = useState({ kind: "waiting" });

  useLayoutEffect(() => {
    const o = new ResizeObserver(([e]) => {
      const width = e.contentRect.width;
      // One column on a phone. Two charts side by side in 350 px are each too narrow to brush.
      if (width > 0) setGrid(width >= 900 ? 4 : width >= 520 ? 2 : 1);
    });
    o.observe(el.current);
    return () => o.disconnect();
  }, []);

  useEffect(() => {
    if (grid == null || !columns) return undefined;
    let handle = null;
    let gone = false;
    pushed.current = null;
    callbacks.current.onSelect?.(null);
    callbacks.current.onKeys?.(null);
    setState({ kind: "drawing" });

    const host = document.createElement("div");
    el.current.append(host);

    let built;
    try {
      built = spec(grid);
    } catch (err) {
      setState({ kind: "failed", reason: String(err?.message ?? err) });
      host.remove();
      return undefined;
    }

    draw(host, built, columns)
      .then((h) => {
        if (gone) {
          h.destroy();
          return;
        }
        handle = h;
        handleRef.current = h;
        callbacks.current.onHandle?.(h);
        h.onUpdate((s) => {
          const all = s.selectedCount === s.rows;
          callbacks.current.onSelect?.(all ? null : new Set(h.selectedRows()));
          if (callbacks.current.onKeys && built.key) {
            const keys = all ? null : new Set(h.selectedKeys());
            if (!sameSet(keys, pushed.current)) callbacks.current.onKeys(keys);
          }
        });
        setState({ kind: "ready" });
      })
      .catch((err) => setState({ kind: "failed", reason: String(err?.message ?? err) }));

    return () => {
      gone = true;
      handle?.destroy();
      if (handleRef.current === handle) {
        handleRef.current = null;
        callbacks.current.onHandle?.(null);
      }
      host.remove();
    };
    // `spec` is expected to be stable per data (memoised by the caller); remount for new data,
    // a reset, or another number of grid columns.
  }, [spec, columns, reset, grid]);

  useEffect(() => {
    const h = handleRef.current;
    if (!h || state.kind !== "ready") return;
    if (sameSet(selectKeys, pushed.current)) return;
    pushed.current = selectKeys ? new Set(selectKeys) : null;
    try {
      h.select(selectKeys ? [...selectKeys] : null);
    } catch (err) {
      setState({ kind: "failed", reason: String(err?.message ?? err) });
    }
  }, [selectKeys, state.kind]);

  return (
    // A view has a least width it can be drawn at. On the narrowest phones (320 px) that is
    // wider than the panel, so the panel scrolls sideways and the page does not.
    <div className="spectacular-view max-w-full overflow-x-auto" style={{ minHeight }}>
      {!columns ? (
        <p className="text-[12px] text-muted/70">No rows to draw.</p>
      ) : state.kind === "drawing" || state.kind === "waiting" ? (
        <p className="text-[12px] text-muted/70">Drawing…</p>
      ) : null}
      {state.kind === "failed" ? (
        <p className="text-[12px] leading-relaxed text-muted">
          The views are not available: {state.reason}
        </p>
      ) : null}
      <div ref={el} />
    </div>
  );
}

function sameSet(a, b) {
  if (a === b) return true;
  if (!a || !b || a.size !== b.size) return false;
  for (const x of a) if (!b.has(x)) return false;
  return true;
}
