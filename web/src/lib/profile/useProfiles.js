import { useCallback, useEffect, useState } from "react";

import { STORAGE_KEY, added, emptyBook, parseBook, removed, replaced, selectedOf, selecting, serialise } from "./store";

const CHANGED = "olduvai:profiles";

function read() {
  try {
    return parseBook(window.localStorage.getItem(STORAGE_KEY));
  } catch {
    // Storage switched off: the book lasts as long as the page.
    return { ...emptyBook(), dropped: 0 };
  }
}

/**
 * The book of profiles, shared by every component on the page.
 *
 * ⚠️ `ready` is false on the server and for the first paint in the browser: `localStorage`
 * cannot be read before hydration, and a page that drew "no profile yet" for that instant
 * would flash the wrong thing at someone who has five.
 */
export default function useProfiles() {
  const [book, setBook] = useState(() => ({ ...emptyBook(), dropped: 0 }));
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const sync = () => setBook(read());
    sync();
    setReady(true);
    window.addEventListener(CHANGED, sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener(CHANGED, sync);
      window.removeEventListener("storage", sync);
    };
  }, []);

  const write = useCallback((change) => {
    const next = change(read());
    try {
      window.localStorage.setItem(STORAGE_KEY, serialise(next));
    } catch {
      setBook({ ...next, dropped: 0 });
      return next;
    }
    window.dispatchEvent(new Event(CHANGED));
    return next;
  }, []);

  return {
    ready,
    profiles: book.profiles,
    dropped: book.dropped ?? 0,
    selected: selectedOf(book),
    select: useCallback((id) => write((b) => selecting(b, id)), [write]),
    add: useCallback((profile) => write((b) => added(b, profile)), [write]),
    replace: useCallback((id, profile) => write((b) => replaced(b, id, profile)), [write]),
    remove: useCallback((id) => write((b) => removed(b, id)), [write]),
  };
}
