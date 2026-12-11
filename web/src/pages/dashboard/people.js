import { useCallback, useEffect, useState } from "react";

import PageFrame, { Card, button, input, primaryButton, when } from "@/components/account/PageFrame";
import useAccount from "@/lib/useAccount";

/**
 * People: the operator's page. Make an invitation, see which stand, withdraw one, and see who
 * has an account.
 *
 * # ⭐ An invitation's link is shown once
 *
 * The server keeps only a digest of an invitation's token, so the link exists in exactly one
 * place: the answer to the request that made it. This page shows it then, with a button that
 * copies it, and cannot show it again. An operator who loses it withdraws the invitation and
 * makes another.
 *
 * ⚠️ **The link is the invitation.** Whoever opens it first becomes the account. Nothing sends
 * mail, so the operator hands it over, and should do that over a channel that says who is on
 * the other end. Naming an email on the invitation narrows it: the server then refuses any
 * other address.
 *
 * # A forgotten password
 *
 * Nothing sends mail, so there is no "email me a link". An operator makes a link for the
 * account ("New password link") and hands it over, as with an invitation; the person opens it
 * and chooses a new password. ⚠️ The operator never sees or sets a password. The link is shown
 * once, works once, stands for a day, and a second one for the same account replaces the first.
 *
 * ⚠️ An operator sees accounts, not records. Nothing here reads what a participant entered.
 */

const STATUS = {
  pending: "text-[#c9952a] border-[#c9952a]/40",
  used: "text-[#6cc497] border-[#2fa866]/40",
  expired: "text-muted border-border",
  revoked: "text-muted border-border",
};

async function api(path, body) {
  try {
    const r = await fetch(`/api/auth/${path}`, {
      method: body === undefined ? "GET" : "POST",
      headers: body === undefined ? {} : { "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const json = await r.json().catch(() => null);
    return r.ok ? { ok: true, data: json.data } : { ok: false, detail: json?.detail ?? "The exchange did not answer." };
  } catch {
    return { ok: false, detail: "The request did not reach the exchange." };
  }
}

export default function Page() {
  const { loading, account } = useAccount();
  const [invites, setInvites] = useState(null);
  const [accounts, setAccounts] = useState(null);
  const [refused, setRefused] = useState(null);
  const [form, setForm] = useState({ email: "", note: "", role: "participant", days: "7" });
  const [made, setMade] = useState(null);
  const [resetFor, setResetFor] = useState(null);
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  const reload = useCallback(async () => {
    const [i, a] = await Promise.all([api("invites"), api("accounts")]);
    if (!i.ok) return setRefused(i.detail);
    setRefused(null);
    setInvites(i.data.invites);
    if (a.ok) setAccounts(a.data.accounts);
  }, []);

  useEffect(() => {
    if (!loading && account) reload();
  }, [loading, account, reload]);

  const invite = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setMade(null);
    setCopied(false);
    const r = await api("invites", {
      role: form.role,
      email: form.email.trim() || undefined,
      note: form.note,
      ttl_hours: Number(form.days) * 24,
    });
    setBusy(false);
    if (!r.ok) return setError(r.detail);
    setMade({ ...r.data.invite, link: `${window.location.origin}/join#${r.data.token}` });
    setForm((f) => ({ ...f, email: "", note: "" }));
    reload();
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(made.link);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  return (
    <PageFrame title="People" blurb="Invite someone with a link, and see who has an account">
      {refused && (
        <Card>
          <p className="text-sm text-muted">{refused}</p>
        </Card>
      )}

      {!refused && invites && (
        <>
          <Card title="Invite someone">
            <form onSubmit={invite} className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <label className="text-[12px] text-muted">
                Who it is for
                <input className={`${input} mt-1`} value={form.note} onChange={set("note")} maxLength={200} placeholder="The miller in Gweru" />
                <span className="mt-1 block text-[11px] text-muted/70">A note for you. The invited person does not see it.</span>
              </label>
              <label className="text-[12px] text-muted">
                Their email, if the invitation is for that address only
                <input className={`${input} mt-1`} type="email" value={form.email} onChange={set("email")} placeholder="Leave empty to let them choose" />
                <span className="mt-1 block text-[11px] text-muted/70">Nothing is sent to it. It becomes their sign-in name.</span>
              </label>
              <label className="text-[12px] text-muted">
                They will be
                <select className={`${input} mt-1`} value={form.role} onChange={set("role")}>
                  <option value="participant">a participant</option>
                  <option value="operator">an operator, who can invite and disable accounts</option>
                </select>
              </label>
              <label className="text-[12px] text-muted">
                The link stands for
                <select className={`${input} mt-1`} value={form.days} onChange={set("days")}>
                  <option value="1">one day</option>
                  <option value="7">seven days</option>
                  <option value="30">thirty days</option>
                </select>
              </label>
              <div className="md:col-span-2">
                {error && (
                  <p role="alert" className="mb-3 text-[13px] text-[#e58a82]">
                    {error}
                  </p>
                )}
                <button type="submit" className={primaryButton} disabled={busy}>
                  {busy ? "Making the link…" : "Make an invitation link"}
                </button>
              </div>
            </form>

            {made && (
              <div className="mt-5 rounded-lg border border-primary/40 bg-dark p-4" aria-live="polite">
                <p className="text-[13px] text-light">
                  Invitation made{made.note ? ` for ${made.note}` : ""}. Send them this link yourself.
                </p>
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <input readOnly value={made.link} onFocus={(e) => e.target.select()} aria-label="Invitation link" className={`${input} flex-1 font-mono text-[12px]`} />
                  <button type="button" className={button} onClick={copy}>
                    {copied ? "Copied" : "Copy link"}
                  </button>
                </div>
                <p className="mt-3 text-[12px] leading-relaxed text-muted">
                  It works once and expires {when(made.expires_at)}. ⚠️ This is the only time the link is shown: the
                  exchange keeps no copy it could show again. Whoever opens it first becomes the account.
                </p>
              </div>
            )}
          </Card>

          <section>
            <h2 className="mb-3 text-[11px] uppercase tracking-widest text-muted/70">Invitations</h2>
            {invites.length === 0 ? (
              <p className="rounded-xl border border-border bg-surface/40 px-5 py-4 text-sm text-muted">None yet.</p>
            ) : (
              <ul className="divide-y divide-border/60 rounded-xl border border-border bg-surface/40">
                {invites.map((i) => (
                  <li key={i.id} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 px-5 py-3 text-sm">
                    <div className="min-w-0">
                      <p className="truncate text-light/90">
                        {i.note || i.email || "An invitation"}
                        {i.role === "operator" && <span className="ml-2 text-[11px] text-primary">operator</span>}
                      </p>
                      <p className="mt-0.5 text-[12px] text-muted">
                        {i.status === "used" ? `Accepted by ${i.used_by}` : i.email ? `For ${i.email}` : "For whoever opens the link"} · made {when(i.created_at)}
                        {i.status === "pending" && ` · expires ${when(i.expires_at)}`}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-3">
                      <span className={`rounded-full border px-2.5 py-0.5 text-[11px] ${STATUS[i.status] ?? STATUS.expired}`}>{i.status}</span>
                      {i.status === "pending" && (
                        <button
                          type="button"
                          className={button}
                          onClick={async () => {
                            await api(`invites/${i.id}/revoke`, {});
                            if (made?.id === i.id) setMade(null);
                            reload();
                          }}
                        >
                          Withdraw
                        </button>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section>
            <h2 className="mb-3 text-[11px] uppercase tracking-widest text-muted/70">Accounts</h2>
            <ul className="divide-y divide-border/60 rounded-xl border border-border bg-surface/40">
              {(accounts ?? []).map((a) => (
                <li key={a.id} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 px-5 py-3 text-sm">
                  <div className="min-w-0">
                    <p className={`truncate ${a.disabled ? "text-muted line-through" : "text-light/90"}`}>
                      {a.name}
                      {a.role === "operator" && <span className="ml-2 text-[11px] text-primary no-underline">operator</span>}
                      {a.id === account.id && <span className="ml-2 text-[11px] text-muted">you</span>}
                    </p>
                    <p className="mt-0.5 text-[12px] text-muted">
                      {a.email} · since {when(a.created_at)}
                      {a.disabled && " · disabled: cannot sign in"}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    {!a.disabled && (
                      <button
                        type="button"
                        className={button}
                        onClick={async () => {
                          setCopied(false);
                          const r = await api(`accounts/${a.id}/reset`, {});
                          setResetFor(
                            r.ok
                              ? { id: a.id, name: a.name, link: `${window.location.origin}/join#${r.data.token}`, expires_at: r.data.expires_at }
                              : { id: a.id, name: a.name, error: r.detail }
                          );
                        }}
                      >
                        New password link
                      </button>
                    )}
                    {a.id !== account.id && (
                      <button
                        type="button"
                        className={button}
                        onClick={async () => {
                          await api(`accounts/${a.id}/disabled`, { disabled: !a.disabled });
                          if (resetFor?.id === a.id) setResetFor(null);
                          reload();
                        }}
                      >
                        {a.disabled ? "Restore" : "Disable"}
                      </button>
                    )}
                  </div>
                  {resetFor?.id === a.id && (
                    <div className="w-full rounded-lg border border-primary/40 bg-dark p-4" aria-live="polite">
                      {resetFor.error ? (
                        <p className="text-[13px] text-[#e58a82]">{resetFor.error}</p>
                      ) : (
                        <>
                          <p className="text-[13px] text-light">A link for {resetFor.name} to choose a new password. Send it to them yourself.</p>
                          <div className="mt-3 flex flex-wrap items-center gap-2">
                            <input readOnly value={resetFor.link} onFocus={(e) => e.target.select()} aria-label="New password link" className={`${input} flex-1 font-mono text-[12px]`} />
                            <button
                              type="button"
                              className={button}
                              onClick={async () => {
                                try {
                                  await navigator.clipboard.writeText(resetFor.link);
                                  setCopied(true);
                                } catch {
                                  setCopied(false);
                                }
                              }}
                            >
                              {copied ? "Copied" : "Copy link"}
                            </button>
                          </div>
                          <p className="mt-3 text-[12px] leading-relaxed text-muted">
                            It works once and expires {when(resetFor.expires_at)}. ⚠️ Shown this once only. Their current
                            password keeps working until the link is used.
                          </p>
                        </>
                      )}
                    </div>
                  )}
                </li>
              ))}
            </ul>
            <p className="mt-3 text-[12px] leading-relaxed text-muted/70">
              Disabling an account signs it out everywhere and refuses its password. Its records are kept and are
              there again if it is restored. An operator cannot disable their own account. A forgotten password is
              recovered with a new password link, which you hand over as you would an invitation.
            </p>
          </section>
        </>
      )}
    </PageFrame>
  );
}
