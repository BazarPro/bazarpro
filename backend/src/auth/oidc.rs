//! One trusted issuer per installation. Only verified addresses may link accounts.
use super::oauth::Identity;
use super::users::{Profile, normalize_email};
use crate::config::Config;
use openidconnect::{
    AuthorizationCode, ClientId, ClientSecret, IssuerUrl, Nonce, PkceCodeVerifier, RedirectUrl,
    TokenResponse,
    core::{CoreClient, CoreIdToken, CoreIdTokenVerifier, CoreProviderMetadata},
    reqwest,
};

async fn discover(config: &Config) -> anyhow::Result<(reqwest::Client, CoreProviderMetadata)> {
    let issuer = IssuerUrl::new(
        config
            .oidc_issuer
            .clone()
            .ok_or_else(|| anyhow::anyhow!("missing issuer"))?,
    )?;
    let http = reqwest::Client::builder()
        .redirect(reqwest::redirect::Policy::none())
        .https_only(true)
        .timeout(std::time::Duration::from_secs(10))
        .build()?;
    let metadata = CoreProviderMetadata::discover_async(issuer, &http).await?;
    anyhow::ensure!(metadata.authorization_endpoint().url().scheme() == "https");
    Ok((http, metadata))
}

pub async fn authorization(config: &Config) -> anyhow::Result<String> {
    let (_, metadata) = discover(config).await?;
    Ok(metadata.authorization_endpoint().to_string())
}

pub async fn identity(
    config: &Config,
    redirect: String,
    code: &str,
    verifier: &str,
    nonce: &str,
) -> anyhow::Result<Identity> {
    let credentials = config
        .oidc
        .as_ref()
        .ok_or_else(|| anyhow::anyhow!("missing credentials"))?;
    let (http, metadata) = discover(config).await?;
    let client = CoreClient::from_provider_metadata(
        metadata,
        ClientId::new(credentials.client_id.clone()),
        Some(ClientSecret::new(credentials.client_secret.clone())),
    )
    .set_redirect_uri(RedirectUrl::new(redirect)?);
    let response = client
        .exchange_code(AuthorizationCode::new(code.to_owned()))?
        .set_pkce_verifier(PkceCodeVerifier::new(verifier.to_owned()))
        .request_async(&http)
        .await
        .map_err(|_| anyhow::anyhow!("OIDC exchange failed"))?;
    let token = response
        .id_token()
        .ok_or_else(|| anyhow::anyhow!("missing ID token"))?;
    verify_identity(token, &client.id_token_verifier(), nonce)
}

fn verify_identity(
    token: &CoreIdToken,
    verifier: &CoreIdTokenVerifier<'_>,
    nonce: &str,
) -> anyhow::Result<Identity> {
    let claims = token.claims(verifier, &Nonce::new(nonce.to_owned()))?;
    anyhow::ensure!(claims.email_verified() == Some(true));
    let email = claims
        .email()
        .ok_or_else(|| anyhow::anyhow!("missing email"))?;
    anyhow::ensure!(!email.trim().is_empty());
    Ok(Identity {
        account_id: format!("{} {}", claims.issuer(), claims.subject().as_str()),
        profile: Profile {
            email: Some(normalize_email(email.as_str())),
            email_verified: true,
            ..Default::default()
        },
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use chrono::{Duration, Utc};
    use openidconnect::{
        Audience, EmptyAdditionalClaims, EndUserEmail, StandardClaims, SubjectIdentifier,
        core::{CoreHmacKey, CoreIdTokenClaims, CoreJsonWebKeySet, CoreJwsSigningAlgorithm},
    };

    #[test]
    fn only_a_verified_email_from_the_expected_flow_is_accepted() {
        let issuer = IssuerUrl::new("https://id.example.org".into()).unwrap();
        let alg = CoreJwsSigningAlgorithm::HmacSha256;
        let verifier = CoreIdTokenVerifier::new_confidential_client(
            ClientId::new("club".into()),
            ClientSecret::new("test-secret".into()),
            issuer.clone(),
            CoreJsonWebKeySet::new(vec![]),
        )
        .set_allowed_algs([alg]);
        let token = |aud: &str, verified: bool, key: &str| {
            CoreIdToken::new(
                CoreIdTokenClaims::new(
                    issuer.clone(),
                    vec![Audience::new(aud.into())],
                    Utc::now() + Duration::minutes(1),
                    Utc::now(),
                    StandardClaims::new(SubjectIdentifier::new("42".into()))
                        .set_email(Some(EndUserEmail::new("User@example.org".into())))
                        .set_email_verified(Some(verified)),
                    EmptyAdditionalClaims {},
                )
                .set_nonce(Some(Nonce::new("login".into()))),
                &CoreHmacKey::new(key),
                CoreJwsSigningAlgorithm::HmacSha256,
                None,
                None,
            )
            .unwrap()
        };
        let valid = token("club", true, "test-secret");
        let account = verify_identity(&valid, &verifier, "login").unwrap();
        assert_eq!(account.profile.email.as_deref(), Some("user@example.org"));
        assert!(verify_identity(&valid, &verifier, "different").is_err());
        for invalid in [
            token("club", false, "test-secret"),
            token("other", true, "test-secret"),
            token("club", true, "wrong"),
        ] {
            assert!(verify_identity(&invalid, &verifier, "login").is_err());
        }
    }
}
