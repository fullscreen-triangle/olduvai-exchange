# 55 — Accounts, and payments two participants agree

Note 47 collected a sale through a payment gateway. This note adds balances the exchange keeps
for participants, and one way for a balance to pass between two of them: both name the same
payment. Every figure is computed by `dcat-ap-plus-finance` (its module `accounts`). The
exchange holds a session, a file path and a lock, as before.

It is numbered 55 because notes 48 to 54 are on the branch `sighthound-carry-over`.

## 1. The rule

An account is a balance in one currency that the exchange keeps for a participant. Two
accounts change together or not at all.

1. One owner names a payment: which account pays, which receives, and how much. Nothing moves.
2. When the other owner names the same payment, the two accounts take their new balances.
3. If the other owner names a different amount, both accounts stay as they were.

The tool refuses what breaks one of three rules.

- The sum of the two balances is kept.
- No balance goes below zero, so nothing is lent.
- An account is in one agreement at a time. Each account has a counter that rises with every
  change, and a proposal made before a change is stale. So a participant can offer the same
  balance to two others, and only one of the offers can close.

No transfer is recorded. A trade is derived from a participant's balance before and after an
agreement.

## 2. What is built

| Item | Where | UI |
|---|---|---|
| A participant's accounts, open proposals and derived trades | `GET /v1/finance/accounts` runs `tool accounts --owner` | Finance → Accounts |
| Open an account, or a further unit | `POST /v1/finance/accounts` runs `tool account-open` | Finance → Accounts, column A |
| Name a payment between two accounts | `POST /v1/finance/accounts/pay` runs `tool propose` | Finance → Accounts, column B |

The owner of every request is a digest of the session, as the payer of note 47 is. A page
never sends an owner.

A participant is never shown what another holds. The tool computes the split of the two
balances itself, the server answers only whether the two proposals agreed, and a proposal is
listed as a payment. Only the exchange sees every balance.

A seller who deals with several buyers at once opens several accounts, by label. A unit needs
no float, since the buyer's payment is added to whatever the unit holds.

## 3. What is stored

`$OLDUVAI_STATE_DIR/finance/accounts.jsonl`, beside the payment ledger and chained the same
way. Without `OLDUVAI_STATE_DIR` the three routes refuse with the `no-durable-ledger` gate.

## 4. What is not built

- **No money can enter or leave from a page.** A deposit and a withdrawal are commands of the
  tool, run by whoever operates the exchange on the server (`deposit`, `withdraw`). Until one
  is run, every balance is zero and no payment can be agreed.
- **A sale's payment does not credit the seller's account.** The remittance of note 47 and an
  account are two separate things. Joining them is the next step: a paid invoice would attest
  a deposit of the seller's part, and `remit` would become a withdrawal.
- **An account lasts as long as the session's token.** Identity on the exchange is still an
  opaque bearer token (`participant.rs`). A participant who loses the token loses the name the
  account is kept under.
- **One currency in a payment.** Two accounts in different currencies cannot agree one.
- **No commission is charged.** The tool computes one from what was received (`commission`).
  No route asks for it.
- **The deployed exchange does not have this.** Neither this branch nor the
  tool's new version is deployed.
- **The view was built and not looked at.** `next build` and the lint pass. The page was not
  opened in a browser against a running server.

Holding money for others is regulated where the exchange operates. This note does not answer
whether the exchange may do it.

## 5. Checks run

```text
cargo test -p olduvai-server            59 passed, with OLDUVAI_FINANCE_TEST_CMD naming the tool
cargo clippy -p olduvai-server          nothing in finance.rs
next lint, next build                   pass
dcat-ap-plus-finance: pytest            301 passed
```

The test `two_participants_agree_a_payment_and_neither_sees_the_others_balance` runs the real
tool through the router: a buyer with 100.00 and a seller with 5.00 end at 50.00 and 55.00,
and the seller's answers never contain the buyer's balance.
