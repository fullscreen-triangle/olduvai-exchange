//! Accounts: who a bearer token is, checked.
//!
//! # What changed, and what it closes
//!
//! `participant.rs` took any string in `Authorization: Bearer …` as a participant, and
//! `notes/36` §1.1 said what that meant: nothing was verified, and a new session was a new
//! participant (`notes/47` §2). This module is the verification. A person has an **account**
//! (an email, a name, a role and a password verifier). Signing in opens a **session**, whose
//! token is the bearer. [`gate`] resolves that token on every request and replaces it with
//! the account's id before any route runs, so [`Participant::from_headers`] reads a stable
//! key that follows a person from one session to the next. No route changed.
//!
//! # ⭐ By invitation
//!
//! There is no public registration. An **operator** makes an invitation; the invitation is a
//! link; whoever opens the link chooses a password and the account exists. The first operator
//! is made the same way: while no operator account exists, the server mints one operator
//! invitation at start and writes its link to the log ([`AccountsState::first_run`]).
//!
//! ⚠️ **An email here is a sign-in name, not a verified address.** Nothing sends mail. What an
//! invitation proves is that its holder was given the link by an operator, or by someone the
//! operator gave it to. An operator who needs to know the person should hand the link over a
//! channel that says who is on the other end.
//!
//! # What is stored, and what never is
//!
//! With `OLDUVAI_STATE_DIR` set, every change is one JSON line appended to
//! `<dir>/accounts/events.jsonl` **before** it is applied in memory, and the file is replayed
//! on start, as `record.rs` does for the foreman record. Without the variable the accounts
//! live as long as the process and [`AccountsState::durable`] says so.
//!
//! | Kept | As |
//! |---|---|
//! | a password | an Argon2id verifier with its own salt |
//! | a session token | its SHA-256 |
//! | an invitation token | its SHA-256 |
//!
//! A token is 32 bytes from the operating system, so its digest cannot be searched for the
//! token, and a reader of the file can neither sign in nor accept an invitation with it.
//! ⚠️ The file does hold every account's email and password verifier: it is the one file on
//! the server that must be readable by the service account alone, and it is created `0600`.
//!
//! # ⚠️ What an account is not
//!
//! It is not a ledger identity in the sense of `notes/30` §7 step 5: there is no ledger yet,
//! and nothing here signs a record. It says that the same person is asking again. Everything
//! a participant enters is still `asserted`.
//!
//! [`Participant::from_headers`]: crate::participant::Participant::from_headers

use std::collections::{BTreeMap, HashMap};
use std::io::Write as _;
use std::path::PathBuf;
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{SystemTime, UNIX_EPOCH};

use argon2::password_hash::{PasswordHash, PasswordHasher, PasswordVerifier, SaltString};
use argon2::Argon2;
use axum::{
    extract::{Path, Request, State},
    http::{header::AUTHORIZATION, HeaderMap, HeaderValue, StatusCode},
    middleware::Next,
    response::{IntoResponse, Response},
    routing::{get, post},
    Json, Router,
};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

type Failure = (StatusCode, Json<Value>);

/// How long a session lasts. ⚠️ Authored: two weeks is long enough that a grower who opens
/// the exchange twice a week is not asked for a password each time, and short enough that a
/// forgotten browser stops being a way in.
pub const SESSION_TTL_S: u64 = 14 * 24 * 3600;

/// How long an invitation stands when the operator does not say. ⚠️ Authored.
pub const INVITE_TTL_S: u64 = 7 * 24 * 3600;
const INVITE_TTL_MIN_S: u64 = 3600;
const INVITE_TTL_MAX_S: u64 = 30 * 24 * 3600;

/// ⚠️ Authored. Length is the only rule: a rule about character classes is satisfied by
/// `Password1!` and refuses a long phrase.
pub const PASSWORD_MIN: usize = 10;
const PASSWORD_MAX: usize = 200;
const NAME_MAX: usize = 80;
const NOTE_MAX: usize = 200;

/// Wrong passwords in a row before an email is refused for [`LOCK_S`]. ⚠️ Authored.
const MAX_FAILURES: u32 = 8;
const LOCK_S: u64 = 15 * 60;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Role {
    /// Uses the exchange.
    Participant,
    /// Also invites people and disables accounts. Sees nobody's records.
    Operator,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Account {
    pub id: String,
    pub email: String,
    pub name: String,
    pub role: Role,
    pub created_at: u64,
    pub disabled: bool,
    hash: String,
}

impl Account {
    fn view(&self) -> Value {
        json!({
            "id": self.id,
            "email": self.email,
            "name": self.name,
            "role": self.role,
            "created_at": self.created_at,
            "disabled": self.disabled,
        })
    }
}

#[derive(Clone, Debug)]
struct Invite {
    id: String,
    role: Role,
    email: Option<String>,
    note: String,
    by: String,
    created_at: u64,
    expires_at: u64,
    used_by: Option<String>,
    revoked: bool,
}

impl Invite {
    fn status(&self, now: u64) -> &'static str {
        if self.used_by.is_some() {
            "used"
        } else if self.revoked {
            "revoked"
        } else if now >= self.expires_at {
            "expired"
        } else {
            "pending"
        }
    }
}

#[derive(Clone, Debug)]
struct Session {
    account: String,
    expires_at: u64,
}

/// One line of the file. ⚠️ A line is never edited or removed; a change is a later line.
#[derive(Debug, Serialize, Deserialize)]
#[serde(tag = "e", rename_all = "snake_case")]
enum Event {
    Account {
        id: String,
        email: String,
        name: String,
        role: Role,
        hash: String,
        at: u64,
    },
    Password {
        id: String,
        hash: String,
        at: u64,
    },
    Disabled {
        id: String,
        disabled: bool,
        at: u64,
    },
    Invite {
        id: String,
        digest: String,
        role: Role,
        email: Option<String>,
        note: String,
        by: String,
        at: u64,
        expires: u64,
    },
    InviteUsed {
        id: String,
        account: String,
        at: u64,
    },
    InviteRevoked {
        id: String,
        at: u64,
    },
    Session {
        digest: String,
        account: String,
        at: u64,
        expires: u64,
    },
    SessionEnded {
        digest: String,
        at: u64,
    },
    /// A link that lets its holder choose a new password for one account.
    Reset {
        digest: String,
        account: String,
        by: String,
        at: u64,
        expires: u64,
    },
    ResetUsed {
        digest: String,
        at: u64,
    },
}

/// A password-reset link, by the digest of its token.
#[derive(Clone, Debug)]
struct Reset {
    account: String,
    expires_at: u64,
    used: bool,
}

/// How long a reset link stands. ⚠️ Authored: a day is long enough to reach someone and
/// short enough that a link left in a message thread stops working.
pub const RESET_TTL_S: u64 = 24 * 3600;

#[derive(Default)]
struct Book {
    accounts: BTreeMap<String, Account>,
    by_email: BTreeMap<String, String>,
    invites: BTreeMap<String, Invite>,
    invite_by_digest: HashMap<String, String>,
    sessions: HashMap<String, Session>,
    resets: HashMap<String, Reset>,
}

impl Book {
    fn apply(&mut self, ev: &Event) {
        match ev {
            Event::Account {
                id,
                email,
                name,
                role,
                hash,
                at,
            } => {
                self.by_email.insert(email.clone(), id.clone());
                self.accounts.insert(
                    id.clone(),
                    Account {
                        id: id.clone(),
                        email: email.clone(),
                        name: name.clone(),
                        role: *role,
                        created_at: *at,
                        disabled: false,
                        hash: hash.clone(),
                    },
                );
            }
            Event::Password { id, hash, .. } => {
                if let Some(a) = self.accounts.get_mut(id) {
                    a.hash = hash.clone();
                }
                // ⭐ A changed password ends every session of the account. Whoever changed
                // it is signed in again by the caller; whoever else held a session is not.
                self.sessions.retain(|_, s| &s.account != id);
            }
            Event::Disabled { id, disabled, .. } => {
                if let Some(a) = self.accounts.get_mut(id) {
                    a.disabled = *disabled;
                }
                if *disabled {
                    self.sessions.retain(|_, s| &s.account != id);
                }
            }
            Event::Invite {
                id,
                digest,
                role,
                email,
                note,
                by,
                at,
                expires,
            } => {
                self.invite_by_digest.insert(digest.clone(), id.clone());
                self.invites.insert(
                    id.clone(),
                    Invite {
                        id: id.clone(),
                        role: *role,
                        email: email.clone(),
                        note: note.clone(),
                        by: by.clone(),
                        created_at: *at,
                        expires_at: *expires,
                        used_by: None,
                        revoked: false,
                    },
                );
            }
            Event::InviteUsed { id, account, .. } => {
                if let Some(i) = self.invites.get_mut(id) {
                    i.used_by = Some(account.clone());
                }
            }
            Event::InviteRevoked { id, .. } => {
                if let Some(i) = self.invites.get_mut(id) {
                    i.revoked = true;
                }
            }
            Event::Session {
                digest,
                account,
                expires,
                ..
            } => {
                self.sessions.insert(
                    digest.clone(),
                    Session {
                        account: account.clone(),
                        expires_at: *expires,
                    },
                );
            }
            Event::SessionEnded { digest, .. } => {
                self.sessions.remove(digest);
            }
            Event::Reset {
                digest,
                account,
                expires,
                ..
            } => {
                // ⭐ A new link for an account replaces any earlier one: the operator who
                // sends a second link means the first to stop working.
                self.resets.retain(|_, r| &r.account != account);
                self.resets.insert(
                    digest.clone(),
                    Reset {
                        account: account.clone(),
                        expires_at: *expires,
                        used: false,
                    },
                );
            }
            Event::ResetUsed { digest, .. } => {
                if let Some(r) = self.resets.get_mut(digest) {
                    r.used = true;
                }
            }
        }
    }

    fn has_operator(&self) -> bool {
        self.accounts
            .values()
            .any(|a| a.role == Role::Operator && !a.disabled)
    }

    fn invite_view(&self, i: &Invite, now: u64) -> Value {
        let email_of = |id: &String| self.accounts.get(id).map(|a| a.email.clone());
        json!({
            "id": i.id,
            "role": i.role,
            "email": i.email,
            "note": i.note,
            "created_at": i.created_at,
            "expires_at": i.expires_at,
            "status": i.status(now),
            "created_by": email_of(&i.by),
            "used_by": i.used_by.as_ref().and_then(email_of),
        })
    }
}

#[derive(Clone)]
pub struct AccountsState {
    inner: Arc<Inner>,
}

struct Inner {
    file: Option<PathBuf>,
    book: Mutex<Book>,
    failures: Mutex<HashMap<String, (u32, u64)>>,
}

/// Why an account operation was refused. The words are the ones a person is shown.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Refusal {
    /// The request itself is malformed; the sentence says which field.
    Invalid(String),
    /// Wrong email or password. ⚠️ One message for both, so the answer does not say which
    /// emails have accounts.
    WrongCredentials,
    /// Too many wrong passwords; refused until the given time.
    Locked(u64),
    /// The invitation is unknown, used, revoked or expired; the word says which.
    InviteNot(&'static str),
    /// The email already has an account.
    EmailTaken,
    /// Not an operator, or acting on something an operator may not.
    Forbidden(String),
    NotFound,
    /// The change could not be written, so it was not made.
    Storage(String),
}

impl Refusal {
    fn response(&self) -> Failure {
        let (status, reason, detail) = match self {
            Refusal::Invalid(s) => (StatusCode::BAD_REQUEST, "invalid_request", s.clone()),
            Refusal::WrongCredentials => (
                StatusCode::UNAUTHORIZED,
                "wrong_credentials",
                "That email and password do not match an account.".to_string(),
            ),
            Refusal::Locked(until) => (
                StatusCode::TOO_MANY_REQUESTS,
                "locked",
                format!(
                    "Too many wrong passwords for this email. Try again in {} minutes.",
                    (until.saturating_sub(now()) / 60).max(1)
                ),
            ),
            Refusal::InviteNot(why) => (
                StatusCode::GONE,
                "invite_not_valid",
                match *why {
                    "used" => "This invitation has already been used. Sign in with the account it made, or ask for a new one.",
                    "revoked" => "This invitation was withdrawn. Ask whoever sent it for a new one.",
                    "expired" => "This invitation has expired. Ask whoever sent it for a new one.",
                    "other_email" => "This invitation was made for a different email address.",
                    _ => "This invitation link is not one this exchange issued. Check that the whole link was copied.",
                }
                .to_string(),
            ),
            Refusal::EmailTaken => (
                StatusCode::CONFLICT,
                "email_taken",
                "An account with this email already exists. Sign in instead.".to_string(),
            ),
            Refusal::Forbidden(s) => (StatusCode::FORBIDDEN, "forbidden", s.clone()),
            Refusal::NotFound => (
                StatusCode::NOT_FOUND,
                "not_found",
                "No such account or invitation.".to_string(),
            ),
            Refusal::Storage(s) => (
                StatusCode::INTERNAL_SERVER_ERROR,
                "storage",
                format!("The change could not be written, so it was not made: {s}"),
            ),
        };
        (status, Json(json!({ "reason": reason, "detail": detail })))
    }
}

pub fn now() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

/// 32 bytes from the operating system, as hex. ⚠️ A failure here is a failure to make a
/// secret, and there is no weaker source to fall back on.
fn secret() -> String {
    let mut bytes = [0u8; 32];
    getrandom::fill(&mut bytes).expect("the operating system's random source");
    use std::fmt::Write as _;
    bytes.iter().fold(String::with_capacity(64), |mut hex, b| {
        let _ = write!(hex, "{b:02x}");
        hex
    })
}

fn short_id(prefix: &str) -> String {
    format!("{prefix}_{}", &secret()[..24])
}

fn digest(token: &str) -> String {
    crate::finance::sha256(token.as_bytes())
}

fn hash_password(password: &str) -> Result<String, Refusal> {
    let mut salt = [0u8; 16];
    getrandom::fill(&mut salt).expect("the operating system's random source");
    let salt = SaltString::encode_b64(&salt).map_err(|e| Refusal::Storage(e.to_string()))?;
    Argon2::default()
        .hash_password(password.as_bytes(), &salt)
        .map(|h| h.to_string())
        .map_err(|e| Refusal::Storage(e.to_string()))
}

fn verify_password(password: &str, hash: &str) -> bool {
    PasswordHash::new(hash)
        .map(|parsed| {
            Argon2::default()
                .verify_password(password.as_bytes(), &parsed)
                .is_ok()
        })
        .unwrap_or(false)
}

/// A verifier for no password anyone has, checked when the email has no account so that
/// "no such email" takes as long as "wrong password".
fn decoy() -> &'static str {
    static DECOY: OnceLock<String> = OnceLock::new();
    DECOY.get_or_init(|| hash_password(&secret()).unwrap_or_default())
}

/// An email as it is stored and compared: trimmed and lower-cased.
pub fn clean_email(raw: &str) -> Result<String, Refusal> {
    let e = raw.trim().to_lowercase();
    let ok = e.len() <= 254
        && e.split('@').count() == 2
        && e.split('@').all(|part| !part.is_empty())
        && !e.chars().any(|c| c.is_whitespace() || c.is_control());
    if ok {
        Ok(e)
    } else {
        Err(Refusal::Invalid(
            "Give an email address, like name@example.org.".into(),
        ))
    }
}

fn clean_name(raw: &str) -> Result<String, Refusal> {
    let n = raw.trim();
    if n.is_empty() || n.chars().count() > NAME_MAX || n.chars().any(|c| c.is_control()) {
        return Err(Refusal::Invalid(format!(
            "Give the name you want shown, up to {NAME_MAX} characters."
        )));
    }
    Ok(n.to_string())
}

fn check_password(password: &str, email: &str) -> Result<(), Refusal> {
    let n = password.chars().count();
    if n < PASSWORD_MIN {
        return Err(Refusal::Invalid(format!(
            "Choose a password of at least {PASSWORD_MIN} characters. A few words you will remember are better than one clever one."
        )));
    }
    if n > PASSWORD_MAX {
        return Err(Refusal::Invalid(format!(
            "Choose a password of at most {PASSWORD_MAX} characters."
        )));
    }
    if password.trim().to_lowercase() == email {
        return Err(Refusal::Invalid(
            "The password must not be the email address.".into(),
        ));
    }
    Ok(())
}

impl AccountsState {
    /// Durable under `OLDUVAI_STATE_DIR/accounts` when the variable is set.
    ///
    /// ⚠️ Panics when the file exists and cannot be read as accounts. A server that started
    /// with half its accounts would refuse people who have one and could mint a first-run
    /// operator link while an operator exists; stopping is the smaller harm.
    pub fn from_env() -> Self {
        let file = std::env::var_os("OLDUVAI_STATE_DIR")
            .map(|d| PathBuf::from(d).join("accounts").join("events.jsonl"));
        AccountsState::open(file).unwrap_or_else(|e| panic!("accounts: {e}"))
    }

    /// In memory only. For tests, and for a server started without a state directory.
    pub fn ephemeral() -> Self {
        AccountsState::open(None).expect("an empty book opens")
    }

    pub fn open(file: Option<PathBuf>) -> Result<Self, String> {
        let mut book = Book::default();
        if let Some(path) = &file {
            if path.exists() {
                let text = std::fs::read_to_string(path)
                    .map_err(|e| format!("{}: {e}", path.display()))?;
                let lines: Vec<&str> = text.lines().filter(|l| !l.trim().is_empty()).collect();
                for (n, line) in lines.iter().enumerate() {
                    match serde_json::from_str::<Event>(line) {
                        Ok(ev) => book.apply(&ev),
                        // ⚠️ A last line cut short is a write the process did not finish, and
                        // the change it described was never acknowledged to anyone. Any other
                        // unreadable line is damage, and is not skipped.
                        Err(_) if n + 1 == lines.len() && !text.ends_with('\n') => {
                            tracing::warn!(
                                "accounts: the last line of {} was cut short and is ignored",
                                path.display()
                            );
                        }
                        Err(e) => {
                            return Err(format!(
                                "{} line {}: {e}. The file is not repaired automatically.",
                                path.display(),
                                n + 1
                            ))
                        }
                    }
                }
            }
        }
        Ok(AccountsState {
            inner: Arc::new(Inner {
                file,
                book: Mutex::new(book),
                failures: Mutex::new(HashMap::new()),
            }),
        })
    }

    pub fn durable(&self) -> bool {
        self.inner.file.is_some()
    }

    /// Write, then apply. ⚠️ In that order: a change that is in memory and not on disk is one
    /// a restart silently undoes.
    fn commit(&self, book: &mut Book, ev: Event) -> Result<(), Refusal> {
        if let Some(path) = &self.inner.file {
            let line = serde_json::to_string(&ev).map_err(|e| Refusal::Storage(e.to_string()))?;
            let write = || -> std::io::Result<()> {
                if let Some(dir) = path.parent() {
                    std::fs::create_dir_all(dir)?;
                }
                let mut opts = std::fs::OpenOptions::new();
                opts.create(true).append(true);
                #[cfg(unix)]
                {
                    use std::os::unix::fs::OpenOptionsExt as _;
                    opts.mode(0o600);
                }
                let mut f = opts.open(path)?;
                f.write_all(line.as_bytes())?;
                f.write_all(b"\n")?;
                f.sync_data()
            };
            write().map_err(|e| Refusal::Storage(e.to_string()))?;
        }
        book.apply(&ev);
        Ok(())
    }

    fn book(&self) -> std::sync::MutexGuard<'_, Book> {
        self.inner.book.lock().expect("accounts lock")
    }

    /// The link token of an operator invitation, when no operator account exists.
    ///
    /// ⭐ This is how the first operator is made, and the only way an operator is made
    /// without another operator. It is minted at start and **not written to the file**, so a
    /// restart replaces it and an old log line stops being a way in. Once an operator exists
    /// this returns `None` for good.
    pub fn first_run(&self, now: u64) -> Option<String> {
        let mut book = self.book();
        if book.has_operator() {
            return None;
        }
        let token = secret();
        let id = short_id("inv");
        book.apply(&Event::Invite {
            id,
            digest: digest(&token),
            role: Role::Operator,
            email: None,
            note: "first run".into(),
            by: "first-run".into(),
            at: now,
            expires: now + INVITE_TTL_MAX_S,
        });
        Some(token)
    }

    /// Make an invitation. Returns its token **once**; only the digest is kept.
    pub fn invite(
        &self,
        by: &Account,
        role: Role,
        email: Option<&str>,
        note: &str,
        ttl_s: Option<u64>,
        now: u64,
    ) -> Result<(String, Value), Refusal> {
        if by.role != Role::Operator {
            return Err(Refusal::Forbidden(
                "Only an operator invites people.".into(),
            ));
        }
        let email = match email.map(str::trim).filter(|e| !e.is_empty()) {
            Some(e) => Some(clean_email(e)?),
            None => None,
        };
        let note = note.trim();
        if note.chars().count() > NOTE_MAX {
            return Err(Refusal::Invalid(format!(
                "Keep the note to {NOTE_MAX} characters."
            )));
        }
        let ttl = ttl_s.unwrap_or(INVITE_TTL_S);
        if !(INVITE_TTL_MIN_S..=INVITE_TTL_MAX_S).contains(&ttl) {
            return Err(Refusal::Invalid(
                "An invitation stands for between one hour and thirty days.".into(),
            ));
        }
        let mut book = self.book();
        if let Some(e) = &email {
            if book.by_email.contains_key(e) {
                return Err(Refusal::EmailTaken);
            }
        }
        let token = secret();
        let id = short_id("inv");
        self.commit(
            &mut book,
            Event::Invite {
                id: id.clone(),
                digest: digest(&token),
                role,
                email,
                note: note.to_string(),
                by: by.id.clone(),
                at: now,
                expires: now + ttl,
            },
        )?;
        let view = book.invite_view(&book.invites[&id], now);
        Ok((token, view))
    }

    fn pending(book: &Book, token: &str, now: u64) -> Result<Invite, Refusal> {
        let invite = book
            .invite_by_digest
            .get(&digest(token))
            .and_then(|id| book.invites.get(id))
            .ok_or(Refusal::InviteNot("unknown"))?;
        match invite.status(now) {
            "pending" => Ok(invite.clone()),
            "used" => Err(Refusal::InviteNot("used")),
            "revoked" => Err(Refusal::InviteNot("revoked")),
            _ => Err(Refusal::InviteNot("expired")),
        }
    }

    /// What a link offers, for the page that opens it: an invitation to make an account, or
    /// a new password for one that exists.
    pub fn inspect(&self, token: &str, now: u64) -> Result<Value, Refusal> {
        let book = self.book();
        // ⚠️ A token that is a reset link is answered as one, whatever its state: an expired
        // or used reset link falling through to the invitations would be called "not a link
        // this exchange issued", which is untrue and sends the person looking for a typo.
        if book.resets.contains_key(&digest(token)) {
            let (reset, account) = Self::standing_reset(&book, token, now)?;
            return Ok(json!({
                "kind": "reset",
                "email": account.email,
                "name": account.name,
                "expires_at": reset.expires_at,
            }));
        }
        let i = Self::pending(&book, token, now)?;
        Ok(
            json!({ "kind": "invitation", "role": i.role, "email": i.email, "expires_at": i.expires_at }),
        )
    }

    fn standing_reset(book: &Book, token: &str, now: u64) -> Result<(Reset, Account), Refusal> {
        let reset = book
            .resets
            .get(&digest(token))
            .ok_or(Refusal::InviteNot("unknown"))?;
        if reset.used {
            return Err(Refusal::InviteNot("used"));
        }
        if now >= reset.expires_at {
            return Err(Refusal::InviteNot("expired"));
        }
        let account = book
            .accounts
            .get(&reset.account)
            .filter(|a| !a.disabled)
            .ok_or(Refusal::InviteNot("revoked"))?;
        Ok((reset.clone(), account.clone()))
    }

    /// Make a link that lets its holder choose a new password for `id`. Returns the token
    /// **once**, as an invitation's is.
    ///
    /// ⭐ This is how a forgotten password is recovered: nothing sends mail, so there is no
    /// "email me a link". An operator makes the link and hands it to the person, over a
    /// channel that says who is on the other end. ⚠️ The operator never learns or sets the
    /// password; the link's holder chooses it.
    pub fn reset_link(&self, by: &Account, id: &str, now: u64) -> Result<(String, u64), Refusal> {
        Self::operator(by)?;
        let mut book = self.book();
        let account = book.accounts.get(id).ok_or(Refusal::NotFound)?;
        if account.disabled {
            return Err(Refusal::Forbidden(
                "This account is disabled. Restore it before sending a new password link.".into(),
            ));
        }
        let token = secret();
        let expires = now + RESET_TTL_S;
        self.commit(
            &mut book,
            Event::Reset {
                digest: digest(&token),
                account: id.to_string(),
                by: by.id.clone(),
                at: now,
                expires,
            },
        )?;
        Ok((token, expires))
    }

    /// Use a reset link: the account has the new password, every session of it ends, and a
    /// new one opens for whoever held the link.
    pub fn reset_password(
        &self,
        token: &str,
        password: &str,
        now: u64,
    ) -> Result<(Account, String), Refusal> {
        let account = {
            let book = self.book();
            Self::standing_reset(&book, token, now)?.1
        };
        check_password(password, &account.email)?;
        let hash = hash_password(password)?;
        let mut book = self.book();
        // Checked again under the lock that spends it.
        Self::standing_reset(&book, token, now)?;
        self.commit(
            &mut book,
            Event::ResetUsed {
                digest: digest(token),
                at: now,
            },
        )?;
        self.commit(
            &mut book,
            Event::Password {
                id: account.id.clone(),
                hash,
                at: now,
            },
        )?;
        self.inner
            .failures
            .lock()
            .expect("failures lock")
            .remove(&account.email);
        let session = self.open_session(&mut book, &account.id, now)?;
        Ok((book.accounts[&account.id].clone(), session))
    }

    /// Accept an invitation: the account exists, the invitation is spent, a session is open.
    pub fn accept(
        &self,
        token: &str,
        email: &str,
        name: &str,
        password: &str,
        now: u64,
    ) -> Result<(Account, String), Refusal> {
        let email = clean_email(email)?;
        let name = clean_name(name)?;
        check_password(password, &email)?;
        // Checked before the slow hash, and again under the lock that spends it.
        {
            let book = self.book();
            let i = Self::pending(&book, token, now)?;
            if i.email.as_ref().is_some_and(|bound| bound != &email) {
                return Err(Refusal::InviteNot("other_email"));
            }
            if book.by_email.contains_key(&email) {
                return Err(Refusal::EmailTaken);
            }
        }
        let hash = hash_password(password)?;

        let mut book = self.book();
        let i = Self::pending(&book, token, now)?;
        if i.email.as_ref().is_some_and(|bound| bound != &email) {
            return Err(Refusal::InviteNot("other_email"));
        }
        if book.by_email.contains_key(&email) {
            return Err(Refusal::EmailTaken);
        }
        let id = short_id("acct");
        // ⚠️ The first-run invitation is in memory only, so its use is too: the account line
        // is what a restart needs, and an account with the operator role is what stops
        // `first_run` minting another.
        let durable_invite = i.by != "first-run";
        self.commit(
            &mut book,
            Event::Account {
                id: id.clone(),
                email,
                name,
                role: i.role,
                hash,
                at: now,
            },
        )?;
        let used = Event::InviteUsed {
            id: i.id.clone(),
            account: id.clone(),
            at: now,
        };
        if durable_invite {
            self.commit(&mut book, used)?;
        } else {
            book.apply(&used);
        }
        let session = self.open_session(&mut book, &id, now)?;
        Ok((book.accounts[&id].clone(), session))
    }

    fn open_session(&self, book: &mut Book, account: &str, now: u64) -> Result<String, Refusal> {
        let token = secret();
        self.commit(
            book,
            Event::Session {
                digest: digest(&token),
                account: account.to_string(),
                at: now,
                expires: now + SESSION_TTL_S,
            },
        )?;
        Ok(token)
    }

    pub fn sign_in(
        &self,
        email: &str,
        password: &str,
        now: u64,
    ) -> Result<(Account, String), Refusal> {
        let email = clean_email(email).map_err(|_| Refusal::WrongCredentials)?;
        {
            let failures = self.inner.failures.lock().expect("failures lock");
            if let Some((n, until)) = failures.get(&email) {
                if *n >= MAX_FAILURES && now < *until {
                    return Err(Refusal::Locked(*until));
                }
            }
        }
        let account = {
            let book = self.book();
            book.by_email
                .get(&email)
                .and_then(|id| book.accounts.get(id))
                .cloned()
        };
        let ok = match &account {
            Some(a) => verify_password(password, &a.hash) && !a.disabled,
            None => {
                verify_password(password, decoy());
                false
            }
        };
        if !ok {
            let mut failures = self.inner.failures.lock().expect("failures lock");
            // ⚠️ A bound on what an attacker can make the server remember.
            if failures.len() > 10_000 {
                failures.retain(|_, (_, until)| now < *until);
            }
            let entry = failures.entry(email).or_insert((0, 0));
            if now >= entry.1 && entry.0 >= MAX_FAILURES {
                *entry = (0, 0);
            }
            entry.0 += 1;
            entry.1 = now + LOCK_S;
            return Err(Refusal::WrongCredentials);
        }
        let account = account.expect("checked above");
        self.inner
            .failures
            .lock()
            .expect("failures lock")
            .remove(&account.email);
        let mut book = self.book();
        let token = self.open_session(&mut book, &account.id, now)?;
        Ok((account, token))
    }

    /// The account a session token belongs to, if the session stands.
    pub fn resolve(&self, token: &str, now: u64) -> Option<Account> {
        let book = self.book();
        let session = book.sessions.get(&digest(token))?;
        if now >= session.expires_at {
            return None;
        }
        book.accounts
            .get(&session.account)
            .filter(|a| !a.disabled)
            .cloned()
    }

    pub fn sign_out(&self, token: &str, now: u64) -> Result<(), Refusal> {
        let mut book = self.book();
        let d = digest(token);
        if book.sessions.contains_key(&d) {
            self.commit(&mut book, Event::SessionEnded { digest: d, at: now })?;
        }
        Ok(())
    }

    /// Change one's own password. Every session of the account ends and a new one opens.
    pub fn change_password(
        &self,
        account: &Account,
        current: &str,
        new: &str,
        now: u64,
    ) -> Result<String, Refusal> {
        if !verify_password(current, &account.hash) {
            return Err(Refusal::WrongCredentials);
        }
        check_password(new, &account.email)?;
        let hash = hash_password(new)?;
        let mut book = self.book();
        self.commit(
            &mut book,
            Event::Password {
                id: account.id.clone(),
                hash,
                at: now,
            },
        )?;
        self.open_session(&mut book, &account.id, now)
    }

    fn operator(by: &Account) -> Result<(), Refusal> {
        if by.role == Role::Operator {
            Ok(())
        } else {
            Err(Refusal::Forbidden("This is an operator's page.".into()))
        }
    }

    pub fn invites(&self, by: &Account, now: u64) -> Result<Vec<Value>, Refusal> {
        Self::operator(by)?;
        let book = self.book();
        let mut all: Vec<&Invite> = book
            .invites
            .values()
            .filter(|i| i.by != "first-run")
            .collect();
        all.sort_by(|a, b| b.created_at.cmp(&a.created_at).then(a.id.cmp(&b.id)));
        Ok(all.into_iter().map(|i| book.invite_view(i, now)).collect())
    }

    pub fn revoke(&self, by: &Account, id: &str, now: u64) -> Result<Value, Refusal> {
        Self::operator(by)?;
        let mut book = self.book();
        let invite = book.invites.get(id).cloned().ok_or(Refusal::NotFound)?;
        if invite.status(now) == "pending" {
            self.commit(
                &mut book,
                Event::InviteRevoked {
                    id: id.to_string(),
                    at: now,
                },
            )?;
        }
        Ok(book.invite_view(&book.invites[id], now))
    }

    pub fn accounts(&self, by: &Account) -> Result<Vec<Value>, Refusal> {
        Self::operator(by)?;
        let book = self.book();
        let mut all: Vec<&Account> = book.accounts.values().collect();
        all.sort_by(|a, b| a.created_at.cmp(&b.created_at).then(a.id.cmp(&b.id)));
        Ok(all.into_iter().map(Account::view).collect())
    }

    /// Disable or restore an account. ⚠️ An operator cannot disable their own, so acting
    /// never leaves the exchange without an operator who can undo it.
    pub fn set_disabled(
        &self,
        by: &Account,
        id: &str,
        disabled: bool,
        now: u64,
    ) -> Result<Value, Refusal> {
        Self::operator(by)?;
        if by.id == id {
            return Err(Refusal::Forbidden(
                "An operator cannot disable their own account; another operator can.".into(),
            ));
        }
        let mut book = self.book();
        if !book.accounts.contains_key(id) {
            return Err(Refusal::NotFound);
        }
        self.commit(
            &mut book,
            Event::Disabled {
                id: id.to_string(),
                disabled,
                at: now,
            },
        )?;
        Ok(book.accounts[id].view())
    }
}

// ---------------------------------------------------------------------------------------
// The gate
// ---------------------------------------------------------------------------------------

fn bearer(headers: &HeaderMap) -> Option<String> {
    let raw = headers.get(AUTHORIZATION)?.to_str().ok()?;
    let token = raw
        .strip_prefix("Bearer ")
        .or_else(|| raw.strip_prefix("bearer "))?
        .trim();
    (!token.is_empty()).then(|| token.to_string())
}

/// Paths that answer without a session. ⚠️ A short, closed list: a path is public because it
/// is named here, never because a route forgot to ask.
fn public(path: &str) -> bool {
    path == "/health"
        // Signed by the payment gateway and checked by its hash (`finance.rs`).
        || path == "/v1/finance/payments/result"
        // These read the bearer themselves, or need none.
        || path.starts_with("/v1/auth/")
        // What the BFF serves to a signed-out visitor (`pages/api/search/[...op].js`): which
        // scopes exist, the exchange's own published notes, and one probe of one public index.
        // None reads a participant. A literature *run* is not here, and needs a session.
        || path == "/v1/search/scopes"
        || path == "/v1/search/exchange"
        || path == "/v1/search/literature/probe"
}

/// Resolve the session on every request, and hand the routes an account id.
///
/// ⭐ This is the change `participant.rs` said would come: the routes still read
/// `Authorization: Bearer <key>`, and the key is now the id of a verified account instead of
/// whatever string the caller sent. A request with no session, an ended one, or one made up
/// by the caller is answered 401 here and reaches no route.
///
/// ⚠️ The header is **replaced**, never trusted. A caller who sends an account id as their
/// bearer is sending something that is not a session token, and gets the same 401.
pub async fn gate(State(accounts): State<AccountsState>, mut req: Request, next: Next) -> Response {
    if public(req.uri().path()) {
        return next.run(req).await;
    }
    let account = bearer(req.headers()).and_then(|t| accounts.resolve(&t, now()));
    let Some(account) = account else {
        return (
            StatusCode::UNAUTHORIZED,
            Json(json!({
                "reason": "unauthenticated",
                "detail": "Sign in to use the exchange. Accounts are by invitation.",
            })),
        )
            .into_response();
    };
    let value = HeaderValue::from_str(&format!("Bearer {}", account.id))
        .expect("an account id is hex and an underscore");
    req.headers_mut().insert(AUTHORIZATION, value);
    req.extensions_mut().insert(account);
    next.run(req).await
}

// ---------------------------------------------------------------------------------------
// Routes
// ---------------------------------------------------------------------------------------

pub fn router(state: AccountsState) -> Router {
    Router::new()
        .route("/v1/auth/signin", post(signin))
        .route("/v1/auth/signout", post(signout))
        .route("/v1/auth/me", get(me))
        .route("/v1/auth/password", post(password))
        .route("/v1/auth/invitation", post(invitation))
        .route("/v1/auth/accept", post(accept))
        .route("/v1/auth/invites", get(list_invites).post(create_invite))
        .route("/v1/auth/invites/:id/revoke", post(revoke_invite))
        .route("/v1/auth/accounts", get(list_accounts))
        .route("/v1/auth/accounts/:id/disabled", post(disable_account))
        .route("/v1/auth/accounts/:id/reset", post(reset_account))
        .route("/v1/auth/reset", post(reset))
        .with_state(state)
}

fn signed_in(state: &AccountsState, headers: &HeaderMap) -> Result<(Account, String), Failure> {
    let token = bearer(headers);
    token
        .as_deref()
        .and_then(|t| state.resolve(t, now()))
        .zip(token)
        .ok_or_else(|| {
            (
                StatusCode::UNAUTHORIZED,
                Json(json!({ "reason": "unauthenticated", "detail": "Not signed in." })),
            )
        })
}

fn session_view(account: &Account, token: &str, state: &AccountsState) -> Value {
    json!({
        "account": account.view(),
        "session": { "token": token, "max_age_s": SESSION_TTL_S },
        "durable": state.durable(),
    })
}

/// Password hashing is deliberately slow, so it runs off the async threads.
async fn blocking<T: Send + 'static>(
    f: impl FnOnce() -> Result<T, Refusal> + Send + 'static,
) -> Result<T, Failure> {
    tokio::task::spawn_blocking(f)
        .await
        .map_err(|e| Refusal::Storage(e.to_string()).response())?
        .map_err(|r| r.response())
}

#[derive(Deserialize)]
struct SignIn {
    email: String,
    password: String,
}

async fn signin(
    State(state): State<AccountsState>,
    Json(body): Json<SignIn>,
) -> Result<Json<Value>, Failure> {
    let s = state.clone();
    let (account, token) = blocking(move || s.sign_in(&body.email, &body.password, now())).await?;
    Ok(Json(session_view(&account, &token, &state)))
}

async fn signout(
    State(state): State<AccountsState>,
    headers: HeaderMap,
) -> Result<Json<Value>, Failure> {
    if let Some(token) = bearer(&headers) {
        state.sign_out(&token, now()).map_err(|r| r.response())?;
    }
    Ok(Json(json!({ "signed_out": true })))
}

async fn me(
    State(state): State<AccountsState>,
    headers: HeaderMap,
) -> Result<Json<Value>, Failure> {
    let (account, _) = signed_in(&state, &headers)?;
    Ok(Json(
        json!({ "account": account.view(), "durable": state.durable() }),
    ))
}

#[derive(Deserialize)]
struct ChangePassword {
    current: String,
    new: String,
}

async fn password(
    State(state): State<AccountsState>,
    headers: HeaderMap,
    Json(body): Json<ChangePassword>,
) -> Result<Json<Value>, Failure> {
    let (account, _) = signed_in(&state, &headers)?;
    let s = state.clone();
    let a = account.clone();
    let token = blocking(move || s.change_password(&a, &body.current, &body.new, now())).await?;
    Ok(Json(session_view(&account, &token, &state)))
}

#[derive(Deserialize)]
struct Token {
    token: String,
}

/// ⚠️ A POST with the token in the body, not a GET with it in the path: a path is written to
/// access logs, and an invitation in a log is an invitation for whoever reads the log.
async fn invitation(
    State(state): State<AccountsState>,
    Json(body): Json<Token>,
) -> Result<Json<Value>, Failure> {
    state
        .inspect(body.token.trim(), now())
        .map(Json)
        .map_err(|r| r.response())
}

#[derive(Deserialize)]
struct Accept {
    token: String,
    email: String,
    name: String,
    password: String,
}

async fn accept(
    State(state): State<AccountsState>,
    Json(body): Json<Accept>,
) -> Result<Json<Value>, Failure> {
    let s = state.clone();
    let (account, token) = blocking(move || {
        s.accept(
            body.token.trim(),
            &body.email,
            &body.name,
            &body.password,
            now(),
        )
    })
    .await?;
    Ok(Json(session_view(&account, &token, &state)))
}

#[derive(Deserialize)]
struct NewInvite {
    #[serde(default)]
    role: Option<Role>,
    #[serde(default)]
    email: Option<String>,
    #[serde(default)]
    note: String,
    #[serde(default)]
    ttl_hours: Option<u64>,
}

async fn create_invite(
    State(state): State<AccountsState>,
    headers: HeaderMap,
    Json(body): Json<NewInvite>,
) -> Result<Json<Value>, Failure> {
    let (by, _) = signed_in(&state, &headers)?;
    let (token, invite) = state
        .invite(
            &by,
            body.role.unwrap_or(Role::Participant),
            body.email.as_deref(),
            &body.note,
            body.ttl_hours.map(|h| h.saturating_mul(3600)),
            now(),
        )
        .map_err(|r| r.response())?;
    // ⭐ The token is in this answer and nowhere else, ever. Only its digest was kept.
    Ok(Json(json!({ "invite": invite, "token": token })))
}

async fn list_invites(
    State(state): State<AccountsState>,
    headers: HeaderMap,
) -> Result<Json<Value>, Failure> {
    let (by, _) = signed_in(&state, &headers)?;
    let invites = state.invites(&by, now()).map_err(|r| r.response())?;
    Ok(Json(json!({ "invites": invites })))
}

async fn revoke_invite(
    State(state): State<AccountsState>,
    headers: HeaderMap,
    Path(id): Path<String>,
) -> Result<Json<Value>, Failure> {
    let (by, _) = signed_in(&state, &headers)?;
    let invite = state.revoke(&by, &id, now()).map_err(|r| r.response())?;
    Ok(Json(json!({ "invite": invite })))
}

async fn list_accounts(
    State(state): State<AccountsState>,
    headers: HeaderMap,
) -> Result<Json<Value>, Failure> {
    let (by, _) = signed_in(&state, &headers)?;
    let accounts = state.accounts(&by).map_err(|r| r.response())?;
    Ok(Json(json!({ "accounts": accounts })))
}

#[derive(Deserialize)]
struct Disable {
    disabled: bool,
}

async fn disable_account(
    State(state): State<AccountsState>,
    headers: HeaderMap,
    Path(id): Path<String>,
    Json(body): Json<Disable>,
) -> Result<Json<Value>, Failure> {
    let (by, _) = signed_in(&state, &headers)?;
    let account = state
        .set_disabled(&by, &id, body.disabled, now())
        .map_err(|r| r.response())?;
    Ok(Json(json!({ "account": account })))
}

async fn reset_account(
    State(state): State<AccountsState>,
    headers: HeaderMap,
    Path(id): Path<String>,
) -> Result<Json<Value>, Failure> {
    let (by, _) = signed_in(&state, &headers)?;
    let (token, expires_at) = state
        .reset_link(&by, &id, now())
        .map_err(|r| r.response())?;
    // ⭐ As with an invitation, the token is in this answer and nowhere else.
    Ok(Json(json!({ "token": token, "expires_at": expires_at })))
}

#[derive(Deserialize)]
struct ResetBody {
    token: String,
    password: String,
}

async fn reset(
    State(state): State<AccountsState>,
    Json(body): Json<ResetBody>,
) -> Result<Json<Value>, Failure> {
    let s = state.clone();
    let (account, token) =
        blocking(move || s.reset_password(body.token.trim(), &body.password, now())).await?;
    Ok(Json(session_view(&account, &token, &state)))
}

#[cfg(test)]
mod tests {
    use super::*;

    const T0: u64 = 1_800_000_000;
    const PASSWORD: &str = "four words make one";

    /// A book with one operator, made the way the first operator is made.
    fn with_operator() -> (AccountsState, Account) {
        let state = AccountsState::ephemeral();
        let link = state.first_run(T0).expect("no operator yet");
        let (op, _) = state
            .accept(&link, "Op@Example.org ", "The Operator", PASSWORD, T0)
            .unwrap();
        (state, op)
    }

    fn scratch(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("olduvai-accounts-{name}-{}", secret()));
        dir.join("accounts").join("events.jsonl")
    }

    #[test]
    fn the_first_operator_is_made_by_the_first_run_link_and_only_once() {
        let state = AccountsState::ephemeral();
        let link = state.first_run(T0).unwrap();
        let (op, session) = state
            .accept(&link, "op@example.org", "Op", PASSWORD, T0)
            .unwrap();
        assert_eq!(op.role, Role::Operator);
        assert_eq!(op.email, "op@example.org");
        assert_eq!(state.resolve(&session, T0).unwrap().id, op.id);
        // ⭐ With an operator there is no second door.
        assert_eq!(state.first_run(T0), None);
        assert_eq!(
            state
                .accept(&link, "b@example.org", "B", PASSWORD, T0)
                .unwrap_err(),
            Refusal::InviteNot("used")
        );
        // And the operator's own list does not show it: nobody made it.
        assert!(state.invites(&op, T0).unwrap().is_empty());
    }

    #[test]
    fn an_invitation_is_accepted_once_and_makes_a_participant() {
        let (state, op) = with_operator();
        let (token, view) = state
            .invite(
                &op,
                Role::Participant,
                None,
                "the miller in Gweru",
                None,
                T0,
            )
            .unwrap();
        assert_eq!(view["status"], "pending");
        assert_eq!(view["created_by"], "op@example.org");
        assert_eq!(state.inspect(&token, T0).unwrap()["role"], "participant");

        let (a, session) = state
            .accept(&token, "Miller@Example.org", " Tendai ", PASSWORD, T0 + 60)
            .unwrap();
        assert_eq!(
            (a.role, a.email.as_str(), a.name.as_str()),
            (Role::Participant, "miller@example.org", "Tendai")
        );
        assert!(a.id.starts_with("acct_"));
        assert_eq!(state.resolve(&session, T0 + 60).unwrap().id, a.id);

        assert_eq!(
            state.inspect(&token, T0 + 61).unwrap_err(),
            Refusal::InviteNot("used")
        );
        let listed = state.invites(&op, T0 + 61).unwrap();
        assert_eq!(listed[0]["status"], "used");
        assert_eq!(listed[0]["used_by"], "miller@example.org");
    }

    #[test]
    fn an_invitation_expires_is_revoked_and_is_bound_to_its_email() {
        let (state, op) = with_operator();
        let (short, _) = state
            .invite(&op, Role::Participant, None, "", Some(3600), T0)
            .unwrap();
        assert!(state.inspect(&short, T0 + 3599).is_ok());
        assert_eq!(
            state.inspect(&short, T0 + 3600).unwrap_err(),
            Refusal::InviteNot("expired")
        );

        let (gone, view) = state
            .invite(&op, Role::Participant, None, "", None, T0)
            .unwrap();
        let id = view["id"].as_str().unwrap();
        assert_eq!(state.revoke(&op, id, T0).unwrap()["status"], "revoked");
        assert_eq!(
            state
                .accept(&gone, "x@example.org", "X", PASSWORD, T0)
                .unwrap_err(),
            Refusal::InviteNot("revoked")
        );

        let (bound, _) = state
            .invite(
                &op,
                Role::Participant,
                Some("Named@Example.org"),
                "",
                None,
                T0,
            )
            .unwrap();
        assert_eq!(
            state.inspect(&bound, T0).unwrap()["email"],
            "named@example.org"
        );
        assert_eq!(
            state
                .accept(&bound, "other@example.org", "O", PASSWORD, T0)
                .unwrap_err(),
            Refusal::InviteNot("other_email")
        );
        assert!(state
            .accept(&bound, "named@example.org", "N", PASSWORD, T0)
            .is_ok());

        assert_eq!(
            state.inspect("not-a-token", T0).unwrap_err(),
            Refusal::InviteNot("unknown")
        );
        assert!(matches!(
            state.invite(&op, Role::Participant, None, "", Some(60), T0),
            Err(Refusal::Invalid(_))
        ));
    }

    #[test]
    fn only_an_operator_invites_lists_or_disables() {
        let (state, op) = with_operator();
        let (token, _) = state
            .invite(&op, Role::Participant, None, "", None, T0)
            .unwrap();
        let (p, _) = state
            .accept(&token, "p@example.org", "P", PASSWORD, T0)
            .unwrap();
        assert!(matches!(
            state.invite(&p, Role::Participant, None, "", None, T0),
            Err(Refusal::Forbidden(_))
        ));
        assert!(matches!(state.invites(&p, T0), Err(Refusal::Forbidden(_))));
        assert!(matches!(state.accounts(&p), Err(Refusal::Forbidden(_))));
        assert!(matches!(
            state.set_disabled(&p, &op.id, true, T0),
            Err(Refusal::Forbidden(_))
        ));
        assert_eq!(state.accounts(&op).unwrap().len(), 2);
    }

    #[test]
    fn a_wrong_password_and_an_unknown_email_get_the_same_answer() {
        let (state, _) = with_operator();
        assert_eq!(
            state
                .sign_in("op@example.org", "not the password", T0)
                .unwrap_err(),
            Refusal::WrongCredentials
        );
        assert_eq!(
            state
                .sign_in("nobody@example.org", PASSWORD, T0)
                .unwrap_err(),
            Refusal::WrongCredentials
        );
        assert_eq!(
            state.sign_in("not an email", PASSWORD, T0).unwrap_err(),
            Refusal::WrongCredentials
        );
        let (a, token) = state.sign_in(" OP@example.org", PASSWORD, T0).unwrap();
        assert_eq!(state.resolve(&token, T0).unwrap().id, a.id);
    }

    #[test]
    fn too_many_wrong_passwords_lock_the_email_for_a_while_even_against_the_right_one() {
        let (state, _) = with_operator();
        for _ in 0..MAX_FAILURES {
            assert_eq!(
                state
                    .sign_in("op@example.org", "wrong wrong wrong", T0)
                    .unwrap_err(),
                Refusal::WrongCredentials
            );
        }
        assert!(matches!(
            state.sign_in("op@example.org", PASSWORD, T0 + 1),
            Err(Refusal::Locked(_))
        ));
        assert!(state
            .sign_in("op@example.org", PASSWORD, T0 + LOCK_S + 1)
            .is_ok());
    }

    #[test]
    fn a_password_has_a_length_and_is_not_the_email() {
        let (state, op) = with_operator();
        let invite = |s: &AccountsState| {
            s.invite(&op, Role::Participant, None, "", None, T0)
                .unwrap()
                .0
        };
        assert!(matches!(
            state.accept(&invite(&state), "a@example.org", "A", "too short", T0),
            Err(Refusal::Invalid(_))
        ));
        assert!(matches!(
            state.accept(
                &invite(&state),
                "long@example.org",
                "A",
                "LONG@example.org",
                T0
            ),
            Err(Refusal::Invalid(_))
        ));
        assert!(matches!(
            state.accept(&invite(&state), "a@example.org", "  ", PASSWORD, T0),
            Err(Refusal::Invalid(_))
        ));
        assert!(matches!(
            state.accept(&invite(&state), "no-at-sign", "A", PASSWORD, T0),
            Err(Refusal::Invalid(_))
        ));
        // ⚠️ A refused attempt does not spend the invitation.
        let token = invite(&state);
        assert!(state
            .accept(&token, "a@example.org", "A", "short", T0)
            .is_err());
        assert!(state
            .accept(&token, "a@example.org", "A", PASSWORD, T0)
            .is_ok());
        // And an email has one account.
        assert_eq!(
            state
                .accept(&invite(&state), "A@example.org", "A", PASSWORD, T0)
                .unwrap_err(),
            Refusal::EmailTaken
        );
    }

    #[test]
    fn a_session_ends_by_time_by_signing_out_and_by_a_changed_password() {
        let (state, op) = with_operator();
        let (_, a) = state.sign_in("op@example.org", PASSWORD, T0).unwrap();
        let (_, b) = state.sign_in("op@example.org", PASSWORD, T0).unwrap();
        assert!(state.resolve(&a, T0 + SESSION_TTL_S - 1).is_some());
        assert!(state.resolve(&a, T0 + SESSION_TTL_S).is_none());

        state.sign_out(&a, T0).unwrap();
        assert!(state.resolve(&a, T0).is_none());
        assert!(state.resolve(&b, T0).is_some());
        assert!(state.resolve("made up", T0).is_none());
        // ⚠️ An account id is not a session token.
        assert!(state.resolve(&op.id, T0).is_none());

        assert_eq!(
            state
                .change_password(&op, "not it", "a new long password", T0)
                .unwrap_err(),
            Refusal::WrongCredentials
        );
        let fresh = state
            .change_password(&op, PASSWORD, "a new long password", T0)
            .unwrap();
        assert!(state.resolve(&b, T0).is_none(), "the other session ended");
        assert!(state.resolve(&fresh, T0).is_some());
        assert!(state.sign_in("op@example.org", PASSWORD, T0).is_err());
        assert!(state
            .sign_in("op@example.org", "a new long password", T0)
            .is_ok());
    }

    #[test]
    fn a_disabled_account_is_signed_out_and_cannot_sign_in_and_an_operator_cannot_disable_themself()
    {
        let (state, op) = with_operator();
        let (token, _) = state
            .invite(&op, Role::Participant, None, "", None, T0)
            .unwrap();
        let (p, session) = state
            .accept(&token, "p@example.org", "P", PASSWORD, T0)
            .unwrap();
        assert!(matches!(
            state.set_disabled(&op, &op.id, true, T0),
            Err(Refusal::Forbidden(_))
        ));
        assert_eq!(
            state.set_disabled(&op, &p.id, true, T0).unwrap()["disabled"],
            true
        );
        assert!(state.resolve(&session, T0).is_none());
        assert_eq!(
            state.sign_in("p@example.org", PASSWORD, T0).unwrap_err(),
            Refusal::WrongCredentials
        );
        state.set_disabled(&op, &p.id, false, T0).unwrap();
        assert!(state.sign_in("p@example.org", PASSWORD, T0).is_ok());
        assert_eq!(
            state
                .set_disabled(&op, "acct_nobody", true, T0)
                .unwrap_err(),
            Refusal::NotFound
        );
    }

    #[test]
    fn a_forgotten_password_is_recovered_by_an_operators_link_used_once() {
        let (state, op) = with_operator();
        let (token, _) = state
            .invite(&op, Role::Participant, None, "", None, T0)
            .unwrap();
        let (p, old_session) = state
            .accept(&token, "p@example.org", "P", PASSWORD, T0)
            .unwrap();

        // Only an operator makes one, and only for an account that exists and is enabled.
        assert!(matches!(
            state.reset_link(&p, &op.id, T0),
            Err(Refusal::Forbidden(_))
        ));
        assert_eq!(
            state.reset_link(&op, "acct_nobody", T0).unwrap_err(),
            Refusal::NotFound
        );

        let (first, _) = state.reset_link(&op, &p.id, T0).unwrap();
        let (link, expires) = state.reset_link(&op, &p.id, T0).unwrap();
        assert_eq!(expires, T0 + RESET_TTL_S);
        // ⭐ A second link replaces the first.
        assert_eq!(
            state.inspect(&first, T0).unwrap_err(),
            Refusal::InviteNot("unknown")
        );
        let offer = state.inspect(&link, T0).unwrap();
        assert_eq!(
            (offer["kind"].as_str(), offer["email"].as_str()),
            (Some("reset"), Some("p@example.org"))
        );
        // An invitation says what it is too.
        let (inv, _) = state
            .invite(&op, Role::Participant, None, "", None, T0)
            .unwrap();
        assert_eq!(state.inspect(&inv, T0).unwrap()["kind"], "invitation");

        // A password that is too short does not spend the link.
        assert!(matches!(
            state.reset_password(&link, "short", T0),
            Err(Refusal::Invalid(_))
        ));
        let (again, session) = state
            .reset_password(&link, "a brand new password", T0 + 5)
            .unwrap();
        assert_eq!(again.id, p.id);
        assert!(state.resolve(&session, T0 + 5).is_some());
        assert!(
            state.resolve(&old_session, T0 + 5).is_none(),
            "every earlier session of the account ended"
        );
        assert!(state.sign_in("p@example.org", PASSWORD, T0 + 5).is_err());
        assert!(state
            .sign_in("p@example.org", "a brand new password", T0 + 5)
            .is_ok());
        // Once.
        assert_eq!(
            state
                .reset_password(&link, "yet another password", T0 + 6)
                .unwrap_err(),
            Refusal::InviteNot("used")
        );
        // And it expires, and does not work for a disabled account.
        let (late, _) = state.reset_link(&op, &p.id, T0).unwrap();
        assert_eq!(
            state.inspect(&late, T0 + RESET_TTL_S).unwrap_err(),
            Refusal::InviteNot("expired")
        );
        let (dead, _) = state.reset_link(&op, &p.id, T0).unwrap();
        state.set_disabled(&op, &p.id, true, T0).unwrap();
        assert_eq!(
            state
                .reset_password(&dead, "a password for nobody", T0)
                .unwrap_err(),
            Refusal::InviteNot("revoked")
        );
        assert!(matches!(
            state.reset_link(&op, &p.id, T0),
            Err(Refusal::Forbidden(_))
        ));
    }

    #[test]
    fn a_restart_replays_accounts_sessions_and_invitations_and_the_file_holds_no_secret() {
        let file = scratch("replay");
        let (op_id, session, pending, used_token) = {
            let state = AccountsState::open(Some(file.clone())).unwrap();
            assert!(state.durable());
            let link = state.first_run(T0).unwrap();
            let (op, session) = state
                .accept(&link, "op@example.org", "Op", PASSWORD, T0)
                .unwrap();
            let (pending, _) = state
                .invite(&op, Role::Participant, None, "kept", None, T0)
                .unwrap();
            let (used, _) = state
                .invite(&op, Role::Participant, None, "", None, T0)
                .unwrap();
            state
                .accept(&used, "p@example.org", "P", PASSWORD, T0)
                .unwrap();
            (op.id, session, pending, used)
        };

        let text = std::fs::read_to_string(&file).unwrap();
        for secret in [
            session.as_str(),
            pending.as_str(),
            used_token.as_str(),
            PASSWORD,
        ] {
            assert!(
                !text.contains(secret),
                "a token or a password reached the file"
            );
        }
        assert!(text.contains("$argon2id$"));

        let again = AccountsState::open(Some(file.clone())).unwrap();
        assert_eq!(again.resolve(&session, T0).unwrap().id, op_id);
        assert!(again.sign_in("p@example.org", PASSWORD, T0).is_ok());
        assert!(again.inspect(&pending, T0).is_ok());
        assert_eq!(
            again.inspect(&used_token, T0).unwrap_err(),
            Refusal::InviteNot("used")
        );
        // ⭐ An operator exists, so a restart offers no first-run link.
        assert_eq!(again.first_run(T0), None);
        std::fs::remove_dir_all(file.parent().unwrap().parent().unwrap()).ok();
    }

    #[test]
    fn a_damaged_file_stops_the_server_and_a_cut_last_line_does_not() {
        let file = scratch("damage");
        {
            let state = AccountsState::open(Some(file.clone())).unwrap();
            let link = state.first_run(T0).unwrap();
            state
                .accept(&link, "op@example.org", "Op", PASSWORD, T0)
                .unwrap();
        }
        let good = std::fs::read_to_string(&file).unwrap();

        std::fs::write(&file, format!("{good}{{\"e\":\"session\",\"dig")).unwrap();
        let cut = AccountsState::open(Some(file.clone())).unwrap();
        assert!(cut.sign_in("op@example.org", PASSWORD, T0).is_ok());

        std::fs::write(&file, format!("this is not an event\n{good}")).unwrap();
        let err = AccountsState::open(Some(file.clone())).err().unwrap();
        assert!(err.contains("line 1"), "{err}");
        std::fs::remove_dir_all(file.parent().unwrap().parent().unwrap()).ok();
    }

    // --- over HTTP, through the router the server runs ---------------------------------

    use axum::body::Body;
    use http_body_util::BodyExt as _;
    use tower::ServiceExt as _;

    async fn send(
        app: &Router,
        method: &str,
        path: &str,
        bearer: Option<&str>,
        body: Option<Value>,
    ) -> (StatusCode, Value) {
        let mut b = axum::http::Request::builder().method(method).uri(path);
        if let Some(t) = bearer {
            b = b.header("authorization", format!("Bearer {t}"));
        }
        let req = match body {
            Some(v) => b
                .header("content-type", "application/json")
                .body(Body::from(v.to_string())),
            None => b.body(Body::empty()),
        }
        .unwrap();
        let res = app.clone().oneshot(req).await.expect("router");
        let status = res.status();
        let bytes = res.into_body().collect().await.expect("body").to_bytes();
        (
            status,
            serde_json::from_slice(&bytes).unwrap_or(Value::Null),
        )
    }

    #[tokio::test]
    async fn a_route_is_reached_only_with_a_session_and_as_the_account_not_the_token() {
        let accounts = AccountsState::ephemeral();
        let link = accounts.first_run(now()).unwrap();
        let app = crate::served(crate::routes::AppState::new(), accounts);

        // No session, a made-up token: stopped at the gate, with the same answer.
        for bearer in [None, Some("farm-1"), Some("acct_000000000000000000000000")] {
            let (status, body) = send(&app, "GET", "/v1/foreman", bearer, None).await;
            assert_eq!(status, StatusCode::UNAUTHORIZED, "{bearer:?}");
            assert_eq!(body["reason"], "unauthenticated");
        }
        // The health check and the invitation page's question need none.
        assert_eq!(
            send(&app, "GET", "/health", None, None).await.0,
            StatusCode::OK
        );
        let (status, offer) = send(
            &app,
            "POST",
            "/v1/auth/invitation",
            None,
            Some(json!({ "token": link })),
        )
        .await;
        assert_eq!(
            (status, offer["role"].as_str()),
            (StatusCode::OK, Some("operator"))
        );

        let (status, made) = send(
            &app,
            "POST",
            "/v1/auth/accept",
            None,
            Some(json!({ "token": link, "email": "op@example.org", "name": "Op", "password": PASSWORD })),
        )
        .await;
        assert_eq!(status, StatusCode::OK);
        let session = made["session"]["token"].as_str().unwrap().to_string();
        let id = made["account"]["id"].as_str().unwrap().to_string();
        assert_eq!(made["account"]["role"], "operator");
        assert!(
            made["account"].get("hash").is_none(),
            "the verifier never leaves the server"
        );

        // ⭐ With the session the route answers, and two sessions of one person are one
        // participant: a step appended in the first is read back in the second.
        let step = json!({ "activity": "harvested", "quantity": { "value": 2.0, "unit": "tonnes" }, "note": "north field" });
        let (status, _) = send(
            &app,
            "POST",
            "/v1/foreman/steps",
            Some(&session),
            Some(step),
        )
        .await;
        assert_eq!(status, StatusCode::OK);
        let (_, again) = send(
            &app,
            "POST",
            "/v1/auth/signin",
            None,
            Some(json!({ "email": "op@example.org", "password": PASSWORD })),
        )
        .await;
        let second = again["session"]["token"].as_str().unwrap().to_string();
        assert_ne!(second, session);
        let (_, record) = send(&app, "GET", "/v1/foreman", Some(&second), None).await;
        assert_eq!(
            record["steps"].as_array().map(Vec::len),
            Some(1),
            "{record}"
        );
        // ⚠️ And the account id itself opens nothing.
        assert_eq!(
            send(&app, "GET", "/v1/foreman", Some(&id), None).await.0,
            StatusCode::UNAUTHORIZED
        );

        // Signing out ends that session and leaves the other.
        send(&app, "POST", "/v1/auth/signout", Some(&session), None).await;
        assert_eq!(
            send(&app, "GET", "/v1/auth/me", Some(&session), None)
                .await
                .0,
            StatusCode::UNAUTHORIZED
        );
        assert_eq!(
            send(&app, "GET", "/v1/auth/me", Some(&second), None)
                .await
                .1["account"]["email"],
            "op@example.org"
        );
    }

    #[tokio::test]
    async fn an_operator_invites_over_http_and_a_participant_cannot() {
        let accounts = AccountsState::ephemeral();
        let link = accounts.first_run(now()).unwrap();
        let (_, op) = accounts
            .accept(&link, "op@example.org", "Op", PASSWORD, now())
            .unwrap();
        let app = crate::served(crate::routes::AppState::new(), accounts);

        let (status, made) = send(
            &app,
            "POST",
            "/v1/auth/invites",
            Some(&op),
            Some(json!({ "note": "a buyer", "ttl_hours": 48 })),
        )
        .await;
        assert_eq!(status, StatusCode::OK);
        let token = made["token"].as_str().unwrap().to_string();
        assert_eq!(made["invite"]["status"], "pending");

        let (_, listed) = send(&app, "GET", "/v1/auth/invites", Some(&op), None).await;
        assert_eq!(listed["invites"].as_array().unwrap().len(), 1);
        assert!(
            !listed.to_string().contains(&token),
            "a listing never repeats a token"
        );

        let (status, joined) = send(
            &app,
            "POST",
            "/v1/auth/accept",
            None,
            Some(json!({ "token": token, "email": "buyer@example.org", "name": "Buyer", "password": PASSWORD })),
        )
        .await;
        assert_eq!(
            (status, joined["account"]["role"].as_str()),
            (StatusCode::OK, Some("participant"))
        );
        let buyer = joined["session"]["token"].as_str().unwrap().to_string();

        for (method, path, body) in [
            ("GET", "/v1/auth/invites", None),
            ("POST", "/v1/auth/invites", Some(json!({}))),
            ("GET", "/v1/auth/accounts", None),
        ] {
            let (status, body) = send(&app, method, path, Some(&buyer), body).await;
            assert_eq!(
                (status, body["reason"].as_str()),
                (StatusCode::FORBIDDEN, Some("forbidden")),
                "{method} {path}"
            );
        }
        let (_, people) = send(&app, "GET", "/v1/auth/accounts", Some(&op), None).await;
        assert_eq!(people["accounts"].as_array().unwrap().len(), 2);

        // A second use of the link is refused in words a person can act on.
        let (status, body) = send(
            &app,
            "POST",
            "/v1/auth/accept",
            None,
            Some(json!({ "token": token, "email": "x@example.org", "name": "X", "password": PASSWORD })),
        )
        .await;
        assert_eq!(
            (status, body["reason"].as_str()),
            (StatusCode::GONE, Some("invite_not_valid"))
        );
    }

    #[test]
    fn only_the_named_paths_are_public() {
        for p in [
            "/health",
            "/v1/auth/signin",
            "/v1/auth/accept",
            "/v1/finance/payments/result",
            "/v1/search/exchange",
            "/v1/search/literature/probe",
        ] {
            assert!(public(p), "{p}");
        }
        for p in [
            "/v1/position",
            "/v1/finance/payments",
            "/v1/foreman",
            "/v1/search",
            "/v1/search/literature",
            "/v1/search/literature/abc/branch",
            "/v1/authx",
            "/",
        ] {
            assert!(!public(p), "{p}");
        }
    }
}
