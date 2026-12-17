import LegalPage, { Contact, Items, OperatorName, OperatorNotice, Strong } from "@/components/site/LegalPage";
import { OPERATOR } from "@/lib/legal";

/**
 * The terms of use.
 *
 * # ⚠️ What this page may and may not say
 *
 * It describes the exchange as it is built, in the words the rest of the site uses, and it
 * makes the limits of the service a condition of using it: a figure is a range with a source
 * and is not advice; matching is not open; the assistant explains and does not decide; some of
 * what is held is lost when the exchange restarts (`notes/36` §1.2, `notes/47`).
 *
 * ⚠️ It names no company, address or country of its own accord. Those come from the
 * deployment (`lib/legal.js`), and the clause on governing law is printed only when a country
 * is configured: a clause naming a law nobody chose would be an invention on a legal page.
 *
 * ⚠️ These are plain-language terms written by the people who built the software. Before the
 * exchange takes paying customers they should be read by a lawyer where the operator trades.
 */

const SECTIONS = [
  {
    id: "what",
    title: "What the exchange is",
    body: (
      <>
        <p>
          Olduvai Exchange is a working desk for people who grow, move, mill and buy agricultural produce. It works
          out costs and levies, checks a weather forecast against what a crop needs, compares routes, reads recorded
          journeys, checks a claim against independent reports, and searches its own notes and published research.
        </p>
        <p>
          {OPERATOR.name ? (
            <>
              It is run by <OperatorName /> (“the operator”).
            </>
          ) : (
            "It is run by its operator: the person or organisation whose invitation brought you here."
          )}{" "}
          These terms are the agreement between you and the operator for your use of it.
        </p>
        <OperatorNotice />
        <p>
          <Strong>What it is not, yet.</Strong> The exchange does not match buyers with sellers, rank anyone, or set
          a price. It is not a party to any sale you make, and it does not act as your broker or agent.
        </p>
      </>
    ),
  },
  {
    id: "account",
    title: "Your account",
    body: (
      <Items>
        <li>Accounts are by invitation from an operator. An invitation is for one person.</li>
        <li>
          An account is yours alone. Keep its password to yourself, and tell the operator if you think someone else
          has used it. What is done from your account is treated as done by you.
        </li>
        <li>Use your own name, or the name you trade under.</li>
        <li>
          The operator may disable an account that is used against these terms, or that puts the exchange or
          other people at risk.
        </li>
      </Items>
    ),
  },
  {
    id: "figures",
    title: "Figures, forecasts and routes",
    body: (
      <>
        <p>
          Every cost, travel time, forecast and position is shown as a range, with what it rests on. A range says
          how much is not known; it does not promise that the truth lies inside it.
        </p>
        <Items>
          <li>
            <Strong>Nothing here is advice.</Strong> The exchange gives no financial, legal, tax, agronomic or
            safety advice. Decisions about your produce, your money and your journeys are yours.
          </li>
          <li>
            <Strong>Levies and charges</Strong> are worked out from the tables loaded into this exchange. They may
            not be the tables an authority currently applies. Check what you owe with that authority.
          </li>
          <li>
            <Strong>Weather, traffic, maps and routes</Strong> come from outside services and can be late, coarse or
            wrong. Do not rely on them where a mistake would put people, animals or a load in danger.
          </li>
          <li>
            <Strong>Research search</Strong> returns what published papers say. A paper being found is not the
            exchange saying it is right.
          </li>
        </Items>
      </>
    ),
  },
  {
    id: "assistant",
    title: "The assistant",
    body: (
      <>
        <p>
          The assistant is a language model. It explains and drafts, and it can be wrong, out of date, or confidently
          mistaken. It does not rank anyone, set a price, or write to your record: anything it suggests is yours to
          check and to confirm.
        </p>
        <p>Do not put into a question anything you would not want read as part of working out its answer.</p>
      </>
    ),
  },
  {
    id: "yours",
    title: "What you enter",
    body: (
      <Items>
        <li>What you enter stays yours. It is recorded as your own statement, under your account.</li>
        <li>
          You allow the operator to store it and to process it as far as is needed to give you the service: to work
          out the answers you ask for and to show them back to you.
        </li>
        <li>
          Enter only what you have the right to enter, and do not enter another person’s private information
          without their knowledge.
        </li>
        <li>
          A record is kept by adding to it. A step you recorded is corrected by a later step that replaces it, and
          the earlier one stays visible as replaced.
        </li>
      </Items>
    ),
  },
  {
    id: "payments",
    title: "Payments",
    body: (
      <>
        <p>
          Where the operator has switched payments on, a payment for a sale is taken through Paynow, by its web
          checkout or a mobile wallet. Paynow’s own terms apply to that payment. Card details and a wallet’s PIN
          are entered with Paynow or on your phone, never in the exchange. A wallet’s phone number is passed to
          Paynow, and the exchange keeps only its last three digits.
        </p>
        <p>
          The exchange records that a payment was asked for and what Paynow answered. Paying out a seller’s share or
          a levy is done outside the exchange; the exchange records it when it is told it was paid.
        </p>
        <p>
          The invoice, the levy and the shares of a sale are worked out from what was entered. Check them before you
          pay or ask to be paid.
        </p>
      </>
    ),
  },
  {
    id: "use",
    title: "Using it fairly",
    body: (
      <>
        <p>You agree not to:</p>
        <Items>
          <li>use someone else’s account, or let someone else use yours;</li>
          <li>try to reach records that are not yours, or get round the sign-in;</li>
          <li>enter statements you know to be false, or pass off someone else’s produce or documents as your own;</li>
          <li>
            load the exchange with automated requests, or use its searches, maps or assistant to serve another
            product;
          </li>
          <li>use it for anything unlawful where you are or where the produce is.</li>
        </Items>
      </>
    ),
  },
  {
    id: "service",
    title: "The service as it stands",
    body: (
      <>
        <p>
          The exchange is offered as it is. It is still being built, and it can be unavailable, slow, or changed
          without notice.
        </p>
        <p>
          <Strong>Some of what it holds is lost when it restarts:</Strong> your position, and the receipts of costs
          you worked out. Your account, the steps on a lot’s record and the payment record are kept. Keep your own
          copy of anything you need.
        </p>
        <p>
          As far as the law allows, the operator is not liable for loss that follows from relying on a figure, a
          forecast, a route, a search result or the assistant, or from the exchange being unavailable. Nothing in
          these terms takes away a right the law gives you that cannot be given up.
        </p>
      </>
    ),
  },
  {
    id: "ending",
    title: "Ending",
    body: (
      <p>
        You can stop using the exchange at any time, and ask for your account and records to be removed by writing to{" "}
        <Contact />. The operator may end or suspend an account under “Your account” above. The privacy notice says
        what is kept and for how long.
      </p>
    ),
  },
  {
    id: "changes",
    title: "Changes and contact",
    body: (
      <>
        <p>
          When these terms change, this page changes and the date at the top is moved. Using the exchange after a
          change means accepting it.
        </p>
        {OPERATOR.place && (
          <p>
            These terms are governed by the law of {OPERATOR.place}, without taking away any protection the law of
            your own country gives you as a consumer.
          </p>
        )}
        <p>
          Questions about these terms go to <Contact />.
        </p>
      </>
    ),
  },
];

export default function Terms() {
  return (
    <LegalPage
      title="Terms of use"
      description="The terms for using Olduvai Exchange: what it is and is not, your account, what its figures mean, payments, and fair use."
      lead={
        <>
          <p>
            These are the terms for using Olduvai Exchange. By making an account or signing in, you agree to them.
          </p>
          <p>
            In short: the exchange shows you ranges and what they rest on, and you make the decisions. It does not
            match or rank anyone, it is not a party to your sales, and it is still being built.
          </p>
        </>
      }
      sections={SECTIONS}
      other={{ href: "/privacy", label: "privacy notice" }}
    />
  );
}
