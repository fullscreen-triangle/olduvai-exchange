import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ACCEPTED,
  ENGINE_BUILD,
  analyse,
  defaultConfig,
  engineVersion,
  exportsFor,
} from "@/lib/gdc/engine";
import { bytes, duration, iso } from "@/lib/gdc/format";
import { summarise } from "@/lib/silk/track";
import { MAX_HANDED_POINTS, handTrack } from "@/lib/script/handoff";
import { useRouter } from "next/router";
import useToWitness from "@/components/witness/useToWitness";
import { handRecording } from "@/lib/machines/handoff";
import TrackSummary from "@/components/tracks/TrackSummary";
import TrackNodes from "@/components/tracks/TrackNodes";
import TrackTrajectory from "@/components/tracks/TrackTrajectory";
import TrackInternal from "@/components/tracks/TrackInternal";
import { ClockOffsets, Recordings, Systems } from "@/components/tracks/TrackDetails";

/**
 * Recordings in, a corroborated journey out — all of it inside this tab.
 *
 * # ⭐ What a participant does here
 *
 * Drop the files a journey left behind: a driver's phone export, a tracker's GPX, a watch's FIT.
 * **Two devices on one vehicle are worth far more than one**, and the page says why rather than
 * leaving it to be discovered — a value is admitted only when two solutions with *disjoint
 * sensor sets* agree, so a single recording produces a session in which nearly everything is
 * `undecided`. That is the engine being right about what one unsupported instrument proves.
 *
 * # ⚠️ What this page is not
 *
 * It is not on the observation rail and writes nothing to the position log. A haulage trace is
 * where a *vehicle* was; `fusion::Estimate` is where a *holding* is, and folding a 40 km track
 * into it as fixes would drag the estimate down the road. `notes/22` §7 is also explicit that an
 * unsigned trace the transporter supplies is *"an assertion, not a measurement"* — so nothing
 * here is offered to the exchange as evidence that a journey occurred. It is the participant's
 * own analysis of their own files, like the foreman is their own record.
 *
 * # ⚠️ The configuration is the engine's, and editing it is editing the analysis
 *
 * The collapsed panel holds the engine's parameters — window length, GNSS error model, and the
 * athlete and air-drag bands its model systems use. They are `supplied` values in the engine's
 * own vocabulary and every system declaration below shows them as such. They are exposed
 * because an authored number the reader cannot see is worse than one they can, and because the
 * defaults describe a runner: someone analysing a lorry may reasonably narrow or remove them.
 */
export default function TrackWorkbench() {
  const [engine, setEngine] = useState({ status: "loading" });
  const [files, setFiles] = useState([]);
  const [config, setConfig] = useState("");
  const [status, setStatus] = useState(null);
  const [busy, setBusy] = useState(false);
  const [analysis, setAnalysis] = useState(null);
  const [sessionId, setSessionId] = useState(null);
  const [node, setNode] = useState(0);
  const [over, setOver] = useState(false);
  const inputRef = useRef(null);

  const boot = useCallback(() => {
    setEngine({ status: "loading" });
    Promise.all([engineVersion(), defaultConfig()])
      .then(([version, defaults]) => {
        setEngine({ status: "ready", version, defaults });
        setConfig((current) => current || defaults);
      })
      .catch((err) => setEngine({ status: "failed", detail: String(err?.message ?? err) }));
  }, []);

  useEffect(() => boot(), [boot]);

  /**
   * ⚠️ Merged by name, not appended. Dropping the same export twice should not hand the engine
   * two copies of one recording — it would group them as two encodings of one recording and
   * the duplicate would look like corroboration to a reader skimming the file list.
   */
  const addFiles = (incoming) => {
    const list = [...incoming];
    const refused = list.filter((f) => !ACCEPTED.test(f.name));
    setFiles((prev) => {
      const known = new Map(prev.map((f) => [f.name, f]));
      for (const f of list) if (ACCEPTED.test(f.name)) known.set(f.name, f);
      return [...known.values()].sort((a, b) => a.name.localeCompare(b.name));
    });
    if (refused.length) {
      setStatus({
        kind: "note",
        text: `Not read: ${refused.map((f) => f.name).join(", ")}. The engine decodes FIT, GPX, TCX and KML.`,
      });
    }
  };

  const run = async () => {
    setBusy(true);
    setStatus({ kind: "note", text: `Analysing ${files.length} file${files.length === 1 ? "" : "s"}…` });
    try {
      const result = await analyse(files, config);
      const c = result.container;
      setAnalysis(result);
      setSessionId(c.sessions[0]?.id ?? null);
      setNode(0);
      setStatus({
        kind: "done",
        text: `${c.inputs.length} file${c.inputs.length === 1 ? "" : "s"} → ${c.recordings.length} recording${
          c.recordings.length === 1 ? "" : "s"
        } → ${c.sessions.length} session${c.sessions.length === 1 ? "" : "s"}, in ${result.ms.toFixed(0)} ms.`,
      });
    } catch (err) {
      // ⚠️ The engine's own message, verbatim. It names the file and the reason, and a
      // friendlier paraphrase here would be a second, vaguer account of the same failure.
      setAnalysis(null);
      setStatus({ kind: "error", text: String(err?.message ?? err) });
    } finally {
      setBusy(false);
    }
  };

  const session = useMemo(
    () => analysis?.container.sessions.find((s) => s.id === sessionId) ?? null,
    [analysis, sessionId]
  );
  const summary = useMemo(() => (session ? summarise(session) : null), [session]);

  if (engine.status === "failed") {
    return (
      <Panel label="The track engine did not load">
        <p className="text-sm leading-relaxed text-muted">
          The engine is a WebAssembly module served with this site, and the browser could not
          fetch or start it ({engine.detail}). Nothing is wrong with your files — none was read.
        </p>
        <button
          type="button"
          onClick={boot}
          className="mt-4 rounded-lg border border-border px-3 py-1.5 text-sm text-light transition-colors hover:bg-surfaceHover"
        >
          Try again
        </button>
      </Panel>
    );
  }

  return (
    <div>
      <div
        onDragEnter={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          addFiles(e.dataTransfer?.files ?? []);
        }}
        className={`rounded-xl border border-dashed p-6 text-center transition-colors ${
          over ? "border-primary bg-primary/5" : "border-border bg-surface/30"
        }`}
      >
        <p className="text-sm text-light/90">Drop recordings of one or more journeys</p>
        <p className="mx-auto mt-1 max-w-md text-[12px] leading-relaxed text-muted/70">
          FIT, GPX, TCX or KML. Two devices carried on the same journey let each one&apos;s
          readings be checked against the other&apos;s; one device alone can corroborate very
          little. Files are read in this tab and are not uploaded.
        </p>
        <input
          ref={inputRef}
          type="file"
          multiple
          accept=".fit,.gpx,.tcx,.kml"
          className="hidden"
          onChange={(e) => {
            addFiles(e.target.files ?? []);
            e.target.value = "";
          }}
        />
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          className="mt-4 rounded-lg border border-border px-3 py-1.5 text-sm text-light transition-colors hover:bg-surfaceHover"
        >
          Choose files
        </button>
      </div>

      {files.length > 0 && (
        <ul className="mt-3 divide-y divide-border/60 rounded-xl border border-border bg-surface/30 text-sm">
          {files.map((f) => (
            <li key={f.name} className="flex items-center justify-between gap-4 px-4 py-2">
              <span className="truncate text-light/90">{f.name}</span>
              <span className="flex shrink-0 items-center gap-3 text-[12px] tabular-nums text-muted/70">
                {bytes(f.size)}
                <button
                  type="button"
                  aria-label={`Remove ${f.name}`}
                  onClick={() => setFiles((prev) => prev.filter((x) => x.name !== f.name))}
                  className="rounded px-1.5 text-muted transition-colors hover:bg-surfaceHover hover:text-light"
                >
                  ×
                </button>
              </span>
            </li>
          ))}
        </ul>
      )}

      <div className="mt-4 flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={run}
          disabled={busy || files.length === 0 || engine.status !== "ready"}
          className="rounded-lg bg-primary px-4 py-2 text-sm text-dark transition-opacity disabled:cursor-not-allowed disabled:opacity-40"
        >
          {busy ? "Analysing…" : "Analyse"}
        </button>
        <p className="text-[11px] text-muted/50">
          {engine.status === "ready" ? engine.version : "Loading the track engine…"}
        </p>
      </div>

      {status && (
        <p
          aria-live="polite"
          className={`mt-3 text-[13px] leading-relaxed ${
            status.kind === "error" ? "text-[#e08a80]" : "text-muted"
          }`}
        >
          {status.text}
        </p>
      )}

      <details className="mt-4 rounded-xl border border-border bg-surface/30">
        <summary className="cursor-pointer px-4 py-2.5 text-[12px] text-muted">
          Engine configuration — supplied parameters, and editing them changes the analysis
        </summary>
        <div className="border-t border-border/60 p-4">
          <textarea
            value={config}
            onChange={(e) => setConfig(e.target.value)}
            spellCheck={false}
            rows={14}
            aria-label="Engine configuration as JSON"
            className="w-full resize-y rounded-lg border border-border bg-dark p-3 font-mono text-[12px] leading-relaxed text-muted outline-none focus:border-primary/60"
          />
          <div className="mt-2 flex items-center justify-between gap-4">
            <p className="text-[11px] leading-relaxed text-muted/50">
              The athlete, stride, spring-mass, power, air and Keller blocks describe a person on
              foot and feed the engine&apos;s model systems. The GNSS system reads the gnss and
              kinematics blocks.
            </p>
            <button
              type="button"
              onClick={() => engine.defaults && setConfig(engine.defaults)}
              className="shrink-0 rounded-lg border border-border px-3 py-1.5 text-[12px] text-light transition-colors hover:bg-surfaceHover"
            >
              Restore defaults
            </button>
          </div>
        </div>
      </details>

      {analysis && analysis.container.sessions.length === 0 && (
        <div className="mt-8">
          <Panel label="No sessions">
            <p className="text-sm leading-relaxed text-muted">
              The files were decoded, and none of them held enough to form a session — no timed
              fixes, or too few. Nothing was analysed.
            </p>
          </Panel>
        </div>
      )}

      {analysis && analysis.container.sessions.length > 0 && (
        <div className="mt-8">
          <div className="flex flex-wrap gap-2" role="tablist" aria-label="Sessions">
            {analysis.container.sessions.map((s) => {
              const solved = s.increments.filter((i) => i.status === "solved").length;
              const active = s.id === sessionId;
              return (
                <button
                  key={s.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => {
                    setSessionId(s.id);
                    setNode(0);
                  }}
                  className={`rounded-lg border px-3 py-2 text-left text-[12px] transition-colors ${
                    active
                      ? "border-primary/70 bg-primary/10 text-light"
                      : "border-border text-muted hover:bg-surfaceHover"
                  }`}
                >
                  <span className="block tabular-nums">{iso(s.start).slice(0, 16).replace("T", " ")}</span>
                  <span className="block text-muted/70">
                    {s.recordings.length} rec · {duration(s.end - s.start)} · {solved}/
                    {s.increments.length} solved
                  </span>
                </button>
              );
            })}
          </div>

          {session && summary && (
            <div className="mt-6 space-y-10">
              <Section title="What was corroborated">
                <TrackSummary summary={summary} />
              </Section>

              <Section title="The decision, window by window">
                <TrackNodes session={session} selected={node} onSelect={setNode} />
              </Section>

              <Section title="Where it went">
                <TrackTrajectory session={session} />
              </Section>

              <Fold title="Recordings, sensors and channels">
                <Recordings container={analysis.container} session={session} />
              </Fold>
              <Fold title="Clock offsets between devices">
                <ClockOffsets session={session} />
              </Fold>
              <Fold title="Systems declared, with their parameters">
                <Systems session={session} />
              </Fold>
              <Fold title="Model variables — a runner's models, shown because the engine computed them">
                <TrackInternal session={session} />
              </Fold>

              <Section title="Take it with you">
                <Exports json={analysis.json} sessionId={session.id} onError={setStatus} />
                <ToSandbox session={session} />
                <ToWitness json={analysis.json} sessionId={session.id} />
                <ToMachines json={analysis.json} sessionId={session.id} />
              </Section>
            </div>
          )}
        </div>
      )}

      <p className="mt-10 text-[11px] leading-relaxed text-muted/40">
        Engine built from {ENGINE_BUILD.repository}@{ENGINE_BUILD.commit.slice(0, 7)},{" "}
        {ENGINE_BUILD.path}.
      </p>
    </div>
  );
}

/**
 * Downloads of the container and its three serialisations.
 *
 * ⭐ The catalogue is the reason the engine carries the name it does: a **GeoDCAT-AP** record of
 * the session, so a journey's data can be described to a catalogue — where it was, when, what
 * files with what checksums, under what access rights — without handing over the data. The
 * default access right the engine writes is `NON_PUBLIC`.
 *
 * ⚠️ All four files contain the recorded coordinates. The caption says so next to the buttons,
 * because "export" reads as harmless and these are precisely the files one would not want to
 * attach to the wrong email.
 */
function Exports({ json, sessionId, onError }) {
  const download = async (key) => {
    try {
      const file = (await exportsFor(json, sessionId))[key];
      const url = URL.createObjectURL(new Blob([file.text()], { type: file.type }));
      const a = document.createElement("a");
      a.href = url;
      a.download = file.name;
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err) {
      onError({ kind: "error", text: String(err?.message ?? err) });
    }
  };

  const items = [
    ["container", "container.json", "Everything above, as the engine produced it"],
    ["catalogue", "catalogue.ttl", "GeoDCAT-AP record: extent, period, checksums, access rights"],
    ["provenance", "graph.trig", "PROV-O graph: which system produced which node from which sensor"],
    ["czml", "session.czml", "The session as a time-dynamic scene"],
  ];

  return (
    <div>
      <ul className="divide-y divide-border/60 rounded-xl border border-border bg-surface/30">
        {items.map(([key, name, what]) => (
          <li key={key} className="flex items-center justify-between gap-4 px-4 py-2.5">
            <span className="text-sm">
              <span className="text-light/90">{name}</span>
              <span className="block text-[12px] text-muted/70">{what}</span>
            </span>
            <button
              type="button"
              onClick={() => download(key)}
              className="shrink-0 rounded-lg border border-border px-3 py-1.5 text-[12px] text-light transition-colors hover:bg-surfaceHover"
            >
              Download
            </button>
          </li>
        ))}
      </ul>
      <p className="mt-2 text-[12px] leading-relaxed text-muted/60">
        Each is computed from the container in this tab. ⚠️ All four contain the recorded
        coordinates.
      </p>
    </div>
  );
}

/**
 * Hand the container to the Witness page, where a claim about a place or a time is checked
 * against it beside what other extensions wrote.
 *
 * ⭐ What is handed is `container.json` as the engine produced it, the same bytes the Download
 * button writes. The Witness page reads it with the adapter that reads a dropped container, so
 * an admitted geopoint is a place statement keyed by the sensors that corroborated it and a
 * held one is carried, exactly as if the file had been saved and dropped.
 *
 * ⚠️ It holds the recorded coordinates. It goes into this tab's `sessionStorage` and nowhere
 * else, and the Witness page has a control that forgets it.
 */
function ToWitness({ json, sessionId }) {
  const { send, note, setNote } = useToWitness("Tracks");
  const hand = async () => {
    try {
      const file = (await exportsFor(json, sessionId)).container;
      send([{ name: file.name, text: file.text() }]);
    } catch (err) {
      setNote(`Not handed to Witness: ${String(err?.message ?? err)}.`);
    }
  };
  return (
    <div className="mt-3 flex flex-wrap items-center gap-3">
      <button
        type="button"
        onClick={hand}
        className="rounded-lg border border-border px-3 py-1.5 text-[12px] text-light transition-colors hover:bg-surfaceHover"
      >
        Check a claim against this recording
      </button>
      <p className="text-[12px] leading-relaxed text-muted/60">
        {note ?? "Hands container.json to the Witness page, inside this tab."}
      </p>
    </div>
  );
}

/**
 * Hand the container to the Machines page, where the journey is counted as the work of the
 * machine that made it.
 *
 * ⭐ `notes/53` §3: a recorded haul is observed wear. What is handed is `container.json` as the
 * engine produced it, as to Witness, and the Machines page reads the distance and the hours from
 * it with `lib/machines/work.js`. It keeps those two bands and the sensors' names, and not the
 * coordinates.
 *
 * ⚠️ A container too large for the hand-off is refused whole, with the way round it: save the
 * file here and open it there.
 */
function ToMachines({ json, sessionId }) {
  const router = useRouter();
  const [note, setNote] = useState(null);
  const hand = async () => {
    try {
      const file = (await exportsFor(json, sessionId)).container;
      const handed = handRecording(window.sessionStorage, { name: file.name, text: file.text() });
      if (!handed.ok) return setNote(`Not handed to Machines: ${handed.reason}.`);
      router.push("/dashboard/machines");
    } catch (err) {
      setNote(`Not handed to Machines: ${String(err?.message ?? err)}.`);
    }
  };
  return (
    <div className="mt-3 flex flex-wrap items-center gap-3">
      <button
        type="button"
        onClick={hand}
        className="rounded-lg border border-border px-3 py-1.5 text-[12px] text-light transition-colors hover:bg-surfaceHover"
      >
        Count this journey as a machine&apos;s work
      </button>
      <p className="text-[12px] leading-relaxed text-muted/60">
        {note ?? "Hands container.json to the Machines page, inside this tab. Service is then counted from what the machine did."}
      </p>
    </div>
  );
}

/**
 * Hand this session's reference track to the sandbox.
 *
 * ⭐ `lib/script/handoff.js` explains the mechanism — `sessionStorage`, so the points cross a
 * navigation without entering a URL, a request, or anything that outlives the tab. This is the
 * page that owns the track, so this is where it is handed over from.
 *
 * ⚠️ What is handed is the **reference recording's own fixes**, in the engine's east-north
 * metres: the solid line on the canvas above, not the admitted geopoints and not a system's
 * laid-out increments. A script that measures speed or turning wants what the receiver saw.
 *
 * ⚠️ A track past the hand-off's limit is refused, not thinned. `geodesy.js:simplify` is a
 * drawing aid that understates path length by construction, and the sandbox *measures* — so a
 * thinned track would be reported there as a shorter, straighter journey than was recorded.
 */
function ToSandbox({ session }) {
  const router = useRouter();
  const [note, setNote] = useState(null);

  const track =
    (session.tracks ?? []).find((t) => t.system === `gnss/${session.reference}`) ??
    (session.tracks ?? []).find((t) => t.system.startsWith("gnss/")) ??
    null;
  if (!track || track.points.length < 2) return null;

  const send = () => {
    if (track.points.length > MAX_HANDED_POINTS) {
      setNote(
        `This recording has ${track.points.length} fixes and the sandbox takes at most ${MAX_HANDED_POINTS}. It is not thinned to fit, because the sandbox measures the track and a thinned one would measure shorter.`
      );
      return;
    }
    const handed = handTrack(window.sessionStorage, {
      label: `${session.reference}, ${iso(session.start)}`,
      points: track.points.map((p) => ({ t: p.t, e: p.e, n: p.n })),
    });
    if (!handed.ok) {
      setNote(`The track could not be handed over: ${handed.reason}.`);
      return;
    }
    router.push("/dashboard/sandbox");
  };

  return (
    <div className="mt-4 flex flex-wrap items-center gap-3">
      <button
        type="button"
        onClick={send}
        className="rounded-lg border border-border px-3 py-1.5 text-[12px] text-light transition-colors hover:bg-surfaceHover"
      >
        Open this track in the sandbox
      </button>
      <p className="text-[12px] leading-relaxed text-muted/60">
        {note ??
          `Hands the reference recording's ${track.points.length} fixes to the sandbox's \`load track\`, inside this tab.`}
      </p>
    </div>
  );
}

function Section({ title, children }) {
  return (
    <section>
      <h2 className="mb-3 text-[11px] uppercase tracking-widest text-muted/70">{title}</h2>
      {children}
    </section>
  );
}

function Fold({ title, children }) {
  return (
    <details className="group rounded-xl border border-border/70">
      <summary className="cursor-pointer px-4 py-3 text-[11px] uppercase tracking-widest text-muted/70">
        {title}
      </summary>
      <div className="border-t border-border/60 p-4">{children}</div>
    </details>
  );
}

function Panel({ label, children }) {
  return (
    <div className="rounded-xl border border-border bg-surface/60 p-5" aria-live="polite">
      <p className="mb-2 text-[11px] uppercase tracking-widest text-muted/70">{label}</p>
      {children}
    </div>
  );
}
