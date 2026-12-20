import Link from "next/link";
import { useRouter } from "next/router";
import { useEffect, useRef, useState } from "react";

import useAccount from "@/lib/useAccount";

/**
 * Who is signed in, in the corner of every dashboard page, with the three things an account
 * can do from anywhere: open its own page, open People (an operator), and sign out.
 *
 * ⚠️ The People link is *shown* to an operator. It is the server that refuses anyone else:
 * a participant who types the address gets the page with the server's refusal on it.
 */
export default function AccountMenu() {
  const { loading, account, signOut } = useAccount();
  const [open, setOpen] = useState(false);
  const box = useRef(null);
  const router = useRouter();

  useEffect(() => {
    if (!open) return undefined;
    const close = (e) => {
      if (e.type === "keydown" ? e.key === "Escape" : !box.current?.contains(e.target)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", close);
    };
  }, [open]);

  if (loading || !account) return null;

  const initials = account.name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0].toUpperCase())
    .join("");
  const item = "block w-full rounded-lg px-3 py-2.5 text-left text-[13px] text-light/90 transition-colors hover:bg-surfaceHover";

  return (
    <div ref={box} className="fixed right-3 top-[7px] z-40 sm:right-5">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`Account: ${account.name}`}
        className="flex h-9 w-9 items-center justify-center rounded-full border border-border bg-surface text-[12px] font-medium text-light transition-colors hover:bg-surfaceHover"
      >
        {initials || "·"}
      </button>
      {open && (
        <div role="menu" className="absolute right-0 mt-2 w-60 max-w-[calc(100vw-1.5rem)] rounded-xl border border-border bg-surface p-1.5 shadow-2xl shadow-black/60">
          <div className="border-b border-border/70 px-3 pb-2.5 pt-2">
            <p className="truncate text-[13px] text-light">{account.name}</p>
            <p className="truncate text-[12px] text-muted">{account.email}</p>
            {account.role === "operator" && (
              <p className="mt-1.5 inline-block rounded-full border border-primary/40 px-2 py-0.5 text-[10px] uppercase tracking-widest text-primary">Operator</p>
            )}
          </div>
          <div className="pt-1.5">
            <Link href="/dashboard/account" role="menuitem" className={item} onClick={() => setOpen(false)}>
              Account
            </Link>
            {account.role === "operator" && (
              <Link href="/dashboard/people" role="menuitem" className={item} onClick={() => setOpen(false)}>
                People and invitations
              </Link>
            )}
            <button
              type="button"
              role="menuitem"
              className={item}
              onClick={async () => {
                setOpen(false);
                await signOut();
                router.replace("/signin");
              }}
            >
              Sign out
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
