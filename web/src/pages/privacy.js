import LegalPage, { Contact, Items, OperatorName, OperatorNotice, Strong } from "@/components/site/LegalPage";
import { OPERATOR, PROCESSORS } from "@/lib/legal";

/**
 * The privacy notice.
 *
 * # ⚠️ Every sentence here describes what the code does
 *
 * This page is held to the rule the landing page keeps: nothing is claimed that is not so. It
 * was written from a reading of both servers and the browser code, and each statement has a
 * place in the source that makes it true:
 *
 *   - what an account holds, and that a password is a verifier: `olduvai-server/src/accounts.rs`;
 *   - what is kept on disk and what only in memory: `record.rs`, `routes.rs`, `finance.rs`,
 *     `search.rs`;
 *   - the cookie and what the browser stores: `lib/api/session.js` and the `olduvai:*` keys;
 *   - the outside services and what each is sent: `lib/legal.js` (`PROCESSORS`), which
 *     `lib/legal.test.mjs` checks against the hosts the source names.
 *
 * ⚠️ So a change to any of those is a change to this page. In particular, **there is no way
 * yet to delete an account from inside the exchange**, and the page says so; it must not be
 * reworded into a promise before the feature exists.
 */

const SECTIONS = [
  {
    id: "who",
    title: "Who is responsible",
    body: (
      <>
        <p>
          {OPERATOR.name ? (
            <>
              This exchange is run by <OperatorName />, called “the operator” below.
            </>
          ) : (
            "This exchange is run by its operator: the person or organisation whose invitation brought you here."
          )}{" "}
          The operator decides who is invited, and answers for what is kept about you here.
        </p>
        <OperatorNotice />
        <p>
          Questions and requests about your information go to <Contact />.
        </p>
      </>
    ),
  },
  {
    id: "account",
    title: "What your account holds",
    body: (
      <>
        <Items>
          <li>
            <Strong>Your name and your email address.</Strong> The email is your sign-in name. Nothing sends mail to
            it and nothing checks that it is yours.
          </li>
          <li>
            <Strong>Your password, as a one-way verifier.</Strong> The password itself is not stored and cannot be
            read back by anyone, including the operator. A forgotten password is replaced, not recovered.
          </li>
          <li>
            <Strong>Your role</Strong> (participant or operator), when the account was made, and whether it is
            disabled.
          </li>
          <li>
            <Strong>Your sign-ins.</Strong> For each one, a fingerprint of the session, when it began and when it
            ends. A session lasts fourteen days. The address and the browser you signed in from are not recorded
            with it.
          </li>
          <li>
            <Strong>Invitations and password links.</Strong> Who made each one, when, when it expires, and the email
            or note the operator attached to it.
          </li>
        </Items>
        <p>
          While you are trying to sign in, the exchange counts failed attempts against the email used, in memory, so
          that guessing can be slowed. The count is not written anywhere.
        </p>
      </>
    ),
  },
  {
    id: "records",
    title: "What you enter and record",
    body: (
      <>
        <p>
          <Strong>Kept until you or the operator ask for its removal:</Strong>
        </p>
        <Items>
          <li>
            The steps you record on a lot’s record: the activity, its outcome, the quantity, and the note you wrote.
          </li>
          <li>
            Payments: the reference, the invoice, the amount, the currency, the method, and the answers the payment
            provider gave. The payer is recorded as a code derived from the account, and a wallet number as its
            last three digits. No email address is written to the payment record.
          </li>
        </Items>
        <p>
          <Strong>Kept for a while:</Strong> the words of your literature searches and the results they returned.
          The oldest are removed as new searches are made.
        </p>
        <p>
          <Strong>Held only while the exchange is running, and gone when it restarts:</Strong>
        </p>
        <Items>
          <li>Your position: each reading, where it came from, and the estimate made from them.</li>
          <li>
            The tables you submit to work out a cost, a levy or a settlement, and the receipts of those answers.
          </li>
        </Items>
        <p>
          <Strong>Never sent to the exchange:</Strong> a GPS recording you open on the Tracks page is read by your
          browser, on your device.
        </p>
      </>
    ),
  },
  {
    id: "position",
    title: "Your position",
    body: (
      <>
        <p>
          The weather, terrain, traffic and transport pages are drawn around where you are, so the exchange asks your
          browser for your position when you open the dashboard. Your browser asks you first, and you can refuse.
        </p>
        <p>
          If your browser cannot give a position, the exchange looks up an approximate one from your device’s
          internet address. That is accurate to a town or a district, and the exchange treats it as that.
        </p>
        <p>
          Your position is sent to the outside services that answer for a place (the list is below), and to the
          assistant’s main model, which the operator runs, so that it can answer about where you are.
        </p>
      </>
    ),
  },
  {
    id: "browser",
    title: "What is kept in your browser",
    body: (
      <>
        <Items>
          <li>
            <Strong>One cookie</Strong>, named <code>olduvai_session</code>, that keeps you signed in for up to
            fourteen days. Scripts cannot read it and it is sent only to this site. There are no advertising or
            tracking cookies.
          </li>
          <li>
            <Strong>Your work in progress</Strong>: the finance form you are filling in and its colour theme, a
            track or a report you passed from one page to another, and whether you dismissed the position notice.
            These stay in your browser and are removed by clearing this site’s data.
          </li>
        </Items>
        <p>The exchange uses no analytics and no advertising, and loads no script from another company’s site.</p>
      </>
    ),
  },
  {
    id: "others",
    title: "Outside services and what each is sent",
    body: (
      <>
        <p>
          The exchange asks other services for weather, maps, routes, research and payments. Each is sent only what
          its answer needs. Where the table says “the exchange”, the service sees the exchange’s address and not
          yours; where it says “your browser”, your device asks the service directly and it sees your device’s
          address.
        </p>
        <div className="overflow-hidden rounded-xl border border-border">
          <ul className="divide-y divide-border">
            {PROCESSORS.map((p) => (
              <li key={p.name} className="grid grid-cols-1 gap-x-6 gap-y-1 p-4 sm:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
                <div>
                  <p className="text-[14px] font-medium text-light/90">{p.name}</p>
                  <p className="mt-0.5 text-[13px] text-muted">{p.purpose}</p>
                </div>
                <div className="text-[13px] text-muted">
                  <p>{p.sent}.</p>
                  <p className="mt-1 text-[12px] text-muted/70">
                    Asked by {p.by.replace("server", "the exchange").replace("browser", "your browser")}.
                  </p>
                </div>
              </li>
            ))}
          </ul>
        </div>
        <p>
          Some of these work only where the operator has set them up, and are not asked at all otherwise. Each
          service handles what it receives under its own privacy policy.
        </p>
        <p>The operator does not sell your information and does not give it to anyone else for their own use.</p>
      </>
    ),
  },
  {
    id: "safe",
    title: "How it is kept safe",
    body: (
      <Items>
        <li>The site is served over an encrypted connection.</li>
        <li>
          Passwords are stored as Argon2id verifiers. Sessions, invitations and password links are stored as
          fingerprints, so a copy of the files does not sign anyone in.
        </li>
        <li>Every request for your records is checked against your session by the exchange’s server.</li>
        <li>An operator can disable an account, which ends its sessions at once.</li>
      </Items>
    ),
  },
  {
    id: "choices",
    title: "Your choices",
    body: (
      <>
        <Items>
          <li>You can change your password on your Account page. Doing so signs out every other device.</li>
          <li>You can refuse the position request; the pages that need a position then say that they have none.</li>
          <li>
            You can ask for a copy of what is kept about you, for a correction, or for your account and records to
            be removed, by writing to <Contact />.
          </li>
        </Items>
        <p>
          <Strong>There is not yet a button that deletes an account.</Strong> Removal is done by the operator on
          request. Until then an operator can disable the account, which refuses every sign-in to it.
        </p>
        <p>
          Depending on where you live, the law may give you further rights over your information. The operator will
          answer a request from wherever you are.
        </p>
      </>
    ),
  },
  {
    id: "changes",
    title: "Changes to this notice",
    body: (
      <p>
        When what the exchange keeps or sends changes, this page changes with it and the date at the top is moved.
      </p>
    ),
  },
];

export default function Privacy() {
  return (
    <LegalPage
      title="Privacy"
      description="What Olduvai Exchange keeps about you, where it is kept, which outside services are sent what, and how to have it removed."
      lead={
        <>
          <p>
            This page says what the exchange keeps about you, what it sends to other services, and what stays on
            your own device. It is written from what the software does.
          </p>
          <p>
            In short: an account is a name, an email and a password verifier. Your position is used to draw the
            pages around where you are, and is forgotten when the exchange restarts. There is no advertising and no
            tracking.
          </p>
        </>
      }
      sections={SECTIONS}
      other={{ href: "/terms", label: "terms of use" }}
    />
  );
}
