import { useState } from "react";
import { useRouter } from "next/router";

import PageFrame, { Card, button, input, primaryButton, when } from "@/components/account/PageFrame";
import useAccount, { refreshAccount } from "@/lib/useAccount";

/**
 * Your account: who the exchange takes you to be, your password, and signing out.
 *
 * ⚠️ This is the account, not the Profile rail. An account says who is asking and follows a
 * person from one session to the next. A participant's *entry* — an address in the trie with
 * per-field provenance — is what the Profile page waits on, and it waits on the cohesion test.
 */
const PASSWORD_MIN = 10;

export default function Page() {
  const { loading, account, signOut } = useAccount();
  const router = useRouter();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [again, setAgain] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState(null);

  const mismatch = again.length > 0 && again !== next;

  const change = async (e) => {
    e.preventDefault();
    setBusy(true);
    setNote(null);
    try {
      const r = await fetch("/api/auth/password", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ current, new: next }),
      });
      const body = await r.json().catch(() => null);
      if (!r.ok) {
        setNote({ bad: true, text: body?.detail ?? "The exchange did not answer. The password was not changed." });
        return;
      }
      setCurrent("");
      setNext("");
      setAgain("");
      await refreshAccount();
      setNote({ bad: false, text: "Password changed. Every other browser that was signed in to this account has been signed out." });
    } catch {
      setNote({ bad: true, text: "The request did not reach the exchange. The password was not changed." });
    } finally {
      setBusy(false);
    }
  };

  return (
    <PageFrame title="Account" blurb="Who the exchange takes you to be, and how you sign in">
      {loading && <p className="text-sm text-muted">Loading…</p>}
      {!loading && account && (
        <>
          <Card title="You">
            <dl className="grid grid-cols-1 gap-x-8 gap-y-4 text-sm sm:grid-cols-2">
              <div>
                <dt className="text-[12px] text-muted">Name</dt>
                <dd className="mt-0.5 text-light">{account.name}</dd>
              </div>
              <div>
                <dt className="text-[12px] text-muted">Email, your sign-in name</dt>
                <dd className="mt-0.5 text-light">{account.email}</dd>
              </div>
              <div>
                <dt className="text-[12px] text-muted">Role</dt>
                <dd className="mt-0.5 text-light">{account.role === "operator" ? "Operator: invites people and manages accounts" : "Participant"}</dd>
              </div>
              <div>
                <dt className="text-[12px] text-muted">Account made</dt>
                <dd className="mt-0.5 text-light">{when(account.created_at)}</dd>
              </div>
            </dl>
            <p className="mt-5 border-t border-border/60 pt-4 text-[12px] leading-relaxed text-muted/80">
              What you record on the exchange is kept under this account and is there when you sign in again. It is
              still your own assertion: an account says who entered something, not that it is so.
            </p>
          </Card>

          <Card title="Password">
            <form onSubmit={change} className="grid max-w-md gap-3">
              <label className="text-[12px] text-muted">
                Current password
                <input className={`${input} mt-1`} type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} required />
              </label>
              <label className="text-[12px] text-muted">
                New password
                <input className={`${input} mt-1`} type="password" autoComplete="new-password" minLength={PASSWORD_MIN} value={next} onChange={(e) => setNext(e.target.value)} required />
              </label>
              <label className="text-[12px] text-muted">
                The new password again
                <input className={`${input} mt-1`} type="password" autoComplete="new-password" value={again} onChange={(e) => setAgain(e.target.value)} required />
              </label>
              <p className="text-[12px] text-muted/80">{mismatch ? "The two do not match yet." : `At least ${PASSWORD_MIN} characters.`}</p>
              {note && (
                <p role={note.bad ? "alert" : "status"} className={`text-[13px] ${note.bad ? "text-[#e58a82]" : "text-[#6cc497]"}`}>
                  {note.text}
                </p>
              )}
              <div>
                <button type="submit" className={primaryButton} disabled={busy || mismatch || next.length < PASSWORD_MIN || !current}>
                  {busy ? "Changing…" : "Change password"}
                </button>
              </div>
            </form>
          </Card>

          <Card title="This browser">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <p className="text-sm text-muted">A session lasts two weeks unless you sign out.</p>
              <button
                type="button"
                className={button}
                onClick={async () => {
                  await signOut();
                  router.replace("/signin");
                }}
              >
                Sign out
              </button>
            </div>
          </Card>
        </>
      )}
    </PageFrame>
  );
}
