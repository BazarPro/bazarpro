# Environment Variables Guide

BazarPro consists of the app (Vite build served by a small Node server) and the backend
(`backend/`, Rust with Postgres). The browser talks to the backend under the app's own
domain at `/api`: Traefik routes it in production, Vite proxies it in development.

## Frontend (Vite)

These variables must start with `VITE_` to be accessible in the browser.

| Variable                   | Required | Description                                                                                                                                                                                                                              |
| :------------------------- | :------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `VITE_SITE_URL`            | No       | The public URL of the application (e.g., `https://bazarpro.de`). Used for SEO and absolute links.                                                                                                                                        |
| `VITE_BAZARPRO_MODE`       | No       | `single` to try the self-hosting mode with `vite dev`. In production the server injects `BAZARPRO_MODE`.                                                                                                                                 |
| `BACKEND_URL`              | No       | Where Vite (`dev`, `preview`) forwards `/api` to. Defaults to `http://127.0.0.1:3000`.                                                                                                                                                   |
| `VITE_SUMUP_AFFILIATE_KEY` | No       | Only `npm run build:app`: SumUp affiliate key for card payments at the cash desk (`plugins/sumup`). SumUp ties it to the app ID `de.bazarpro.app`. Without it the app has no SumUp. CI takes it from the variable `SUMUP_AFFILIATE_KEY`. |
| `VITE_SUMUP_TAP_TO_PAY`    | No       | Only `npm run build:app`: `true` offers Tap to Pay on iPhone. Set it only once the app holds Apple's Tap to Pay entitlement.                                                                                                             |

## Web Server (runtime)

The Node server (`server/index.ts`) passes these values to the browser at runtime (`window.__BAZARPRO_CONFIG__`), so one image works under any domain.

| Variable             | Description                                                                                                                               |
| :------------------- | :---------------------------------------------------------------------------------------------------------------------------------------- |
| `BACKEND_URL`        | Address of the backend inside the network (e.g. `http://backend:3000`), for server-side SEO and the live sitemap.                         |
| `SITE_URL`           | Public URL of the app. Replaces the site URL the image was built with in canonical links etc.                                             |
| `MARKETING_URL`      | Address of the marketing site (`https://bazarpro.de`). `/` of the app leads visitors there. Without it, the app shows its own start page. |
| `PLAUSIBLE_DOMAIN`   | Domain registered in Plausible Analytics. Tracking only runs on it, its `www.` and the host of `SITE_URL`.                                |
| `PLAUSIBLE_API_HOST` | API host of your Plausible instance. Admins can override both values or switch analytics off under Admin > Einstellungen.                 |
| `BAZARPRO_MODE`      | `platform` (default) or `single`. In `single` mode `/` is the association's start page.                                                   |

For self-hosting, see `docker-compose.selfhost.yml` and `.env.selfhost.example`.

## Backend

Database, sign-in (SMTP, Google, GitHub), uploads (directory or S3) and the instance
settings: see the table in [`backend/README.md`](backend/README.md#umgebungsvariablen).
The most important ones are `DATABASE_URL`, `SITE_URL`, `BAZARPRO_MODE`, `ADMIN_EMAIL`
and `AUTH_SMTP_*`.

## CI/CD & Infrastructure (Ansible/GitHub)

Controls the deployment pipeline and server configuration.

| Variable                                                                | Required          | Description                                                                                                                                                                |
| :---------------------------------------------------------------------- | :---------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `SSH_TARGET_HOST`                                                       | **Yes**           | Private IPv4 address of the deployment target (port 22).                                                                                                                  |
| `SSH_JUMP_HOST`                                                         | **Yes**           | Hostname of the SSH gateway with the restricted jump account.                                                                                                             |
| `SSH_KNOWN_HOSTS`                                                       | **Yes**           | Verified OpenSSH known_hosts entries for the gateway hostname and the private target IP.                                                                                  |
| `SSH_USER`                                                              | **Yes**           | SSH username for Ansible (e.g., `ubuntu` or `root`).                                                                                                                       |
| `SSH_PRIVATE_KEY`                                                       | **Yes**           | Base64 encoded deployment key authorized on the gateway and target.                                                                                                                              |
| `DEMO_SSH_HOST_KEY` (variable)                                          | With `DEMO_HOST`  | Public host key of the demo server (ssh-ed25519 AAAA…).                                                                                                                                              |
| `REGISTRY_URL`                                                          | Auto              | Defaults to `ghcr.io`.                                                                                                                                                     |
| `REGISTRY_IMAGE`                                                        | Auto              | Fixed to `ghcr.io/bazarpro/core` (pipeline.yml); the backend image is `…/backend`.                                                                                         |
| `REGISTRY_USER`                                                         | Auto              | Automatically uses the GitHub Action actor.                                                                                                                                |
| `REGISTRY_PASSWORD`                                                     | Auto              | Automatically uses the `GITHUB_TOKEN`.                                                                                                                                     |
| `DOMAIN_NAME`                                                           | **Yes**           | Domain of production; review apps run on `review-<PR>.<DOMAIN_NAME>`.                                                                                                      |
| `POSTGRES_PASSWORD`                                                     | **Yes**           | Password of the production database. Set once, never change it.                                                                                                            |
| `ADMIN_EMAIL`, `AUTH_SMTP_*`, `AUTH_EMAIL_FROM`                         | **Yes**           | Written to `backend.env` on the server.                                                                                                                                    |
| `AUTH_GITHUB_*`, `AUTH_GOOGLE_*`                                        | No                | OAuth sign-in; callback `https://app.<DOMAIN_NAME>/api/auth/oauth/<provider>/callback`.                                                                                    |
| `SUMUP_CLIENT_ID`, `SUMUP_CLIENT_SECRET`                                | No                | SumUp OAuth for card payments at the cash desk; redirect URI `https://app.<DOMAIN_NAME>/api/sumup/callback`.                                                               |
| `SUMUP_AFFILIATE_KEY` (variable or backend secret)                      | No                | Also given to the backend: sent with payments on the SumUp Solo from the browser (`modules/sumup_solo.rs`).                                                                |
| `SUMUP_REVIEW_CLIENT_ID`, `SUMUP_REVIEW_CLIENT_SECRET`                  | No                | SumUp OAuth of a **sandbox merchant** for the review apps, so no real money moves; redirect URI `https://review-<PR>.<DOMAIN_NAME>/api/sumup/callback`, one per PR.        |
| `SUMUP_REVIEW_SCOPES` (variable)                                        | No                | Scopes the review apps ask SumUp for, instead of the backend's default. Only for a sandbox app whose restricted scopes SumUp has not enabled yet, e.g. without `payments`. |
| `SUMUP_DEMO_MERCHANT_CODE` (variable)                                   | For demo payments | Exact merchant code of the sandbox account. Without it SumUp is off in the public demo.                                                                                    |
| `SUMUP_DEMO_CLIENT_ID`, `SUMUP_DEMO_CLIENT_SECRET`, `SUMUP_DEMO_SCOPES` | No                | Optional sandbox overrides for the demo. Default to the respective review settings. Register `https://demo.bazarpro.de/api/sumup/callback`.                                |
| `CLOUDFLARE_DNS_API_TOKEN`                                              | **Yes**           | Cloudflare API token (Zone:DNS:Edit) for Traefik's ACME DNS challenge.                                                                                                     |
| `VITE_PLAUSIBLE_API_HOST`                                               | No                | Plausible server of production; the deploy sets it as `PLAUSIBLE_API_HOST`.                                                                                                |
| `DEMO_HOST` (variable)                                                  | No                | Address of the demo server; without it the job `deploy-demo` is skipped ([deployment.md](./deployment.md#demo-instance)).                                                  |
| `DEMO_DOMAIN` (variable)                                                | No                | Domain of the demo, default `demo.bazarpro.de`.                                                                                                                            |
| `DEMO_SSH_PRIVATE_KEY`                                                  | With `DEMO_HOST`  | Base64 encoded private key of the user `ubuntu` on the demo server.                                                                                                        |
| `ACME_EMAIL` (variable)                                                 | With `DEMO_HOST`  | Contact of the demo's Let's Encrypt account.                                                                                                                               |
| `REVIEW_MAIL_PASSWORD`                                                  | No                | Password of the review apps' Mailpit inbox (user `review`); also the password of `admin@bazarpro.de` on the demo.                                                          |

---

## Local Development Setup

```bash
docker compose -f backend/docker-compose.dev.yml up -d postgres
export DATABASE_URL=postgres://bazarpro:bazarpro@127.0.0.1:55432/bazarpro STORAGE_DIR=.files
npm run seed        # demo data; `-- --locale en` for English, e.g. for screenshots
npm run dev:full    # backend on :3000 and Vite on :5173
```

Without `AUTH_SMTP_HOST` the backend only logs emails, including the sign-in codes.

> **Security Note:** Never commit `.env` files or any file containing real secrets to version control.
