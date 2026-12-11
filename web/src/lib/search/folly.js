/**
 * A folly session, shaped for the literature page.
 *
 * folly writes its whole session on every stage: every probe with every hit, every document
 * with every passage. A two-stage run is about 400 KB, and the page polls it. This keeps what
 * a reader acts on — each stage's coverage verdict, the passages it ranked, the phrases it
 * learned, the probes it would run next — and the documents those passages came from.
 *
 * ⚠️ Shaping only. Nothing here ranks, filters by relevance or rewrites a verdict: the order
 * of results is folly's, the verdict is folly's, and a stage with no results stays empty.
 * Pure, so it is tested with `node --test` and reused by the API route and the page alike.
 */

/** Phrases shown per stage; folly learns up to twenty. */
export const PHRASES_SHOWN = 12;
/** Characters of an abstract kept per document. The full text is one click away at its DOI. */
export const ABSTRACT_CHARS = 700;
/** Characters of a ranked passage kept. folly passages are a paragraph or an abstract. */
export const PASSAGE_CHARS = 900;

const clip = (text, n) => {
  if (typeof text !== "string") return null;
  const t = text.trim();
  return t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t;
};

function stageOf(stage, documents, used) {
  const results = (stage.results ?? []).map((r) => {
    const doc = documents.get(r.document);
    const passage = doc?.passages?.[r.passage];
    if (doc) used.add(r.document);
    return {
      document: r.document,
      score: r.score,
      scene: r.scene,
      matched: r.matched ?? [],
      label: passage?.label ?? null,
      page: passage?.page ?? null,
      text: clip(passage?.text, PASSAGE_CHARS),
    };
  });
  const hits = (stage.probes ?? []).reduce((n, p) => n + (p.hits?.length ?? 0), 0);
  return {
    id: stage.id,
    parent: stage.parent ?? null,
    query: stage.query,
    intent: stage.intent?.kind ?? null,
    note: stage.intent?.note ?? null,
    finished: Boolean(stage.finished_ms),
    ms: stage.finished_ms && stage.started_ms ? stage.finished_ms - stage.started_ms : null,
    probes: (stage.probes ?? []).map((p) => ({
      text: p.text,
      channel: p.channel,
      hits: p.hits?.length ?? 0,
      reason: p.origin?.kind ?? null,
    })),
    hits,
    fetched: (stage.fetched ?? []).length,
    coverage: stage.coverage
      ? {
          verdict: stage.coverage.verdict,
          reason: stage.coverage.reason,
          share: stage.coverage.share,
          terms: (stage.coverage.terms ?? []).map((t) => ({
            term: t.term,
            inResults: Boolean(t.in_results),
            df: t.df,
          })),
        }
      : null,
    results,
    phrases: (stage.vocabulary ?? []).slice(0, PHRASES_SHOWN).map((v) => ({
      text: v.text,
      kind: v.kind,
      documents: v.documents?.length ?? 0,
      new: Boolean(v.new),
    })),
    frontier: (stage.frontier ?? []).map((f) => ({ text: f.text, reason: f.reason })),
    corpus: stage.corpus ?? null,
  };
}

function documentOf(doc) {
  const r = doc.record ?? {};
  return {
    id: doc.id,
    title: doc.title ?? null,
    url: doc.url ?? null,
    kind: r.kind ?? doc.kind ?? null,
    authors: (r.authors ?? []).slice(0, 4),
    moreAuthors: Math.max(0, (r.authors ?? []).length - 4),
    year: r.year ?? null,
    venue: r.venue ?? null,
    doi: r.ids?.doi ?? null,
    openAccess: r.open_access ?? null,
    citedBy: r.cited_by ?? null,
    indexes: r.sources ?? [],
    abstract: clip(r.abstract, ABSTRACT_CHARS),
  };
}

/** Shape one session. `null` in, `null` out: the first stage has not been written yet. */
export function shapeSession(session) {
  if (!session || typeof session !== "object") return null;
  const documents = new Map((session.documents ?? []).map((d) => [d.id, d]));
  const used = new Set();
  const stages = (session.stages ?? []).map((s) => stageOf(s, documents, used));
  const events = (session.stages ?? []).flatMap((s) => s.events ?? []);
  return {
    id: session.id,
    query: session.query,
    status: session.status ?? null,
    stages,
    documents: Object.fromEntries(
      [...used].map((id) => [id, documentOf(documents.get(id))])
    ),
    read: (session.documents ?? []).length,
    // The newest few lines of what folly did, for a run that is still going.
    events: events.slice(-6).map((e) => ({ kind: e.kind, message: e.message })),
  };
}

/**
 * How long to wait before reading a running run again, given how long this page has been
 * reading it, in milliseconds.
 *
 * ⚠️ Authored. The first stage of an abstracts run lands within a second or two (measured:
 * 1.2 s), so the first reads are 600 ms apart. A run still going after six seconds is read
 * every 1.5 s, and one still going after thirty is a full-text run and is read every 3 s.
 * Each read is one small request to this application's own server, never to an index.
 */
export function pollDelay(elapsedMs) {
  if (elapsedMs < 6000) return 600;
  if (elapsedMs < 30000) return 1500;
  return 3000;
}

/** The stage a reader should see first: the newest one that finished, or the newest. */
export function latestStage(shaped) {
  const stages = shaped?.stages ?? [];
  return [...stages].reverse().find((s) => s.finished) ?? stages[stages.length - 1] ?? null;
}

/**
 * A stage's results grouped by paper, each paper where its best passage stood. folly ranks
 * passages, and a paper whose abstract and record both match appears twice in a row; grouping
 * changes what is drawn together, never which paper comes first.
 */
export function byDocument(results) {
  const groups = new Map();
  for (const r of results ?? []) {
    if (!groups.has(r.document)) groups.set(r.document, { document: r.document, passages: [] });
    groups.get(r.document).passages.push(r);
  }
  return [...groups.values()];
}
