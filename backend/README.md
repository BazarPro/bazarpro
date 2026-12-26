# BazarPro Backend (Rust)

Axum + Postgres, ohne Zustand im Prozess, sodass beliebig viele Instanzen hinter Traefik
laufen können. Hat Convex abgelöst; die Tabelle zeigt, was woraus wurde.

| Convex                    | Hier                                                                                                                                                                                   |
| ------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Datenbank, Schema         | Postgres, `migrations/` (läuft beim Start, Advisory Lock gegen parallele Instanzen)                                                                                                    |
| Reaktive `useQuery`       | `src/realtime.rs`: `touch(tx, topics)` → `pg_notify` beim Commit → WebSocket `/api/ws`                                                                                                 |
| `ctx.scheduler`           | `src/jobs.rs`: `enqueue`/`cancel` in der Transaktion der Mutation                                                                                                                      |
| `convex/crons.ts`         | `jobs::CRONS`, je Slot genau einmal über alle Instanzen                                                                                                                                |
| `@convex-dev/auth`        | `src/auth/`: Passwort + E-Mail-Code, Google, GitHub; Session im HttpOnly-Cookie                                                                                                        |
| `_storage`, `ctx.storage` | `src/storage.rs`: Verzeichnis oder S3-Bucket, Tabelle `files`, Fremdschlüssel statt verwaister IDs; kleinere Fassungen der Bilder (`?w=400`) macht `src/previews.rs` beim ersten Abruf |
| `convex/mail.ts`          | `src/mail.rs`: SMTP (lettre) aus einem Job, Texte aus `src/locales/*/mail.json`                                                                                                        |

Alle Routen außer `/healthz` liegen unter `/api`; Traefik/der Node-Server leitet `/api` auf
dieselbe Domain wie die App weiter, damit das Session-Cookie First-Party bleibt.

## Anmeldung

| Route                                                       |                                                                                                                                                   |
| ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /api/auth/password`                                   | Body wie `signIn('password', …)`: `flow` = `signUp`, `signIn`, `email-verification`, `reset`, `reset-verification`; Antwort `{"signingIn": bool}` |
| `POST /api/auth/signout`                                    |                                                                                                                                                   |
| `GET /api/auth/session`                                     | `{"userId": … \| null}`                                                                                                                           |
| `GET /api/auth/providers`                                   | `{"google": bool, "github": bool, "oidc": bool}`                                                                                                  |
| `GET /api/auth/oauth/{google,github,oidc}?redirectTo=/pfad` | Weiterleitung zum Anbieter; Rückkehr über `…/callback`, Fehler nach `/login?error=CODE`                                                           |
| `GET /api/auth/e2e-code?email=`                             | nur mit Flag `is_e2e_auth_skip_email`                                                                                                             |

Fehler: `{"code", "params", "message"}`. Codes aus `errors.json` (z. B. `auth.required`) oder
die bisherigen Anmelde-Codes (`ACCOUNT_BANNED`, `ACCOUNT_DELETED`, `INVALID_CREDENTIALS`,
`INVALID_CODE`, `INVALID_PASSWORD`, `ACCOUNT_ALREADY_EXISTS`, `LOGIN_DISABLED`,
`REGISTRATION_DISABLED`, `TOO_MANY_FAILED_ATTEMPTS`, `EMAIL_NOT_VERIFIED`).

Fehlversuche (`src/auth/rate_limit.rs`): 10 pro Stunde je Adresse und Client, für Passwörter
zusätzlich 100 pro Stunde je Adresse über alle Clients; ein Code aus dem Postfach wird nach
5 falschen Eingaben ungültig. Der Client ist der letzte Eintrag von `X-Forwarded-For`, den
der Reverse Proxy (Traefik) selbst schreibt. Das Backend darf deshalb nur über den Proxy
erreichbar sein; ohne den Header zählen alle Anfragen als ein Client.
Code-Mails: 10 pro Stunde je Adresse, egal aus welchem Ablauf (Bestätigung, Zurücksetzen,
Anmeldung mit unbestätigtem Konto). Registrierungen: 20 pro Stunde je Client (ohne Proxy
unbegrenzt, weil sonst die ganze Instanz ein Client wäre).

Aus Convex importierte Passwörter (Lucia-scrypt) funktionieren weiter und werden bei der
nächsten Anmeldung auf Argon2id umgestellt.

## Dateien

| Route                 |                                                                                                                                          |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /api/files`     | Rohdaten des Bilds, nur angemeldet; Antwort `{"storageId"}` wie die Convex-Upload-URL. Nur JPEG/PNG/WebP (am Inhalt erkannt), max. 10 MB |
| `GET /api/files/{id}` | dauerhaft cachebar (`immutable`), mit `nosniff` und Sandbox-CSP                                                                          |

Pro Konto höchstens 300 Uploads pro Stunde und 100 MB an Dateien, die noch nichts
referenziert (Bilder nicht gespeicherter Formulare); darüber antwortet die Route mit 429
(`upload.tooMany`, `upload.quotaExceeded`). Der Cron `cleanup orphaned uploads` löscht
stündlich Dateien, die nichts mehr referenziert und die älter als sechs Stunden sind.

## Import aus Convex

```sh
npx convex export --include-file-storage --path export.zip
DATABASE_URL=… S3_BUCKET=…/STORAGE_DIR=… bazarpro-backend import export.zip
```

Nur in eine leere Datenbank. Die IDs werden aus den Convex-IDs abgeleitet (UUID v5,
`import::uuid_for`), die alte ID steht in `legacy_id`. Verweise auf gelöschte Dokumente
werden leer gelassen bzw. die Zeile übersprungen; der Bericht am Ende zählt beides.
Sitzungen werden nicht übernommen, alle melden sich einmal neu an.

## Befehle

```sh
bazarpro-backend                                   # Server (migriert beim Start)
bazarpro-backend admin <email>                     # bestehendes Konto wird Administrator
bazarpro-backend password <email> < datei         # neues Passwort (von stdin), meldet überall ab
bazarpro-backend seed [--force] [--locale en] [--no-images]   # Demo-Daten, s. src/demo
bazarpro-backend run <modul.funktion> '<json>'     # Funktion aufrufen, auch interne
bazarpro-backend import <export.zip>               # Convex-Export einspielen
```

`seed` legt die Konten der E2E-Tests an (Passwort `123456`) und spielt darum Basare in
allen Zuständen mit den echten Funktionen durch; mit `--locale en` alles auf Englisch, etwa
für Screenshots der Doku. Läuft er erneut, verschiebt er nur die laufenden Demo-Basare auf
heute (Review-Apps).

## Entwicklung

```sh
docker compose -f backend/docker-compose.dev.yml up -d postgres
export DATABASE_URL=postgres://bazarpro:bazarpro@127.0.0.1:55432/bazarpro
cd backend
cargo run      # http://127.0.0.1:3000/healthz
cargo test     # jeder Test bekommt eine eigene Datenbank
cargo deny check   # Sicherheitslücken, Lizenzen, Quellen der Crates (cargo install cargo-deny)
```

## Umgebungsvariablen

| Variable                                                                                                                       | Standard                                  |                                                                                                                                                                                                                                                                             |
| ------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `DATABASE_URL`                                                                                                                 | –                                         | Pflicht                                                                                                                                                                                                                                                                     |
| `LISTEN_ADDR`                                                                                                                  | `0.0.0.0:3000`                            |                                                                                                                                                                                                                                                                             |
| `DATABASE_MAX_CONNECTIONS`                                                                                                     | `10`                                      | pro Instanz                                                                                                                                                                                                                                                                 |
| `RUN_WORKERS`                                                                                                                  | `true`                                    | `false`: Instanz führt keine Jobs/Crons aus                                                                                                                                                                                                                                 |
| `JOB_WORKERS`                                                                                                                  | `2`                                       | Jobs gleichzeitig pro Instanz, höchstens `DATABASE_MAX_CONNECTIONS`/4; dazu ein Worker nur für Bestätigungscodes                                                                                                                                                            |
| `RUST_LOG`                                                                                                                     | `info,sqlx=warn`                          |                                                                                                                                                                                                                                                                             |
| `SITE_URL`                                                                                                                     | `http://localhost:5173`                   | Links in Mails, OAuth-Callback, `Secure`-Cookies bei https                                                                                                                                                                                                                  |
| `APP_ORIGINS`                                                                                                                  | `capacitor://localhost,https://localhost` | Origins der Mobile App (CORS, Bearer-Token)                                                                                                                                                                                                                                 |
| `BAZARPRO_MODE`                                                                                                                | `platform`                                | `single`: selbst gehosteter Verein                                                                                                                                                                                                                                          |
| `DEMO_TOOLS`                                                                                                                   | `false`                                   | Nur für Demo- und Review-Instanzen: Konten wechseln, Basare zeitlich verschieben und füllen (`src/modules/demo_tools.rs`). Wirkt nur zusammen mit dem Demo-Modus. Nie in Produktion setzen.                                                                                 |
| `ADMIN_EMAIL`                                                                                                                  | –                                         | wird nach bestätigter Adresse Admin                                                                                                                                                                                                                                         |
| `AUTH_SMTP_HOST`, `_PORT` (587), `_USER`, `_PASS`, `_SECURE` (false), `_STARTTLS` (true), `_EHLO_HOST`, `_TIMEOUT_MS` (30000)  | –                                         | Ohne Host werden Mails nur geloggt. Bei aktiviertem STARTTLS ist die Verschlüsselung Pflicht.                                                                                                                                                                               |
| `AUTH_EMAIL_FROM`                                                                                                              | `BazarPro <noreply@localhost>`            | auch base64-kodiert möglich                                                                                                                                                                                                                                                 |
| `STORAGE_DIR`                                                                                                                  | `/data/files`                             | Dateien ohne S3 (Volume im Image)                                                                                                                                                                                                                                           |
| `S3_BUCKET`, `S3_ENDPOINT`, `S3_REGION` (`garage`), `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`                                 | –                                         | mit `S3_BUCKET` liegen die Dateien im Bucket, z. B. Garage/SeaweedFS; nötig bei mehreren Instanzen                                                                                                                                                                          |
| `AUTH_OIDC_ISSUER`, `AUTH_OIDC_ID`, `AUTH_OIDC_SECRET`                                                                         | –                                         | HTTPS-Issuer mit Discovery, PKCE S256 und bestätigter E-Mail im ID-Token. Callback unter `SITE_URL/api/auth/oauth/oidc/callback`.                                                                                                                                           |
| `AUTH_GOOGLE_ID`/`_SECRET`, `AUTH_GITHUB_ID`/`_SECRET`                                                                         | –                                         | Callback-URL beim Anbieter: `SITE_URL/api/auth/oauth/<provider>/callback`                                                                                                                                                                                                   |
| `SUMUP_CLIENT_ID`/`_SECRET`, `SUMUP_SCOPES` (`payments user.profile_readonly readers.read readers.write transactions.history`) | –                                         | SumUp per OAuth für die Kartenzahlung an der Kasse; Redirect-URI `SITE_URL/api/sumup/callback`. Das Secret verschlüsselt auch die gespeicherten Tokens: ein neues heißt neu verbinden. `readers.*` und `transactions.history` brauchen Kassen im Browser für den SumUp Solo |
| `SUMUP_ALLOWED_MERCHANT`                                                                                                       | –                                         | Optionaler Händlercode für eine öffentliche Demo. Verbindungen mit anderen oder unbekannten Händlercodes werden abgelehnt.                                                                                                                                                  |
| `SUMUP_AFFILIATE_KEY`, `SUMUP_APP_ID` (`de.bazarpro.app`)                                                                      | –                                         | optional: Affiliate Key, der bei Zahlungen am SumUp Solo mitgeht                                                                                                                                                                                                            |
| `ACCOUNT_DELETION_GRACE_DAYS`                                                                                                  | `30`                                      | so lange lässt sich ein gelöschtes Konto reaktivieren, danach wird es anonymisiert                                                                                                                                                                                          |
| `IDENTITY_HMAC_KEY`                                                                                                            | –                                         | Schlüssel für die Prüfwerte gesperrter Adressen und für die Bankverbindungen der Auszahlungen (`payouts.rs`). Ein neuer macht gespeicherte IBANs unlesbar; ohne legt die Instanz einen in der Datenbank an                                                                  |
| `RETENTION_EVENT_PUBLIC_DAYS`                                                                                                  | `365`                                     | so lange ist ein vergangener Basar öffentlich; danach nur fürs Team, Bilder und Texte gelöscht                                                                                                                                                                              |
| `RETENTION_RECORDS_YEARS`                                                                                                      | `8`                                       | Verkäufe, Verkäufer und Basar werden so viele Jahre nach Ende seines Jahres gelöscht (§ 147 AO)                                                                                                                                                                             |
| `RETENTION_SELLER_RECORD_YEARS`                                                                                                | `3`                                       | `fixedSellerData`: Verkäuferdaten danach nur noch Name und Nummer                                                                                                                                                                                                           |
| `RETENTION_WALK_IN_CONTACT_DAYS`                                                                                               | `90`                                      | Adresse und Telefon von Verkäufern ohne Konto nach ihrem letzten Basar                                                                                                                                                                                                      |
| `RETENTION_CONTACT_MESSAGE_DAYS`                                                                                               | `180`                                     | Kontaktformular nach Bearbeitung, unbearbeitet doppelt so lange                                                                                                                                                                                                             |
| `RETENTION_REPORT_DAYS`                                                                                                        | `180`                                     | Angaben der meldenden Person nach Erledigung einer Meldung                                                                                                                                                                                                                  |
| `RETENTION_MODERATION_LOG_DAYS`                                                                                                | `730`                                     | Moderationsprotokoll                                                                                                                                                                                                                                                        |

## WebSocket-Protokoll

`/api/ws`, mit dem Session-Cookie; die Mobile App schickt stattdessen zuerst
`{"type":"auth","token":"…"}`. `user:<id>` lässt sich nur für den eigenen Benutzer abonnieren.

Client → Server: `{"type":"subscribe","topics":["event:<id>"]}`, `{"type":"unsubscribe",…}`
Server → Client: `{"type":"invalidate","topics":["event:<id>"]}` – betroffene Queries neu laden;
`{"type":"resync"}` – Änderungen evtl. verpasst, alle Queries neu laden.
