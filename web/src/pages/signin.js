import AuthLayout, { Field, Notice, SubmitButton } from "@/components/AuthLayout";
import TransitionEffect from "@/components/TransitionEffect";
import { refreshAccount } from "@/lib/useAccount";
import Head from "next/head";
import Link from "next/link";
import { useRouter } from "next/router";
import { useState } from "react";

/**
 * Sign in with the email and password of an account.
 *
 * The password goes to `/api/session`, which hands it to `olduvai-server`; the server checks it
 * against the account's verifier and opens a session. Nothing on this page decides anything.
 *
 * ⚠️ One message for a wrong email and a wrong password, because the server sends one: an
 * answer that told them apart would say which emails have accounts.
 */

/** Where to go after signing in: a path on this site, or the dashboard. */
export function safeNext(next) {
  return typeof next === "string" && /^\/(?![/\\])/.test(next) ? next : "/dashboard";
}

export default function SignIn() {
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const router = useRouter();

  const submit = async (e) => {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    setBusy(true);
    setError(null);
    try {
      const r = await fetch("/api/session", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: form.get("email"), password: form.get("password") }),
      });
      const body = await r.json().catch(() => null);
      if (!r.ok) {
        setError(body?.detail ?? "The exchange did not answer. You are not signed in.");
        return;
      }
      await refreshAccount();
      router.replace(safeNext(router.query.next));
    } catch {
      setError("The request did not reach the exchange. You are not signed in.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Head>
        <title>Sign in · Olduvai Exchange</title>
      </Head>
      <TransitionEffect />

      <AuthLayout
        title="Sign in"
        subtitle="Continue to the exchange."
        footer={
          <>
            No account?{" "}
            <Link href="/signup" className="text-light underline underline-offset-4 transition-opacity hover:opacity-70">
              Accounts are by invitation
            </Link>
          </>
        }
      >
        <form onSubmit={submit}>
          <Field id="email" label="Email" type="email" autoComplete="username" placeholder="you@example.org" autoFocus />
          <Field id="password" label="Password" type="password" autoComplete="current-password" />
          {error && <Notice tone="bad">{error}</Notice>}
          <SubmitButton disabled={busy}>{busy ? "Signing in…" : "Sign in"}</SubmitButton>
        </form>
      </AuthLayout>
    </>
  );
}
