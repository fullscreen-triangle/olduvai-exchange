import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import SpectacularView from "@/components/spectacular/SpectacularView";
import { ENGINE_BUILD } from "@/lib/spectacular/runtime";
import {
  VERDICTS,
  VERDICT_PALETTE,
  crossfilterColumns,
  crossfilterSpec,
  flowColumns,
  flowSpec,
} from "@/lib/spectacular/projection";

/**
 * The Explore tab of the projection workbench: a weather report's statements, drawn.
 *
 * Props:
 *   - `report` — the report of `lib/gdw/report.js` (profile, source, statements, verdicts).
 *   - `onSelect(ids)` — the statement ids that pass every brush here, as a `Set`, or `null`
 *     when nothing is brushed. The workbench shows them in its other columns.
 *   - `selected` — a `Set` of statement ids selected elsewhere in the workbench, or `null`.
 *     Pushed into both views with `Handle.select`.
 *
 * # What is drawn
 *
 * Two mounts, both keyed by statement id (see `lib/spectacular/projection.js` for why two):
 *
 *   1. **The crossfilter**: verdict, requirement, stage and tool as bars; the hour and the
 *      share of each band past its threshold as histograms; a strip of every hour of every
 *      requirement; a requirement × verdict matrix; every band as an interval on its
 *      requirement's own axis. A brush in any of them filters all the others.
 *   2. **The flow**: requirement → engine tool → verdict, as layers.
 *
 * ⭐ A selection in either is pushed into the other, so clicking `→ violated` in the flow
 * shows in the strip *when* the violations fell, and brushing a week in the hour histogram
 * shows in the flow which requirements they belong to.
 *
 * # ⚠️ What is not pushed back
 *
 * `select(keys)` is a filter of its own on top of a view's brushes. Pushing a mount's own
 * selection back into it would add a filter equal to what its brushes already pass, and
 * every later brush could only narrow from there, never widen. So a selection is pushed into
 * the *other* mount only, and a `selected` prop equal to what this component just reported
 * (the workbench echoing it) is not pushed anywhere.
 */
export default function ProjectionExplore({ report, onSelect, selected = null }) {
  const statements = report?.statements ?? [];
  const total = statements.length;

  const crossCols = useMemo(() => (total ? crossfilterColumns(report) : null), [report, total]);
  const flowCols = useMemo(() => (total ? flowColumns(report) : null), [report, total]);
  const crossBuild = useCallback((grid) => crossfilterSpec(report, { columns: grid }), [report]);
  const flowBuild = useCallback(() => flowSpec(report), [report]);

  const [reset, setReset] = useState(0);
  const [intoCross, setIntoCross] = useState(null);
  const [intoFlow, setIntoFlow] = useState(null);
  const [passing, setPassing] = useState(null);
  const emitted = useRef(null);

  const relay = useCallback(
    (keys, from) => {
      emitted.current = keys;
      setPassing(keys);
      if (from === "cross") setIntoFlow(keys);
      else setIntoCross(keys);
      onSelect?.(keys);
    },
    [onSelect]
  );

  const fromCross = useCallback((keys) => relay(keys, "cross"), [relay]);
  const fromFlow = useCallback((keys) => relay(keys, "flow"), [relay]);

  // A selection made elsewhere in the workbench: push it into both mounts, unless it is the
  // one this component just reported.
  useEffect(() => {
    if (sameSet(selected, emitted.current)) return;
    setIntoCross(selected);
    setIntoFlow(selected);
    setPassing(selected);
  }, [selected]);

  const clear = () => {
    emitted.current = null;
    setIntoCross(null);
    setIntoFlow(null);
    setPassing(null);
    setReset((n) => n + 1);
    onSelect?.(null);
  };

  if (!total) {
    return (
      <p className="text-sm text-muted">
        This report has no statements: no requirement of the profile met an hour of the
        forecast, so there is nothing to draw.
      </p>
    );
  }

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Legend />
        <button
          type="button"
          onClick={clear}
          className="rounded-lg border border-border px-3 py-1.5 text-[12px] text-light transition-colors hover:bg-surfaceHover"
          title="Clear every brush and selection"
        >
          {passing ? `${passing.size} of ${total} statements pass · clear` : `All ${total} statements`}
        </button>
      </div>

      <section>
        <h3 className="mb-3 text-[11px] uppercase tracking-widest text-muted/70">
          Statements, linked
        </h3>
        <SpectacularView
          spec={crossBuild}
          columns={crossCols}
          onKeys={fromCross}
          selectKeys={intoCross}
          reset={reset}
          minHeight={480}
        />
      </section>

      <section>
        <h3 className="mb-3 text-[11px] uppercase tracking-widest text-muted/70">
          Requirement → engine tool → verdict
        </h3>
        <SpectacularView
          spec={flowBuild}
          columns={flowCols}
          onKeys={fromFlow}
          selectKeys={intoFlow}
          reset={reset}
          minHeight={360}
        />
        <p className="mt-2 text-[12px] leading-relaxed text-muted/60">
          Each statement is two edges here, requirement to tool and tool to verdict, so a
          band&apos;s width is its count of hours. Clicking a node selects every statement
          through it.
        </p>
      </section>

      <p className="text-[11px] leading-relaxed text-muted/40">
        Drawn with spectacular, {ENGINE_BUILD.repository}@{ENGINE_BUILD.commit.slice(0, 7)} (
        {ENGINE_BUILD.branch}), vendored as one file.
      </p>
    </div>
  );
}

function Legend() {
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-[12px] text-muted">
      {VERDICTS.map((v) => (
        <li key={v} className="flex items-center gap-1.5">
          <span
            className="inline-block h-2.5 w-2.5 rounded-sm"
            style={{ background: VERDICT_PALETTE[v] }}
          />
          {v}
        </li>
      ))}
    </ul>
  );
}

function sameSet(a, b) {
  if (a === b) return true;
  if (!a || !b || a.size !== b.size) return false;
  for (const x of a) if (!b.has(x)) return false;
  return true;
}
