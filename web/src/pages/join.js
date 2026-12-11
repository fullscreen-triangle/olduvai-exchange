import AuthLayout, { Field, Notice, SubmitButton } from "@/components/AuthLayout";
import TransitionEffect from "@/components/TransitionEffect";
import { refreshAccount } from "@/lib/useAccount";
import Head from "next/head";
import Link from "next/link";
import { useRouter } from "next/router";
import { useEffect, useState } from "react";

/**
 * Accept an invitation: choose a name and a password, and the account exists.
 *
 * # ⭐ The link carries its token after `#`
 *
 * An invitation is `…/join#<token>`. A browser does not send what follows `#`, so the token is
 * in no request line, no access log and no `Referer`. This page reads it from
 * `location.hash`, then **takes it out of the address bar**, so a screenshot or a shared
 * screen after this point does not show a working invitation. From here it is held in memory
 * and sent only in the body of the two requests that need it.
 *
 * # What the page asks the server first
 *
 * Whether the invitation stands, and what it offers (`POST /api/auth/invitation`). A link that
 * was used, withdrawn or has expired is told so before a person fills anything in, in the
 * server's own words. ⚠️ An invitation made for one email shows that email and does not let it
 * be changed: the server would refuse another.
 *
 * ⚠️ The email is a sign-in name. Nothing sends mail to it and nothing checks it is yours.
 */

const PASSWORD_MIN = 10;

export default function Join() {
  const router = useRouter();
  const [token, setToken] = useState(null);
  const [offer, setOffer] = useState(null);
  const [problem, setProblem] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [password, setPassword] = useState("");
  const [again, setAgain] = useState("");

  useEffect(() => {
    const t = window.location.hash.replace(/^#/, "").trim();
    if (!t) {
      setProblem("This page is opened from an invitation link. The link ends in a long code after a # sign; without it there is nothing to accept.");
      return;
    }
    window.history.replaceState(null, "", window.location.pathname);
    setToken(t);
    fetch("/api/auth/invitation", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ token: t }),
    })
      .then(async (r) => {
        const body = await r.json().catch(() => null);
        if (r.ok) setOffer(body.data);
        else setProblem(body?.detail ?? "The exchange did not answer. Try the link again in a moment.");
      })
      .catch(() => setProblem("The request did not reach the exchange. Try the link again in a moment."));
  }, []);

  const mismatch = again.length > 0 && again !== password;

  const submit = async (e) => {
    e.preventDefault();
    if (password !== again) return;
    const form = new FormData(e.currentTarget);
    setBusy(true);
    setError(null);
    try {
      const r = await fetch("/api/auth/accept", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          token,
          name: form.get("name"),
          email: offer.email ?? form.get("email"),
          password,
        }),
      });
      const body = await r.json().catch(() => null);
      if (!r.ok) {
        setError(body?.detail ?? "The exchange did not answer. No account was made.");
        return;
      }
      await refreshAccount();
      router.replace("/dashboard");
    } catch {
      setError("The request did not reach the exchange. No account was made.");
    } finally {
      setBusy(false);
    }
  };

  const operator = offer?.role === "operator";

  return (
    <>
      <Head>
        <title>Accept your invitation · Olduvai Exchange</title>
        {/* The address held a token until this page removed it; keep the page out of indexes
            and out of any Referer a link on it would send. */}
        <meta name="robots" content="noindex" />
        <meta name="referrer" content="no-referrer" />
      </Head>
      <TransitionEffect />

      <AuthLayout
        title={operator ? "Set up the operator account" : "Accept your invitation"}
        subtitle={
          offer
            ? operator
              ? "You will be able to invite people and manage accounts."
              : "Choose a name and a password. Your account exists from then on."
            : null
        }
        footer={
          <>
            Already have an account?{" "}
            <Link href="/signin" className="text-light underline underline-offset-4 transition-opacity hover:opacity-70">
              Sign in
            </Link>
          </>
        }
      >
        {problem && <Notice tone="bad">{problem}</Notice>}
        {!problem && !offer && <p className="text-center text-sm text-muted">Checking the invitation…</p>}

        {offer && (
          <form onSubmit={submit}>
            <Field id="name" label="Your name" autoComplete="name" placeholder="Amai Chikafu" maxLength={80} autoFocus hint="Shown to you, and to the operators of this exchange." />
            {offer.email ? (
              <Field id="email" label="Email" type="email" value={offer.email} readOnly autoComplete="username" hint="This invitation was made for this address. It is your sign-in name." />
            ) : (
              <Field id="email" label="Email" type="email" autoComplete="username" placeholder="you@example.org" hint="Your sign-in name. Nothing is sent to it." />
            )}
            <Field
              id="password"
              label="Password"
              type="password"
              autoComplete="new-password"
              minLength={PASSWORD_MIN}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              hint={`At least ${PASSWORD_MIN} characters. A few words you will remember are better than one clever one.`}
            />
            <Field
              id="again"
              label="The password again"
              type="password"
              autoComplete="new-password"
              value={again}
              onChange={(e) => setAgain(e.target.value)}
              hint={mismatch ? "The two do not match yet." : undefined}
            />
            {error && <Notice tone="bad">{error}</Notice>}
            <SubmitButton disabled={busy || mismatch || password.length < PASSWORD_MIN}>
              {busy ? "Making your account…" : operator ? "Create the operator account" : "Create my account"}
            </SubmitButton>
            <p className="mt-4 text-center text-[11px] leading-relaxed text-muted/70">
              This invitation expires {new Date(offer.expires_at * 1000).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })} and works once.
            </p>
          </form>
        )}
      </AuthLayout>
    </>
  );
}
