import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/router";
import { GATES, LEFT_RAIL, RIGHT_RAIL } from "@/lib/navigation";
import { searchPages } from "@/lib/search/pages";

/**
 * The search box every dashboard page has: Ctrl+K (⌘K), or `/` when not typing.
 *
 * It finds a page at once, as you type, from the same manifest the sidebars render. Below the
 * pages it offers the two searches that take longer, the exchange's notes and the literature,
 * which open the search page with the words already in place.
 */

/** Pages that are not on a rail but are worth finding. */
const EXTRA = [
  { href: "/dashboard", label: "Composer", blurb: "Say what you are bringing to market, and ask the assistant.", rail: "Home" },
  {
    href: "/dashboard/search",
    label: "Search",
    blurb: "The exchange's notes, the published literature, and the dashboard's pages.",
    rail: "Home",
  },
];

export const ENTRIES = [
  ...EXTRA,
  ...LEFT_RAIL.map((e) => ({ ...e, rail: "Context" })),
  ...RIGHT_RAIL.map((e) => ({ ...e, rail: "Process" })),
];

const PAGES_SHOWN = 6;

function isTyping() {
  const el = document.activeElement;
  return el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable);
}

export default function SearchPalette() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [index, setIndex] = useState(0);
  const input = useRef(null);

  useEffect(() => {
    const onKey = (e) => {
      if ((e.key === "k" || e.key === "K") && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        setOpen((o) => !o);
      } else if (e.key === "/" && !isTyping() && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        setOpen(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    if (open) {
      setIndex(0);
      setTimeout(() => input.current?.focus(), 0);
    }
  }, [open]);

  const q = text.trim();
  const items = useMemo(() => {
    const pages = searchPages(q, ENTRIES)
      .slice(0, PAGES_SHOWN)
      .map((e) => ({ kind: "page", key: e.href, href: e.href, entry: e }));
    if (!q) return pages;
    const encoded = encodeURIComponent(q);
    return [
      ...pages,
      {
        kind: "search",
        key: "exchange",
        href: `/dashboard/search?in=exchange&q=${encoded}`,
        title: "Search the exchange's notes",
        hint: "How the exchange works, in its own words",
      },
      {
        kind: "search",
        key: "literature",
        href: `/dashboard/search?in=literature&q=${encoded}&go=1`,
        title: "Search the research literature",
        hint: "Papers from public indexes; first results in seconds",
      },
    ];
  }, [q]);

  const go = (item) => {
    if (!item) return;
    setOpen(false);
    setText("");
    router.push(item.href);
  };

  const onKeyDown = (e) => {
    if (e.key === "Escape") setOpen(false);
    else if (e.key === "ArrowDown") {
      e.preventDefault();
      setIndex((i) => Math.min(i + 1, items.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setIndex((i) => Math.max(i - 1, 0));
    } else if (e.key === "Enter") {
      e.preventDefault();
      go(items[index]);
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        // On a phone it is a round button beside the account. From `sm` it is the pill, still
        // beside the account, and only from `lg` is it in the middle of the bar: in the middle
        // of a narrower bar it sat on the rail buttons (seen at 390 px and again at 768 px).
        className="fixed right-14 top-2.5 z-30 flex h-9 w-9 items-center justify-center gap-3 rounded-full border border-border bg-surface/80 text-[12px] text-muted backdrop-blur transition-colors hover:border-muted/60 hover:text-light sm:right-[4.5rem] sm:top-3 sm:h-auto sm:w-auto sm:px-4 sm:py-1.5 lg:left-1/2 lg:right-auto lg:-translate-x-1/2"
        aria-label="Search"
      >
        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true" className="sm:hidden">
          <path d="M11 18a7 7 0 1 1 0-14 7 7 0 0 1 0 14zm9 3-4.3-4.3" />
        </svg>
        <span className="hidden sm:inline">Search</span>
        <kbd className="hidden rounded border border-border px-1.5 font-mono text-[10px] text-muted/70 sm:inline">Ctrl K</kbd>
      </button>

      {open && (
        <div
          className="fixed inset-0 z-50 flex items-start justify-center bg-dark/70 px-3 pt-16 backdrop-blur-sm sm:px-4 sm:pt-[12vh]"
          onMouseDown={(e) => e.target === e.currentTarget && setOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-label="Search"
        >
          <div className="w-full max-w-xl overflow-hidden rounded-xl border border-border bg-surface shadow-2xl">
            <input
              ref={input}
              value={text}
              onChange={(e) => {
                setText(e.target.value);
                setIndex(0);
              }}
              onKeyDown={onKeyDown}
              placeholder="Find a page, or search the notes and the literature…"
              aria-label="Search"
              className="w-full border-b border-border bg-transparent px-5 py-4 text-[15px] text-light placeholder:text-muted/50 focus:outline-none"
            />
            <ul className="max-h-[60vh] overflow-y-auto py-2">
              {items.length === 0 && (
                <li className="px-5 py-3 text-[13px] text-muted">
                  {q ? "No page uses these words." : "Type to find a page. Enter opens it; Esc closes."}
                </li>
              )}
              {items.map((item, i) => (
                <li key={item.key}>
                  <button
                    type="button"
                    onMouseEnter={() => setIndex(i)}
                    onClick={() => go(item)}
                    className={`flex w-full items-baseline gap-3 px-5 py-2.5 text-left ${
                      i === index ? "bg-surfaceHover" : ""
                    } ${item.kind === "search" && (i === 0 || items[i - 1].kind !== "search") ? "mt-1 border-t border-border pt-3" : ""}`}
                  >
                    {item.kind === "page" ? <PageItem entry={item.entry} /> : <SearchItem item={item} query={q} />}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </>
  );
}

function PageItem({ entry }) {
  const gate = entry.blockedBy ? GATES[entry.blockedBy] : null;
  return (
    <>
      <span className="w-16 shrink-0 text-[10px] uppercase tracking-widest text-muted/50">{entry.rail}</span>
      <span className="min-w-0 flex-1">
        <span className="block text-[14px] text-light">{entry.label}</span>
        {entry.blurb && <span className="block truncate text-[12px] text-muted">{entry.blurb}</span>}
      </span>
      {gate && <span className="shrink-0 text-[10px] text-muted/60">{gate.title}</span>}
    </>
  );
}

function SearchItem({ item, query }) {
  return (
    <>
      <span className="w-16 shrink-0 text-[10px] uppercase tracking-widest text-primary/70">Search</span>
      <span className="min-w-0 flex-1">
        <span className="block text-[14px] text-light">
          {item.title} for <span className="text-primary">“{query}”</span>
        </span>
        <span className="block text-[12px] text-muted">{item.hint}</span>
      </span>
    </>
  );
}
