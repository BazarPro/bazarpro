//! What people without an account can do by mail: reserve an entry (`slots`) or items
//! (`reservations`) and sign up as a helper (`volunteer_guests`). All three work alike: name
//! and address, a mail with a secret link that confirms it, and the same link later shows,
//! changes and cancels it. The mail never carries the name that was typed: the address may be
//! somebody else's, and a stranger must not write to them through us.
//!
//! Only the hash of the secret is stored. In the link it stays behind the `#`, so it never
//! reaches a server log or another site.

use base64::Engine;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use sha2::{Digest, Sha256};

use super::instance::EMAIL_PATTERN;
use crate::auth::rate_limit;
use crate::auth::users::normalize_email;
use crate::error::{AppError, AppResult};
use crate::rpc::Ctx;

const MAX_NAME: usize = 100;
/// The longest address SMTP allows
pub const MAX_EMAIL_LENGTH: usize = 254;
/// From one client: a family or a club behind one address gets all of theirs
const PER_CLIENT_AND_HOUR: f64 = 10.0;

/// One of the things guests do by mail
pub struct GuestAccess {
    /// Names the limits; `rate_limit::forget` knows them
    pub kind: &'static str,
    /// The page the links in the mails open
    pub page: &'static str,
    pub per_client_and_day: Option<f64>,
}

pub const ENTRY: GuestAccess = GuestAccess {
    kind: "slot",
    page: "/slot",
    per_client_and_day: None,
};
pub const RESERVATION: GuestAccess = GuestAccess {
    kind: "reservation",
    page: "/reservation",
    per_client_and_day: None,
};
/// Nobody alone uses up what a bazaar has per day (`volunteer_guests::MAX_PER_DAY`)
pub const VOLUNTEER: GuestAccess = GuestAccess {
    kind: "volunteer",
    page: "/volunteer/confirm",
    per_client_and_day: Some(30.0),
};

impl GuestAccess {
    /// Whether this client may ask once more and one more mail may go to the address. Part of
    /// the transaction: only what sends a mail counts.
    pub async fn assert_within_limits(&self, ctx: &mut Ctx, email: &str) -> AppResult<()> {
        let kind = self.kind;
        let key = |name: &str| ctx.client.as_ref().and_then(|client| client.key(name));
        let (hour, day) = (key(kind), key(&format!("{kind}Day")));
        let mut within = match hour {
            Some(key) => rate_limit::try_consume(ctx.conn(), &key, PER_CLIENT_AND_HOUR).await?,
            None => true,
        };
        if let (true, Some(key), Some(limit)) = (within, day, self.per_client_and_day) {
            within = rate_limit::try_consume_daily(ctx.conn(), &key, limit).await?;
        }
        if within && rate_limit::may_mail(ctx.conn(), &format!("{kind}Mail"), email).await? {
            Ok(())
        } else {
            Err(AppError::too_many_requests("guest.tooMany"))
        }
    }

    pub fn link(&self, token: &str) -> String {
        format!("{}#{token}", self.page)
    }
}

/// The name as the team will read it.
pub fn valid_name(name: &str) -> AppResult<String> {
    let name = name.trim();
    if name.is_empty() || name.chars().count() > MAX_NAME || name.chars().any(char::is_control) {
        return Err(AppError::bad_request("guest.name"));
    }
    Ok(name.to_owned())
}

/// The address the way it is stored.
pub fn valid_email(email: &str) -> AppResult<String> {
    let email = normalize_email(email);
    if email.len() > MAX_EMAIL_LENGTH || !EMAIL_PATTERN.is_match(&email) {
        return Err(AppError::bad_request("guest.email"));
    }
    Ok(email)
}

/// The secret in the link of a mail; only its hash is stored.
pub fn new_token() -> String {
    URL_SAFE_NO_PAD.encode(rand::random::<[u8; 32]>())
}

pub fn token_hash(token: &str) -> Vec<u8> {
    Sha256::digest(token.trim().as_bytes()).to_vec()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn names_and_addresses_are_checked_once_for_all() {
        assert_eq!(valid_name(" Eva Ott ").unwrap(), "Eva Ott");
        for name in ["", "  ", "Eva\nOtt", &"x".repeat(101)] {
            assert_eq!(valid_name(name).unwrap_err().code(), Some("guest.name"));
        }
        assert_eq!(valid_email(" Eva@Example.org ").unwrap(), "eva@example.org");
        let long = format!("{}@example.org", "x".repeat(250));
        for email in ["", "eva", &long] {
            assert_eq!(valid_email(email).unwrap_err().code(), Some("guest.email"));
        }
    }

    #[test]
    fn the_secret_stays_behind_the_hash() {
        assert_eq!(ENTRY.link("abc"), "/slot#abc");
        assert_eq!(VOLUNTEER.link("abc"), "/volunteer/confirm#abc");
    }
}
