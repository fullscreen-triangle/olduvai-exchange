# 52 — A phone, the terms, the privacy notice, and the deployment

> *"always commit and push. I should always be able to inspect the new changes when I login.
> Ignore the old records, they can be wiped out, deploy the new one with new accounts and ui.
> restyle every page to ensure that it responds on a cellphone and add the terms and privacy
> pages aswell"*

Four pieces of work on `sighthound-carry-over`, after note 51. This note records what each is,
what was measured, and what is not done.

---

## 1. Every page on a phone

### 1.1 How it was checked

Each page was opened in a headless browser at three widths: 320 px, 390 px and 768 px. At
each width a script looked for two faults:

- **out**: something drawn past the edge of the screen, outside anything that scrolls sideways;
- **cut**: a field, a button, a table cell or a line of text clipped by a box that hides its
  overflow, so it cannot be reached at all.

Then the workbenches were run with content on them, because an empty page hides most of this.
A recorded journey was analysed and a crop report fetched. Both searches were answered and the
papers charted. An invitation was made, a lot assessed, and the context pages drawn around a
recorded position.

⚠️ **The first pass of this check was wrong, and passed.** I had added `overflow-x: clip` to
the page's outer element, which hides exactly the fault the check looks for, and the check
treated anything inside a clipping box as fine. Every page "passed" while the crop profile's
fields ran off the side of their cards. The clip was removed and the check now reports a
clipped control as a fault of its own. The findings below are from the corrected check.

### 1.2 What was wrong, and what was done

| Where | What a phone showed | Now |
|---|---|---|
| The dashboard's top bar | The two rail buttons were hidden under 640 px, the search pill sat on top of them, and the only way to a rail was a tab on the screen's edge that covered the page's text | Both rail buttons are in the bar at every width; search is a round button beside the account; the edge tabs are not drawn on a phone; the page behind an open rail is dimmed |
| Finance workbench | An activity bar, a side bar and three editors side by side, each a sliver about 30 px wide | Under 760 px the same parts are stacked into one page: the views across the top with their names, then the side bar, each editor at its own height, then the panel. Rows, buttons and fields are sized for a finger |
| Crop weather profile | Fields wider than their cards, cut off at the right | Single-column grids are given a column that can shrink, and a field no longer forces its card wider |
| Satellites | The five-column table was cut off | It scrolls sideways inside its card |
| Charts (papers, crop report) | Two charts side by side, each about 150 px wide | One column under 520 px. At 320 px a chart is wider than its panel, and scrolls inside it |
| A tablet held upright (768 px) | The search pill sat on the Process button, and the finance workbench was still three editors, each wrapping a sentence at one word a line | The pill stays beside the account until the bar is 1024 px wide; the workbench stacks below 1024 px |
| Foreman, the cycle check | Six fields in one row, 27 px past a 320 px screen | Two to a row on a phone |
| The trajectory plot | Axis numbers printed over one another | Every grid line is drawn; only as many are numbered as fit |
| Every form | iOS zooms the page when a field with text under 16 px takes focus, and does not zoom back | Fields are 16 px under 640 px |
| Page padding | 32 px each side and 128 px above the title | 16 px and 96 px on a phone |
| Witness | The file chooser was 8 px wider than the screen | It is as wide as its box |
| Keyboard hints | "⇧↵ for a new line", "press `[` and `]`" | Shown only where there is a keyboard |

⭐ **Most pages needed nothing.** The context and process pages, the account pages, Tracks,
Transport, Witness and both searches were written mobile-first and fitted at 320 px as they
were. The faults were in the frame every page sits in and in the three densest workbenches.

*Why the finance workbench is stacked and not redesigned:* it is raw2dcat's lineage viewer, and
its three editors are one object seen three ways, with a selection in one lighting up the
others (note 47). Stacking keeps that; a separate phone design would be a second implementation
to keep true. ⚠️ A table of eight fields still scrolls sideways inside its own editor on a
phone. Folding the row would break the column headings it sits under.

### 1.3 The public pages share one header and one footer

The landing page, the terms, the privacy notice, the sign-in pages and the 404 each had their
own top and bottom. Three of them had a two-line menu button that opened a drawer of the same
three links. They now share `components/site/SiteChrome.js`, and the drawer's component is
deleted.

## 2. Terms and privacy

`/terms` and `/privacy`, linked from every public page's footer, under every sign-in form, and
in the sentence above "Create my account" on the invitation page.

⭐ **Both are written from what the code does.** Before writing the privacy notice, both
servers and the browser code were read for every outside host, every stored field, every
cookie and every browser-storage key. Each statement on the page has a place in the source
that makes it true, and the page's header comment lists them.

*What keeps it true:* the list of outside services is data (`lib/legal.js`, `PROCESSORS`),
printed by the page. `lib/legal.test.mjs` reads the source for `https://` hosts and fails when
one is not in the list. A provider added to the code without a row is a failing test.

⚠️ **That test finds hosts written as literals.** The literature indexes and Paynow are reached
by programs the server starts (`folly`, `dcat-ap-plus-finance`). Their rows are kept by hand.

### 2.1 What the reading found, beyond the notice

- ⚠️ **`/api/assistant/ask` answered anyone.** It checked no session, and it runs the server's
  one model and spends the operator's keys at the outside providers. `/api/journey/forecast`
  and `/api/journey/geocode` were open the same way. A cookie being present was not enough
  either: these routes forward nothing to `olduvai-server` before they act, so a made-up cookie
  was never refused. All three now confirm the account with the server first
  (`requireAccount`). Measured on the staging build: signed out, 401; with a made-up cookie, 401.
- **`OPENAI_API_KEY` and `OPENWEATHERMAP_API_KEY` are read by nothing.** Both are set in the
  deployment's environment. Cesium is named in `.gitignore` and used nowhere.
- **Nothing logs a request.** Neither server writes request bodies, emails or addresses.

### 2.2 What the pages do not say, because it is not known or not built

- ⚠️ **Who the operator is.** The code cannot know who runs a copy of it. The name, a contact
  address and the country whose law governs are read from the environment at build time
  (`NEXT_PUBLIC_OPERATOR_NAME`, `_CONTACT`, `_PLACE`). Left empty, the pages name no company,
  give "the operator who sent your invitation" as the contact, and print no governing-law
  clause. ✅ Since 14 December 2026 the name and the country are set on the deployment
  (§5). The contact address is not, so a request still goes to "the operator".
- ⚠️ **There is no way to delete an account from inside the exchange**, and the privacy notice
  says so. Removal is by the operator, by hand. The accounts file is append-only by design
  (note 51 §1.4), so an erasure is a change to that design and not a button.
- ⚠️ **These are plain-language terms written by the people who built the software.** They
  have not been read by a lawyer. Before the exchange takes paying customers they should be,
  where the operator trades.

## 3. The deployment

### 3.1 How a deploy goes now

`scripts/deploy.sh`, run from the repository on the development machine:

```bash
scripts/deploy.sh stage    # ship HEAD, build it on the server, run it on the staging ports
scripts/deploy.sh live     # swap the staged build into the live services
scripts/deploy.sh stop     # stop the staging copy
```

- **What is deployed is HEAD**, the commit that is checked out, never the working tree. `stage` refuses with uncommitted
  changes, and `live` refuses unless the staged build is HEAD. The live directory holds
  `.deployed-rev`, the commit it was built from.
- **`stage` builds beside the live copy**, in `/srv/olduvai-staging`, and runs it on
  `127.0.0.1:8081` (engine) and `127.0.0.1:3010` (web) with its own accounts in its own state
  directory. It never touches the live services or the live state. Reach it with
  `ssh -N -L 3010:127.0.0.1:3010 olduvai` and open `http://127.0.0.1:3010`. The staging copy
  runs as two transient systemd units, `olduvai-staging-engine` and `olduvai-staging-web`.
- **`live` stops the two services, copies the staged build over `/srv/olduvai`, and starts
  them.** It refuses a staged build that changed on disk since it was built. It then waits
  for the engine and two web addresses to answer, and if they do not it puts the previous
  copy back. The previous live directory is kept at `/srv/olduvai.prev`.

*Why staging is on the server:* the development machine could not finish a build in half an
hour on the day this was written. The server builds the engine in about a minute and the web
app in under two. Building where it runs also means the thing tested is the thing swapped
in, not a second build of the same commit.

⚠️ **The engine is built in the staging directory**, so its two compiled-in default paths name
that directory. Both are set explicitly in the live service's environment (§3.2).

### 3.2 What was set on the server, once

Recorded here because none of it is in this repository (note 36 §6.2 lost a day to that).

- ⚠️ **The engine's account and search settings were already there, and I did not put them
  there.** `/etc/systemd/system/olduvai-server.service.d/search.conf` appeared at 17:51 UTC
  (Coordinated Universal Time, as every time in this note) on the day of this work, a minute after my first look at the server. It sets
  `OLDUVAI_PUBLIC_ORIGIN=https://exchange.groupbench.com`, `OLDUVAI_REPO_DIR=/srv/olduvai`,
  `OLDUVAI_SEARCH_DIR=/var/lib/olduvai/search`,
  `OLDUVAI_LITERATURE_DIR=/var/lib/olduvai/literature` and
  `OLDUVAI_FOLLY_CMD=/usr/local/bin/folly`, which is what note 51 §5 asks for. Someone else,
  a person or another session, was preparing this deployment at the same time. I wrote a
  file of my own with the same values, found this one, and removed mine.
  `OLDUVAI_STATE_DIR=/var/lib/olduvai` was set earlier (note 47 §5).
- `web/.env.production.local`: `OLDUVAI_INVITE` and `OLDUVAI_ALLOW_LOCAL_SESSIONS` removed.
  Nothing reads them since accounts (note 51 §5). A copy of the file as it was is at
  `/root/olduvai-web-env.bak-20261213`, readable by root alone.
- `/etc/caddy/Caddyfile`, the `exchange.groupbench.com` block: `Strict-Transport-Security`,
  `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin` and
  `X-Frame-Options: SAMEORIGIN`. The configuration was validated before the reload, and the
  file as it was is beside it as `Caddyfile.bak-20261213`. The other sites in that file were
  not edited and answered afterwards.

### 3.3 The old records

*"Ignore the old records, they can be wiped out."* There was nothing on disk to wipe:
`/var/lib/olduvai` was empty. The deployment that ran `main` kept its observations in memory
(note 36 §1.2) and nobody had recorded a foreman step or a payment on it. Stopping the old
engine is what removed them.

### 3.4 ⚠️ The first live deploy went out broken

At 20:12 UTC the staged build was copied over the live directory and the services started.
The engine answered. **Every page of the web app answered 404, and `/` answered 500, for
about eight minutes**, until the web app was rebuilt in place at 20:21.

*What happened:* earlier that evening I had run a development server in the staging
directory, and later stopped the staging web server several times by killing the process
that held its port. That process's workers were not its children by then, and they lived on.
Two minutes after the final staged build finished, one of the development workers rewrote
that build's list of pages as a development list, with six entries. The staging server had
the right list in memory and kept passing its tests. The copy on disk was the wrong one, and
the copy on disk is what went live.

*Why the checks did not catch it:* I tested the staging copy through its running server. I
did not test the files that were about to be copied, and the script reported `web 500` and
went on to say the services were active.

*What changed* (`scripts/deploy-remote.sh`):

- Staging runs as systemd units, so stopping it ends every process it started.
- A stamp of the build is taken when it is built, and `live` refuses a build that no longer
  matches it.
- After the swap, `live` waits for `/health`, `/terms` and `/api/health` to answer 200. If
  they do not, it puts the previous copy back and says so.

⚠️ **I also stopped my own cleanup half-way.** The command that removed the leftover workers
matched its own shell by name and ended the session before the rebuild ran. The rebuild was
run again by hand. Nobody else's process was stopped: the pattern named the staging directory.

### 3.5 The operator account

✅ **Made on 14 December 2026**, with one shared account for testers, on the owner's
instruction. Until then there was none, deliberately: an operator is made by opening the
first-run link, and whoever opens it chooses the name and the password, so making it on
someone's behalf means knowing their password.

How the two were made, so that the passwords were seen by nobody on the way:

- A script run on the server took the first-run link from the engine's log, generated two
  passwords, and accepted the link as the operator. As that operator it made one invitation
  for a participant and accepted it as the testers' account. It then signed both sessions out.
- The passwords went to one file that root alone reads, and from there to the owner's
  machine. They were not printed, and they are not in this repository or in any log.
- ⚠️ **The operator's password was chosen by a script, so it should be changed** by the person
  it belongs to, under their name at the top right. The first-run link is spent, and the
  engine prints no new one while an operator exists.
- ⚠️ **A shared account is one password that several people know.** Any of them can change it
  and lock the others out; the operator's People page makes a link that sets a new one. What
  one tester does on the exchange cannot be told from what another does. It is a participant,
  so it cannot invite anyone or see the People page.

What follows is how an operator is made when there is none, on a fresh deployment.

The engine prints the link when it starts while no operator exists (note 51 §1.3). ⚠️ The
link is a credential until it is used. It is in the service's log on the server, which root
alone reads, and it is not written in this note or anywhere else. Each restart without an
operator prints a new one and the earlier ones stop working. To open the current one from
the development machine, in PowerShell:

```powershell
Start-Process (ssh olduvai "journalctl -u olduvai-server --no-pager | grep -o 'https://[^ ]*join#[A-Za-z0-9_-]*' | tail -1")
```

### 3.6 ⚠️ Payments are built and switched off: the gateway's credentials are missing

Asked on 17 December 2026 why payments were not activated. Measured on the live site, signed
in as the testers' account:

| Asked | Answer |
|---|---|
| The finance tool's setup | 200 |
| A sample sale settled (10 t of maize at 250) | 200: total 2500.00 USD, collectable, with a receipt |
| Whether a payment can be taken | `ledger: true`, `gateway: false`, missing `PAYNOW_INTEGRATION_ID` and `PAYNOW_INTEGRATION_KEY` |
| The gateway's callback address, with no session and a made-up status | 503 `no_payment_gateway`: reached, not refused as signed out |
| The payment ledger | 0 entries, chain intact |

So everything is in place except the two values that say whose Paynow account receives the
money. `/etc/olduvai/paynow.env` was made on 11 December with comments in it and no value;
the engine's unit already carries the result address, the return address and the currency.
Nothing in the accounts work or the deployment turned payments off: they have never been on.

⚠️ **The two values cannot be made here.** They come from a Paynow merchant account: Paynow
issues an integration ID and key to a registered merchant, per integration, and decides
whether that integration is in test or live mode. `sh scripts/paynow.sh set` asks for them at
the keyboard and puts them on the server without passing them through a file, an argument
or this repository; it was tried against a trial file with made-up values. ⬜ Not tried: a
payment, in either mode. Nobody has collected money through this deployment.

⚠️ What a first real sale still meets (note 47 §6), none of it code that is missing:

- **Paynow pays the merchant, and has no payout interface.** The seller's share and the levy
  leave the merchant's account by a transfer made outside the exchange; the ledger records
  that it happened.
- **The levy tables are illustrative**, so no levy computed here is owed to anyone.
- **Holding a buyer's money before paying a seller** may need a licence where the exchange
  trades. That is a question for a lawyer.
- **The gateway collects one currency**, USD as configured.

## 4. What was checked

On the commit that is live, against a production build on the server's staging ports:

| Check | Result |
|---|---|
| Every page, empty, at 320, 390 and 768 px (33 pages each) | nothing out, nothing cut |
| The workbenches with content on them, at 390 px (27 page states) | nothing out, nothing cut |
| The same at 320 px | one fault, the papers chart 47 px too wide; fixed, and clean when run again |
| The rails, the account menu and the search box by touch, at 390 px | 6 of 6 |
| The top bar's three controls at 768, 1024 and 1440 px | do not overlap |
| An invitation made and accepted on a phone, with the terms opened in between | 6 of 6 |
| Signed out, and with a made-up cookie: the assistant, the two journey probes | 401 each |
| Web tests | 728 pass |
| Lint, and the production build | clean |

On the live site, from outside the server:

- every public page answers 200 and fits a 390 px screen;
- signed out, `/api/position` and `/api/assistant/ask` answer 401;
- the old way in, an email with no password, is refused;
- ports 3000, 8080, 8081, 3010 and 11434 do not answer from the internet.

⚠️ **Not checked:**

- **The pages behind the sign-in, on the live site.** Since 14 December 2026 both accounts
  have signed in there through the proxy: the session cookie is `HttpOnly`, `Secure` and
  `SameSite=Lax`, the dashboard and the position answer 200, the list of people answers 200
  to the operator and 403 to the testers' account, a wrong password is refused, and signing
  out closes the session. Each page with content on it was tested on the staging copy only.
- **A real phone.** Every check ran in a desktop browser engine set to a phone's size and
  touch. iOS Safari's own behaviour, the zoom on focus in particular, was written for and
  not observed.
- **Landscape**, and any width between the three tested.
- **The Rust code did not change** in this work, so its tests were not run again. They last
  ran on the code that is live (note 51 §4: 329 pass).
- **Payments on the live site.** Paynow's settings were not touched and no payment was tried.

## 5. Open

- ✅ **The operator account** and one shared account for testers exist since 14 December 2026
  (§3.5). ⬜ The operator's password is the one a script chose; it is theirs to change.
- ✅ **The operator is named**: the name and the country are set in
  `/srv/olduvai/web/.env.production.local` since 14 December 2026, so the terms and the
  privacy notice name the company and the terms carry the governing-law clause (§2.2).
- ⬜ **Payments: the Paynow integration ID and key** are not on the server, so an invoice is
  settled and cannot be collected (§3.6). `sh scripts/paynow.sh set` puts them there.
- ✅ **A contact address and a legal notice**, since 17 December 2026. The owner named the
  company's site as the source. Its legal page gives the company's contact address, which is
  now `NEXT_PUBLIC_OPERATOR_CONTACT`; the company's name links to the site
  (`NEXT_PUBLIC_OPERATOR_URL`); and every public page and form links to that legal page as
  "Legal notice (Impressum)" (`NEXT_PUBLIC_OPERATOR_NOTICE`). ⚠️ Linked, not copied: the
  postal address, the representative and the register entry stay on the page the company
  keeps. ⬜ Whether a link to a notice on the company's other site is enough for this one is
  for the lawyer who reads the terms.
- ⬜ **A lawyer's reading of the terms** before paying customers (§2.2).
- ⬜ **Deleting an account** is not built, and the privacy notice says so (§2.2).
- ⬜ **Rotate the gateway header value** that was committed (note 49 §2). Still the urgent one.
- ⬜ **Three settings on the deployment are read by nothing**: `OPENAI_API_KEY`,
  `OPENWEATHERMAP_API_KEY` and `NEXT_PUBLIC_CESIUM_TOKEN` (§2.1). A key nothing uses is only
  something to leak; they can come out of the web app's environment file.
- ⬜ **The web app listens on every interface** (`next start` on `0.0.0.0:3000`). The
  firewall keeps the port closed from outside, as measured above, and the proxy is the only
  way in. Binding it to loopback is a change to the service's unit file.
- ⬜ **`/srv/olduvai.prev` is now the deployment that ran `main`**, and
  `/srv/olduvai.prev-20261211` is the one before. The next deploy overwrites the first.
- ⬜ **Merge to `main`.** The deployment now runs `sighthound-carry-over`, and `main` is
  behind it.
