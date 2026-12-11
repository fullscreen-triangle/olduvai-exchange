import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { DEFAULT_CLOCK_FLOOR_MS, coarseStamp, compose, isUnknown, stamp } from "@/lib/silk/cell";
import { DEFAULT_BETA } from "@/lib/silk/journey";
import { ProbeRegistry, TIER, cachedWeatherProbe, geometryProbe, weatherProbe } from "@/lib/silk/probes";
import { ACTION, Orchestrator } from "@/lib/silk/root";
import { KIND } from "@/lib/silk/tree";
import { ROAD_DRIVERS, asProbeResult, exposureLabel, weatherReading } from "@/lib/silk/weather";
import { arrivalMs, mergeStops, planRoutes, routeProbe } from "@/lib/silk/haul";

/**
 * The transport board's agent population, kept alive across renders.
 *
 * # ⭐ What this is the port of
 *
 * The donor's `useJourneyAgents.js`: a hook that holds one `Orchestrator` in a ref so that
 * evidence *accumulates* instead of being recomputed on every render, wires the probe registry
 * to real endpoints, and hands the page a board. `journey.js`'s header is about exactly that —
 * *"the pattern this replaces recomputed a route statelessly on every pass, discarding the edges
 * it had already examined."* Everything under `lib/silk` was ported and tested with nothing
 * calling it; this is the caller.
 *
 * # ⚠️ Where the clock is read, since `lib/silk` never reads one
 *
 * Here, and only here: `Date.now()` once at the top of each tick, wrapped in a stamp and passed
 * down. `journey.js` puts the cost on callers in so many words — *"a caller that has none must
 * read the clock once, at the top, and pass the moment down"* — and this hook is that caller.
 * Every cell on the board is therefore a function of the evidence and the sequence of moments
 * recorded in `trace`, which is what makes a board reproducible from its own record.
 *
 * # ⚠️ Three departures from the donor
 *
 * **No timer.** The donor ticked every 30 seconds for as long as the page was open. A tick can
 * spend a metered call, and a page left open in a tab should not be spending anybody's quota.
 * *Replaced by:* the free probes run once when the board is built — they cost nothing — and a
 * metered call is made only when the participant asks for one, up to a budget they set.
 *
 * **One registry per dimension.** The orchestrator asks "the next unasked probe of this tier on
 * the widest leg" and does not know which probes speak to which quantity. With one registry,
 * ranking on weather would spend router calls that cannot narrow a weather cell. *Replaced by:*
 * `orchestrator.registry` is swapped when the dimension changes — time has geometry and the
 * router, weather has the cached and fresh forecast, price has nothing, because nothing here
 * quotes a price and an empty registry is the honest statement of that.
 *
 * **Road weights.** Exposure is projected with `ROAD_DRIVERS`. See `weather.js` on why the rail
 * table would rank a storm-bound haul as mild.
 *
 * # ⚠️ A changed plan is a new tree
 *
 * Changing the target, the kinds, the speed bracket or the routing margin rebuilds the
 * orchestrator. The speed bracket and the margin are *inside* the evidence — a leg measured
 * under one bracket cannot be kept under another — so there is nothing to carry over that
 * would still be true. Provider answers are cached below for a short while, so a rebuild
 * re-reads them without another provider call.
 */

/** Routing answers are reused for two minutes; a road's travel time is not older news than that. */
const ROUTE_CACHE_MS = 120_000;

/** Forecasts for fifteen: the donor's value, and well inside the provider's hourly step. */
const FORECAST_CACHE_MS = 15 * 60_000;

/**
 * ⚠️ How many ticks one "settle" may take. A bound on a loop, not a budget: the loop ends when
 * the root decides `NOTHING`, which with a finite registry it always does. This catches the
 * case where it somehow does not, so a bug here is a stopped board and not a spinning tab.
 */
const MAX_TICKS = 80;

async function getJson(url) {
  try {
    const r = await fetch(url);
    return await r.json();
  } catch {
    return { ok: false, reason: "offline", detail: "the application server could not be reached" };
  }
}

const pair = (c) => `${c.latitude.toFixed(6)},${c.longitude.toFixed(6)}`;

/** The legs of a route agent, in path order. */
const legsOf = (route) => route.live().filter((a) => a.kind === KIND.LEG);

export function useHaulage(board, settings) {
  const { target, kinds, limit, slowKmh, fastKmh, relativeFloor, mode, dimension, mergeKm } = settings;

  const orchRef = useRef(null);
  const registriesRef = useRef(null);
  const builtFor = useRef(null);
  const generation = useRef(0);
  const detail = useRef(new Map());
  const routeCache = useRef(new Map());
  const forecastCache = useRef(new Map());

  const [view, setView] = useState(null);
  const [busy, setBusy] = useState(false);
  const [calls, setCalls] = useState({ route: 0, forecast: 0 });

  const origin = board?.origin ?? null;

  /**
   * ⭐ Merged before planning. See `haul.js:mergeStops` — two catalogue rows for one market
   * would otherwise be two routes that can never separate.
   */
  const stops = useMemo(
    () => (board?.stops ? mergeStops(board.stops, { withinKm: mergeKm }) : []),
    [board, mergeKm]
  );

  const plans = useMemo(() => {
    if (!origin) return [];
    return planRoutes(origin, stops, {
      target,
      kinds,
      limit,
      // ⭐ The position's own sigma is the floor. See `haul.js:nextHops`.
      floorKm: Number.isFinite(origin.sigma_m) ? origin.sigma_m / 1000 : 0,
    });
  }, [origin, stops, target, kinds, limit]);

  // -------------------------------------------------------------------------
  // Providers — the only code here that reaches a network
  // -------------------------------------------------------------------------

  const fetchRoute = useCallback(
    async (hop) => {
      const from = hop.fromOrigin ? "origin" : pair(hop.from);
      const key = `${from}|${pair(hop.to)}|${mode}`;
      const hit = routeCache.current.get(key);
      if (hit && Date.now() - hit.at < ROUTE_CACHE_MS) return hit.value;

      const body = await getJson(
        `/api/journey/route?from=${encodeURIComponent(from)}&to=${encodeURIComponent(pair(hop.to))}&mode=${mode}`
      );
      setCalls((c) => ({ ...c, route: c.route + 1 }));
      const value = body.ok
        ? { ok: true, route: body.data.route }
        : { ok: false, reason: body.detail ?? body.note ?? body.reason ?? "no answer" };
      // ⚠️ A refusal is cached too. "No road connects these points" does not become false in
      // two minutes, and asking again would spend a call to hear it twice.
      routeCache.current.set(key, { at: Date.now(), value });
      return value;
    },
    [mode]
  );

  const forecastKey = (c) => `${c.latitude.toFixed(2)},${c.longitude.toFixed(2)}`;

  const fetchForecastList = useCallback(async (coord) => {
    const key = forecastKey(coord);
    const hit = forecastCache.current.get(key);
    if (hit && Date.now() - hit.at < FORECAST_CACHE_MS) return hit;

    const body = await getJson(`/api/journey/forecast?at=${encodeURIComponent(pair(coord))}`);
    setCalls((c) => ({ ...c, forecast: c.forecast + 1 }));
    if (!body.ok) return { ok: false, reason: body.detail ?? body.reason ?? "no answer" };
    const entry = { ok: true, at: Date.now(), list: body.data.list, cell: body.data.at };
    forecastCache.current.set(key, entry);
    return entry;
  }, []);

  // -------------------------------------------------------------------------
  // The tree
  // -------------------------------------------------------------------------

  const snapshot = useCallback(
    (orch, now) => {
      const field = orch.survey(dimension, now);
      const spendById = new Map(field.contenders.map((c) => [c.id, c]));
      const rows = plans
        .map((plan) => {
          const route = orch.findPath(plan.path);
          if (!route) return null;
          const contender = spendById.get(route.id);
          return {
            id: route.id,
            plan,
            time: route.cell.time,
            price: route.cell.price,
            weather: route.cell.weather,
            weatherLabel: exposureLabel(route.cell.weather, route.cell.weatherDrivers),
            spend: contender?.spend ?? { tier0: 0, tier1: 0, total: 0 },
            meteredRemaining: contender?.meteredRemaining ?? 0,
            legs: legsOf(route).map((leg, i) => ({
              label: leg.label,
              time: leg.cell.time,
              weather: leg.cell.weather,
              detail: detail.current.get(`${plan.path.join(">")}#${i}`) ?? null,
            })),
          };
        })
        .filter(Boolean);

      setView({
        at: now.tMs,
        dimension,
        beta: orch.betaFor(dimension),
        field,
        rows,
        // ⚠️ Copied, so the trace React holds is the trace as of this snapshot and not a live
        // array that grows underneath a rendered list.
        trace: orch.trace.map((t) => ({ ...t })),
        spend: orch.spend(),
        responsiveness: orch.responsiveness(),
        tree: orch.render(),
        hasMetered: orch.registry ? orch.registry.byTier(TIER.METERED).length > 0 : false,
      });
    },
    [dimension, plans]
  );

  /** Tick until the root holds still, or the caller's generation is superseded. */
  const settle = useCallback(
    async (orch, gen, dim) => {
      for (let i = 0; i < MAX_TICKS; i += 1) {
        if (gen !== generation.current) return false;
        // ⭐ The one clock read per tick. Everything below it is handed this moment.
        const entry = await orch.tick(coarseStamp(Date.now()), dim);
        if (entry.action === ACTION.NOTHING) break;
      }
      return gen === generation.current;
    },
    []
  );

  const registriesFor = useCallback(
    (orch) => {
      const noteDetail = (ctx, patch) => {
        const route = orch.findPath(ctx.route.path);
        if (!route) return;
        const i = legsOf(route).findIndex((l) => l.payload === ctx.leg);
        if (i < 0) return;
        const key = `${ctx.route.path.join(">")}#${i}`;
        detail.current.set(key, { ...(detail.current.get(key) ?? {}), ...patch });
      };

      /**
       * When a leg is reached: the composed time of every leg up to and including it.
       *
       * ⚠️ Falls back to "now" when any of those legs is still unmeasured. That is the weaker
       * reading — a forecast for the present hour, with no horizon paid for — and it is recorded
       * on the leg as `arrivalKnown: false` so the page can say the weather shown is for now and
       * not for arrival.
       */
      const arrivalFor = (ctx) => {
        const route = orch.findPath(ctx.route.path);
        if (!route) return { at: null, known: false };
        const legs = legsOf(route);
        const i = legs.findIndex((l) => l.payload === ctx.leg);
        const cells = legs.slice(0, i + 1).map((l) => l.cell.time);
        if (!cells.length || cells.some(isUnknown)) return { at: null, known: false };
        return { at: arrivalMs(ctx.now, compose(cells)), known: true };
      };

      const readingFrom = (entry, arrival, now) =>
        weatherReading({ forecastList: entry.list, arrivalMs: arrival, now, drivers: ROAD_DRIVERS });

      const time = new ProbeRegistry().register("geometry", TIER.FREE, (ctx) =>
        // ⚠️ The speed bracket is the participant's, stated on the page. `geometryProbe`
        // returns null without one, and a null is no evidence — never a default bracket.
        geometryProbe(ctx.leg.hop.from, ctx.leg.hop.to, { slowKmh, fastKmh })(ctx)
      );
      if (board?.routing_available) {
        time.register("router", TIER.METERED, async (ctx) => {
          const result = await routeProbe(() => fetchRoute(ctx.leg.hop), ctx.leg.hop.from, ctx.leg.hop.to, {
            relativeFloor,
          })(ctx);
          if (result) noteDetail(ctx, { route: result.route, widthSource: result.widthSource });
          else {
            const cached = routeCache.current.get(
              `${ctx.leg.hop.fromOrigin ? "origin" : pair(ctx.leg.hop.from)}|${pair(ctx.leg.hop.to)}|${mode}`
            );
            noteDetail(ctx, { routeRefused: cached?.value?.reason ?? "the router gave no answer" });
          }
          return result;
        });
      }

      const weather = new ProbeRegistry()
        .register("forecast-cached", TIER.FREE, (ctx) => {
          const arrival = arrivalFor(ctx);
          return cachedWeatherProbe(
            (lat, lon) => {
              const hit = forecastCache.current.get(forecastKey({ latitude: lat, longitude: lon }));
              if (!hit || Date.now() - hit.at >= FORECAST_CACHE_MS) return null;
              const reading = readingFrom(hit, arrival.at, ctx.now);
              noteDetail(ctx, { forecast: { source: reading.source, label: reading.label, arrivalKnown: arrival.known } });
              // ⚠️ Stamped when the forecast was fetched, not when it was re-read. A cached
              // answer stamped "now" would never age.
              return { ...asProbeResult(reading), stamp: stamp(hit.at, DEFAULT_CLOCK_FLOOR_MS) };
            },
            ctx.leg.hop.to,
            arrival.at
          )(ctx);
        })
        .register("forecast", TIER.METERED, (ctx) => {
          const arrival = arrivalFor(ctx);
          return weatherProbe(
            async (lat, lon) => {
              const entry = await fetchForecastList({ latitude: lat, longitude: lon });
              if (!entry.ok) {
                noteDetail(ctx, { forecastRefused: entry.reason });
                return { ok: false, reason: entry.reason };
              }
              const reading = readingFrom(entry, arrival.at, ctx.now);
              noteDetail(ctx, { forecast: { source: reading.source, label: reading.label, arrivalKnown: arrival.known } });
              return asProbeResult(reading);
            },
            ctx.leg.hop.to,
            arrival.at
          )(ctx);
        });

      // ⭐ Empty on purpose. Nothing in this system quotes a haulage price, so on the price
      // dimension there is nothing to ask and the board declines with every route unknown —
      // `cell.js`: *"an unquoted commodity is not unbuyable, it is unrankable."*
      return { time, weather, price: new ProbeRegistry() };
    },
    [board, fetchForecastList, fetchRoute, fastKmh, mode, relativeFloor, slowKmh]
  );

  /** Build the tree for the current plans and run the free probes. */
  useEffect(() => {
    if (!origin || !plans.length) {
      generation.current += 1;
      orchRef.current = null;
      registriesRef.current = null;
      setView(null);
      return undefined;
    }

    const gen = (generation.current += 1);
    const now = coarseStamp(Date.now());
    const orch = new Orchestrator("holding", target?.name ?? "the nearest places", {
      at: now,
      beta: DEFAULT_BETA,
      // ⚠️ Zero. Nothing metered is spent until the participant asks — see `spend` below.
      meteredBudget: 0,
    });
    for (const plan of plans) orch.addRoute(plan.path, plan.hops);
    const registries = registriesFor(orch);
    registriesRef.current = registries;
    orchRef.current = orch;
    // ⚠️ Recorded so the dimension effect below can tell "the dimension changed" from "the tree
    // was just built on this dimension". Both effects run on mount; without this the second
    // would settle the same tree a second time alongside the first.
    builtFor.current = dimension;
    detail.current = new Map();

    (async () => {
      setBusy(true);
      // ⭐ Time first, always, whatever dimension is selected: the free geometry prior is what
      // gives a leg an arrival time, and weather is asked *for* that time.
      orch.registry = registries.time;
      if (!(await settle(orch, gen, "time"))) return;
      if (dimension !== "time") {
        orch.registry = registries[dimension];
        if (!(await settle(orch, gen, dimension))) return;
      }
      snapshot(orch, coarseStamp(Date.now()));
      setBusy(false);
    })();

    return () => {
      generation.current += 1;
    };
    // `dimension` is deliberately absent: switching what the board ranks on must not rebuild
    // the tree and discard its evidence. The effect below handles a dimension change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [origin, plans, registriesFor, settle]);

  /** A change of dimension re-reads the same tree with the other registry. */
  useEffect(() => {
    const orch = orchRef.current;
    const registries = registriesRef.current;
    if (!orch || !registries) return;
    if (builtFor.current === dimension) return;
    builtFor.current = dimension;
    const gen = generation.current;
    (async () => {
      setBusy(true);
      orch.registry = registries[dimension];
      // Free probes of the new dimension only: the budget is whatever is left, and it is zero
      // unless the participant has granted some.
      const kept = orch.meteredBudget;
      orch.meteredBudget = 0;
      const live = await settle(orch, gen, dimension);
      orch.meteredBudget = kept;
      if (!live) return;
      snapshot(orch, coarseStamp(Date.now()));
      setBusy(false);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dimension]);

  /**
   * Grant the root up to `budget` metered calls on the current dimension and let it decide.
   *
   * ⭐ The participant sets how much may be spent; the root decides *where*. It may well spend
   * less — `NOTHING` is a decision, and a field that is already separated needs no call at all.
   * The unspent remainder is not carried: a budget is granted for one question.
   */
  const spend = useCallback(
    async (budget) => {
      const orch = orchRef.current;
      const registries = registriesRef.current;
      if (!orch || !registries || !(budget > 0)) return;
      const gen = generation.current;
      setBusy(true);
      orch.registry = registries[dimension];
      orch.meteredBudget = Math.floor(budget);
      const live = await settle(orch, gen, dimension);
      orch.meteredBudget = 0;
      if (!live) return;
      snapshot(orch, coarseStamp(Date.now()));
      setBusy(false);
    },
    [dimension, settle, snapshot]
  );

  return { view, busy, plans, stops, calls, spend };
}
