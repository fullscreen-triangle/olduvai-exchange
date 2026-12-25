# 55 — Balances, and payments two participants agree

Note 47 collected a sale through a payment gateway. This note adds balances the exchange keeps
for participants, and one way for a balance to pass between two of them: both name the same
payment. Every figure is computed by `dcat-ap-plus-finance` (its module `accounts`). The
exchange holds a session, a file path and a lock, as before.

The word account already means a person's sign-in on the exchange (note 52). So the pages call
these balances, and the routes are under `/v1/finance/balances`. The tool calls them accounts.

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
| A participant's accounts, open proposals and derived trades | `GET /v1/finance/balances` runs `tool accounts --owner` | Finance → Balances |
| Open an account, or a further unit | `POST /v1/finance/balances` runs `tool account-open` | Finance → Balances, column A |
| Name a payment between two accounts | `POST /v1/finance/balances/pay` runs `tool propose` | Finance → Balances, column B |
| What the exchange holds, by currency | `GET /v1/finance/balances/desk` runs `tool accounts` | Finance → Operator, column A |
| Money that came in for an account | `POST /v1/finance/balances/deposit` runs `tool deposit` | Finance → Operator, column B |
| Money paid out of an account | `POST /v1/finance/balances/withdraw` runs `tool withdraw` | Finance → Operator, column B |
| A commission on what each owner received | `POST /v1/finance/balances/commission` runs `tool commission` | Finance → Operator, column C |

The owner of every request is a digest of the signed-in account's id, as the payer of note 47
is. A page never sends an owner.

The last four are an operator's. The server reads the role from the account the gate resolved
(`accounts::gate`) and refuses anyone else with 403. The view is listed for an operator only.
An operator is shown totals by currency and nobody's balance, in keeping with note 52: an
operator sees nobody's records. The commission statement is the one exception. It names what
each owner received, by the digest and not by name, because that is what a commission is on.

A deposit that names a payment's reference is `attested`: the tool checks the payment ledger
for a status the gateway signed as paid, and one payment backs no more than it brought in. Any
other deposit is `stated` by the operator who recorded it, and the totals show the two apart.

A participant is never shown what another holds. The tool computes the split of the two
balances itself, the server answers only whether the two proposals agreed, and a proposal is
listed as a payment. Only the exchange sees every balance.

A seller who deals with several buyers at once opens several accounts, by label. A unit needs
no float, since the buyer's payment is added to whatever the unit holds.

## 3. What is stored

`$OLDUVAI_STATE_DIR/finance/accounts.jsonl`, beside the payment ledger and chained the same
way. Without `OLDUVAI_STATE_DIR` the three routes refuse with the `no-durable-ledger` gate.

## 4. What is not built

- **A participant cannot pay in or ask to be paid out from a page.** An operator records both.
  Until an operator records a deposit, every balance is zero and no payment can be agreed.
- **A stated deposit rests on the operator's word.** Nothing checks that the money exists.
- **A withdrawal's transfer is not checked.** The reference is recorded as it was typed.
- **A sale's payment does not credit the seller's account.** The remittance of note 47 and an
  account are two separate things. Joining them is the next step: a paid invoice would attest
  a deposit of the seller's part, and `remit` would become a withdrawal.
- **One currency in a payment.** Two accounts in different currencies cannot agree one.
- **No commission is charged.** The operator's view computes the statement. Nothing collects it.

Holding money for others is regulated where the exchange operates. This note does not answer
whether the exchange may do it.

## 5. Checks run

```text
cargo test -p olduvai-server finance    17 passed, with OLDUVAI_FINANCE_TEST_CMD naming the tool
cargo clippy -p olduvai-server          nothing in finance.rs
next lint, next build                   pass
dcat-ap-plus-finance: pytest            301 passed
```

The test `two_participants_agree_a_payment_and_neither_sees_the_others_balance` runs the real
tool through the router: a buyer with 100.00 and a seller with 5.00 end at 50.00 and 55.00,
and the seller's answers never contain the buyer's balance. It then runs the operator's desk:
a participant is refused, the totals hold no balance, no more is paid out than is held, and
the commission on 50.00 at 0.001 is 0.05.
