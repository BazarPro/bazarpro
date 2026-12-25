//! Short secrets stored encrypted (XChaCha20-Poly1305): a random nonce, then the ciphertext.

use chacha20poly1305::aead::{Aead, KeyInit, Payload};
use chacha20poly1305::{XChaCha20Poly1305, XNonce};
use hmac::{Hmac, Mac};
use sha2::Sha256;

const NONCE_LEN: usize = 24;

/// `purpose` keeps the keys of different uses of one secret apart.
fn cipher(secret: &[u8], purpose: &str) -> XChaCha20Poly1305 {
    let mut mac = Hmac::<Sha256>::new_from_slice(secret).expect("HMAC takes keys of any length");
    mac.update(purpose.as_bytes());
    let key: [u8; 32] = mac.finalize().into_bytes().into();
    XChaCha20Poly1305::new(&key.into())
}

/// `text` encrypted and bound to its `owner`: copied to another row it is useless.
pub fn seal(secret: &[u8], purpose: &str, owner: &[u8], text: &str) -> Vec<u8> {
    let nonce: [u8; NONCE_LEN] = rand::random();
    let ciphertext = cipher(secret, purpose)
        .encrypt(
            &XNonce::from(nonce),
            Payload {
                msg: text.as_bytes(),
                aad: owner,
            },
        )
        .expect("encryption of a short text");
    [nonce.as_slice(), &ciphertext].concat()
}

/// None when it was sealed with another secret, for another purpose or another owner.
pub fn open(secret: &[u8], purpose: &str, owner: &[u8], sealed: &[u8]) -> Option<String> {
    if sealed.len() <= NONCE_LEN {
        return None;
    }
    let (nonce, ciphertext) = sealed.split_at(NONCE_LEN);
    let nonce: [u8; NONCE_LEN] = nonce.try_into().ok()?;
    let plain = cipher(secret, purpose)
        .decrypt(
            &XNonce::from(nonce),
            Payload {
                msg: ciphertext,
                aad: owner,
            },
        )
        .ok()?;
    String::from_utf8(plain).ok()
}
