import AuthLayout from "@/components/AuthLayout";
import TransitionEffect from "@/components/TransitionEffect";
import Head from "next/head";
import Link from "next/link";

/**
 * There is no public registration, and this page says so in the place a visitor looks for it.
 *
 * An account is made by opening an invitation link (`pages/join.js`). An operator of this
 * exchange makes the link and hands it over. ⚠️ So there is no form here: a form that collected
 * a name and a password and then made nothing would be the page pretending.
 */
export default function SignUp() {
  return (
    <>
      <Head>
        <title>Accounts are by invitation · Olduvai Exchange</title>
      </Head>
      <TransitionEffect />

      <AuthLayout
        title="Accounts are by invitation"
        subtitle="The exchange is open to the people its operators invite."
        footer={
          <>
            Already have an account?{" "}
            <Link href="/signin" className="text-light underline underline-offset-4 transition-opacity hover:opacity-70">
              Sign in
            </Link>
          </>
        }
      >
        <div className="space-y-4 rounded-xl border border-border bg-surface/60 p-5 text-sm leading-relaxed text-muted">
          <p>
            <span className="text-light/90">If you were sent a link</span>, open it. It takes you to a page where you
            choose a name and a password, and your account exists from then on.
          </p>
          <p>
            <span className="text-light/90">If you were not</span>, ask the person who told you about the exchange. An
            invitation is a link an operator makes for one person; it works once and expires.
          </p>
        </div>
      </AuthLayout>
    </>
  );
}
