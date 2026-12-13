# 51 — Accounts by invitation, faster search, and the public face

> *"I want you to generate one operator account where I can invite users via a link where they
> can generate a password and an account. […] Searches are taking way too long and want you to
> optimise them, and to optimise the whole website to make it look professional and ready for
> commercial use. I have spectacular-charts, a tool you can use to generate visualisations."*

Three pieces of work, on `sighthound-carry-over` after the `search` branch was merged into it
(`0da9a39`). This note records what each one is, what was measured, and what is not done.

---

## 1. Accounts

### 1.1 What there was

A "session" was a random label that lasted eight hours and named nobody (note 36 §1.1).
`participant.rs` took any bearer string as a participant. A new sign-in was a new, empty
participant, so a foreman record survived a restart and did not survive its owner signing in
again (note 47 §2).

### 1.2 What there is

`crates/olduvai-server/src/accounts.rs`. An **account** is an email, a name, a role and a
password verifier. Signing in opens a **session** whose token is the bearer. `accounts::gate`
runs before every route. It resolves the token and replaces the header with the account's id,
or it answers 401. `Participant::from_headers` still reads a bearer, and what it reads is now a
verified account id that is the same from one session to the next. No route changed.

| Who | Can |
|---|---|
| Anyone with an invitation link | make an account, once |
| A participant | use the exchange; change their own password |
| An operator | also invite, withdraw an invitation, disable or restore an account, and make a new-password link |

⭐ **There is no public registration.** An operator makes an invitation, and the invitation is a
link. Whoever opens it chooses a name and a password. The page is `/join`.

### 1.3 The first operator

While no operator account exists, the server prints one operator invitation when it starts:

```
olduvai-server: no operator account exists. Open this link once to make one: <origin>/join#<token>
```

`<origin>` is `OLDUVAI_PUBLIC_ORIGIN`. The link is not written to the accounts file, so a
restart replaces it and an old log line stops working. Once an operator exists the server
prints nothing and there is no second way in.

⚠️ It is printed with `eprintln!`, not `tracing`. Measured: with `RUST_LOG` unset, the server's
`tracing` subscriber printed no line at all, and a link that needs the right log level is a
server nobody can get into.

### 1.4 What is kept

With `OLDUVAI_STATE_DIR` set, each change is one line appended to an events file in the
`accounts` directory under it, before the change is applied. The file is replayed on start.

| Kept | As |
|---|---|
| a password | an Argon2id verifier with its own salt |
| a session token, an invitation token, a reset token | its SHA-256 |

So the link of an invitation exists once: in the answer to the request that made it. The People
page shows it then, with a copy button, and cannot show it again.

⚠️ The file holds every account's email and verifier. It is created `0600`, and on the
deployment it must be readable by the service account alone.

⚠️ **Without `OLDUVAI_STATE_DIR` accounts live in memory**, and a restart forgets them and
prints a new first-run link. The server says so at start.

### 1.5 A forgotten password

Nothing sends mail, so there is no "email me a link". An operator makes a **new password link**
for the account on the People page and hands it over. It opens `/join`, which shows whose
account it is and asks only for a new password. The link works once and stands for a day. A
second link for the same account replaces the first. Using it ends every session of the
account. The operator never sees or sets a password.

### 1.6 ⚠️ What an account is not

- **An email is a sign-in name.** Nothing verifies that it reaches anyone. What an invitation
  shows is only that its holder had the link (`accounts.rs`, the module's second section).
- **It is not a ledger identity** (note 30 §7 step 5). Everything entered is still `asserted`.
- **An operator sees accounts, not records.** Nothing on the People page reads what a
  participant entered.

### 1.7 The web side

| Page | What |
|---|---|
| `/signin` | email and password; returns to the page that was asked for |
| `/join#<token>` | accepts an invitation, or sets a new password |
| `/signup` | says accounts are by invitation; it has no form |
| `/dashboard/people` | the operator's page |
| `/dashboard/account` | your name, role, password, and sign out |

The session token is in an `HttpOnly`, `SameSite=Lax` cookie and in no response body. A link's
token rides after `#`, which a browser does not send, and `/join` takes it out of the address
bar. A sign-in, sign-out or invitation sent by another site's page is refused by its `Origin`.

A signed-out visitor to a dashboard page is sent to `/signin` and brought back. ⚠️ That is a
courtesy. The protection is the server's gate, which refuses the request either way.

The eight-hour anonymous session is gone, and with it the invite phrase and the setting that
allowed local sessions in production (note 36 §6.2 and §6.5 describe both).

---

## 2. Search speed

Measured on the development machine against a release build, 2026-12-11.

### 2.1 The literature

| | Before | After |
|---|---|---|
| *"maize weevil storage losses smallholder"*, two stages, folly alone | 1 min 43 s (note 50 §3) | 9.6 s |
| The same through the server, first stage readable | not measured | 9.7 s |
| *"aflatoxin groundnut drying smallholder"*, click to a verdict on the page | not measured | 2.9 s |

The time went to what folly asked for by default, not to ranking. It asked thirteen channels.
Seven of them are chemistry and protein databases, which answered a question about stored grain
with reaction pathways. It also fetched three open full texts a stage and waited up to 40 s for
them.

*What was done:* each run's `FOLLY_HOME` now gets a folly configuration file (`search.rs`,
`Depth::config`). It names the six literature indexes and turns folly's model roles off. A run
has a **depth**:

| Depth | Reads | Cost |
|---|---|---|
| `abstracts` (default) | title, abstract, keywords | seconds |
| `full` | also the open full texts | up to a minute a stage |

Both gave `covered` with twelve passages on the first query. ⚠️ **They do not return the same
papers.** On the aflatoxin query four of the top results were shared. `abstracts` cannot quote
a paper's body, so a question whose answer is in a methods section wants `full`. The page
offers both, says what each reads, and defaults to the quick one.

⚠️ **The interval between requests to one host was left at folly's one second.** It is the
politeness the indexes ask for. The speed comes from asking for less.

The page reads a running search every 600 ms for the first six seconds, then less often
(`lib/search/folly.js`, `pollDelay`). It read every 3 s, which alone hid a first stage that had
landed at 1.2 s.

⚠️ First-stage time varies with the indexes: 1.2 s in one run and 8 s in another, same query.

### 2.2 The exchange's own notes

| | Before | After |
|---|---|---|
| First search after a start | 5.0 s (debug build) | 0.16 s |
| A new query | 0.72–0.79 s (debug build) | 0.10–0.16 s |
| A preview repeated | the same again | 0.005 s |

⚠️ The "before" column is a debug build and the "after" a release build, so the second row
compares builds, not code. Two changes are in the code:

- **The corpus is built when the server starts** (`SearchState::warm`), not inside the first
  search. That is the whole of the first row's 5 s.
- **A preview is remembered.** A dry run commits nothing and the corpus does not change while
  the process lives, so the same words have the same answer.
- ⚠️ **A committed search is never served from memory.** It advances spraypaint's count, and a
  remembered answer would report a search that was not made. A test holds both halves.

### 2.3 ⚠️ Not changed: the assistant

Note 44 §3 measured 86–92 s a question on the server. That is a 3B model on four CPU cores
running `check` and then `refine` on every answer, because the checker cannot be trusted. It is
a model decision (note 44 §5) and nothing here touched it.

---

## 3. The public face

### 3.1 The landing page

It was a globe on a black page with a two-line button. It is now a page that says what the
exchange is. It has a header with **Sign in**, a headline, and six cards for what a participant
can do today. Below them it says how the exchange works and what can be counted on.

⭐ **Every card names a page that exists.** Matching buyers and sellers is the reason the
exchange exists and is not built (the cohesion gate, `README.md`). The page says so under its
own heading, "Not open yet". A commercial page that implied otherwise would be the one place the
exchange claimed something it does not do.

The globe is the hero's picture. The words are static HTML and do not wait for the 16 MB model.

### 3.2 The dashboard

- **A top bar** (`components/TopBar.js`): the name, a button for each rail, the search box and
  the account menu. The rails could only be found by moving the pointer to a screen edge or
  knowing two keys. The search pill and the account button floated over whatever a page drew,
  including the finance workbench's own title bar.
- **The position notice is a corner toast that can be dismissed.** It was a wide box across the
  bottom of every page for as long as a declined location permission lasted, which is for good.
- **A gate's source reference is shown to operators only.** Under a gate, a grower read
  `notes/33-position-fusion.md §5` or `crates/olduvai-server/src/finance.rs`.

### 3.3 A chart, drawn with spectacular

A literature stage returns a ranked list. **Chart these papers** draws the same papers as linked
views: year against times cited, the years, and the index that returned each
(`lib/search/papers.js`). Brushing one view narrows the others and the list below it. The list
keeps the stage's own order: the chart chooses which papers are shown, never which is first.

⚠️ Times cited is each index's own count and is labelled as attention, not as being right. A
paper with no year is left out of the year views, kept in the list, and counted in the caption.

⚠️ **Measured on a live run:** no index said whether any of the eight papers was open, so the
open-access view was one full-width bar and every point was one grey. When no paper states it,
that view is now left out and the points are coloured by index.

---

## 4. Checked, and not checked

On the final tree: `cargo test --workspace` (329), `cargo fmt --all --check`, clippy with
`-D warnings`, 723 web tests, ESLint, `next build`.

In a headless browser, against a local server and web app with an empty state directory:

- the account flow, 24 checks. They cover the first-run link, the operator, an invitation shown
  once and copied, and a second person joining. They cover the refusals: a participant on the
  People page, a used link, a wrong password. They cover disable and restore, sign-out, sign-in
  returning to the page asked for, and a changed password;
- a restart on the same state directory: the changed password signs in and no first-run link is
  printed;
- a new-password link, 7 checks;
- the landing page, the rail buttons, the notice, and both searches, 10 checks;
- the papers chart on a live search.

⚠️ **Not checked:**

- **Nothing is deployed.** The deployed exchange runs `main`. None of this is there, and note
  42's rule is that work is finished on the server.
- **labdesk was read, not reached.** Its source, in a checkout on the development machine, uses
  the same shape: Argon2id, a session digest in an `HttpOnly` cookie, an operator role. The live
  site could not be fetched with the tool at hand. The live exchange was fetched and returned
  its title and nothing else, which is the old landing page.
- **The full-text depth** was timed with one full text a stage (22 s), not the three it uses.
- **A phone-sized screen.** Every check ran at 1440 px wide. ✅ Since done at 320, 390 and
  768 px: note 52 §1.

## 5. Deploying it

1. Set `OLDUVAI_STATE_DIR` (note 47 §5 already sets it) and `OLDUVAI_PUBLIC_ORIGIN`, the
   exchange's public address, in the server's environment.
2. Build and restart `olduvai-server`, then the web app. The invite phrase and the local-session
   setting can be removed from the web app's environment; nothing reads them.
3. Read the first-run link from the service's output (`journalctl -u olduvai-server`). Open it
   and make the operator account.
4. Invite people from `/dashboard/people`.

⚠️ **Everyone is signed out by the deploy**, and every existing working session's observations
and foreman record stay under a token nobody can present again. Before accounts a participant
was a session token, and there is no account to move its record to.

## 6. Open

- ✅ **Deploy.** Done on 2026-12-13; note 52 §3 records how, and how the next one goes.
- ⬜ **Rotate the gateway header value** that was committed (note 49 §2). Still the urgent one.
- ⬜ **Email.** With no mail there is no self-service password recovery and no proof an email
  reaches its owner. Both need an outgoing mail service, which is a choice of provider.
- ⬜ **The assistant's 86–92 s** (§2.3).
- ⬜ **An operator cannot change a role** or remove an account, only disable it.
- ✅ **Terms and a privacy notice.** Written; note 52 §2. ⬜ They name no operator yet and have
  not been read by a lawyer.
- ⬜ **The licence question** of note 47 §6 stands.
