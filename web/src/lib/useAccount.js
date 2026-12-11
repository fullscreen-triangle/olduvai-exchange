import { useEffect, useState } from "react";

/**
 * Who is signed in, for a page.
 *
 * `{ loading, account, refresh, signOut }`. `account` is the server's answer through
 * `/api/session` (`{ id, email, name, role }`) or `null`. ⭐ One request serves every component
 * on a page: the answer is shared, and a sign-in, a sign-out or an accepted invitation calls
 * `refresh` so nothing on the page keeps an old one.
 *
 * ⚠️ This decides what a page *shows*. It protects nothing: every request the page then makes
 * is checked again by `olduvai-server`, which is the only place the answer is binding.
 */

let shared = null;
const listeners = new Set();

async function load() {
  try {
    const r = await fetch("/api/session", { headers: { accept: "application/json" } });
    const body = await r.json();
    return body?.data?.account ?? null;
  } catch {
    return null;
  }
}

function publish(account) {
  shared = Promise.resolve(account);
  for (const l of listeners) l(account);
}

/** Ask again, and tell every component that is listening. */
export async function refreshAccount() {
  const account = await load();
  publish(account);
  return account;
}

/** End the session, here and on the server. */
export async function signOut() {
  try {
    await fetch("/api/session", { method: "DELETE" });
  } finally {
    publish(null);
  }
}

export default function useAccount() {
  const [state, setState] = useState({ loading: true, account: null });

  useEffect(() => {
    let live = true;
    const listen = (account) => live && setState({ loading: false, account });
    listeners.add(listen);
    if (!shared) shared = load();
    shared.then(listen);
    return () => {
      live = false;
      listeners.delete(listen);
    };
  }, []);

  return { ...state, refresh: refreshAccount, signOut };
}
