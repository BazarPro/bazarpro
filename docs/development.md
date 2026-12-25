# Development

## Local setup

Start Postgres, then the backend and the Vite frontend (Rust via [rustup](https://rustup.rs)):

```bash
npm install
docker compose -f backend/docker-compose.dev.yml up -d postgres
export DATABASE_URL=postgres://bazarpro:bazarpro@127.0.0.1:55432/bazarpro STORAGE_DIR=.files
npm run dev:full    # backend on :3000, Vite on :5173 (forwards /api to the backend)
```

Open `http://localhost:5173`. Without `AUTH_SMTP_HOST` the backend only logs emails, including the sign-in codes.

### Marketing site

`apps/site` is the website of bazarpro.de (#68): static pages built with
[Astro](https://astro.build), with the app's UI components and styles. It is a second package of
the npm workspace, so `npm install` at the root installs it too. The app has no marketing pages:
its `/` leads visitors to this site (`MARKETING_URL`), or shows a start page of its own where
there is none (`src/pages/public/instance/`): the association with its bazaars when self-hosted,
the way into the demo on the demo instance.

```bash
npm run dev -w apps/site      # http://127.0.0.1:4321
npm run build -w apps/site    # static pages in apps/site/dist, with sitemap.xml and robots.txt
npm run check -w apps/site    # type check of the .astro files and the app files they use
```

| Variable                    | At build time                                                                |
| --------------------------- | ---------------------------------------------------------------------------- |
| `SITE_URL`                  | Address of the site for canonical, hreflang, sitemap (`https://bazarpro.de`) |
| `PUBLIC_APP_URL`            | Links into the app: sign-in, start, legal texts (`https://app.bazarpro.de`)  |
| `PUBLIC_API_URL`            | Backend of the islands (bazaars, contact form); `PUBLIC_APP_URL` without     |
| `PUBLIC_PLAUSIBLE_DOMAIN`   | Plausible site, as `PLAUSIBLE_DOMAIN` of the app; off without                |
| `PUBLIC_PLAUSIBLE_API_HOST` | Plausible server, as `PLAUSIBLE_API_HOST` of the app                         |

- **Pages:** the contents are in `apps/site/src/marketing/`, their texts in
  `apps/site/src/locales/`, head and footer in `layouts/Base.astro`, title, description and
  schema.org data in `marketing/marketingHeads.ts`. Shared with the app (`@app/…`): the UI
  library, the bazaar list and the contact form.
- **Links:** the pages get their links from `MarketingEnv` (`src/components/marketing/`). Start
  buttons lead to `/start/organizer` and `/start/seller`. The header uses `/start/app` to open
  the overview for members and the sign-in page for guests without changing the active role.
- **Islands:** pages are plain HTML. Interactive parts (process carousel, feature tabs, sorting
  game) are React islands in `apps/site/src/islands/`; the pages take them as props (`features`,
  `game`), the `.astro` page passes them as named slots. An island loads only the translation files
  it names (`NAMESPACES`); `islands.test.tsx` checks that they suffice, `islands.browser.test.tsx`
  that they also suffice for the app's helpers (dates, prices, error texts) in the browser.
- **Live data:** the upcoming bazaars and the contact form ask the app's backend from the browser
  (`src/lib/api/publicApi.ts`: plain HTTP, no cookies, no live updates). The backend must allow
  the site's origin in `APP_ORIGINS`. Locally:
  `APP_ORIGINS=http://127.0.0.1:4321` for the backend and `PUBLIC_API_URL=http://127.0.0.1:3000`
  for the site. Without an answer the start page offers the bazaar search of the app instead.
- **Styles:** Tailwind reads only the app's components the site renders (`@source` in
  `apps/site/src/styles/site.css`). A new one goes into that list; `sources.test.ts` names any
  that is missing.

### Demo data

```bash
npm run seed                    # German
npm run seed -- --locale en     # English, e.g. for screenshots
```

All demo accounts use the password `123456`, e.g. `admin@bazarpro.de`, `user1@bazarpro.de` or
`sarah.miller@example.org` (English) / `sabine.krause@example.org` (German), the organizer of the
running kids' bazaar.

### Demo tools

Review apps and the public demo have a panel for trying things out: the flask in the header, or
`Ctrl+K` / `⌘K` on every page. Locally, start the backend with `DEMO_TOOLS=true` on the demo data.

- **Account**: change between admin, organizer, helper, seller and visitor with one click.
- **Time**: move a bazaar by hours, days or straight to a phase (registration, drop-off, running,
  ended, …). The clock stays real; all dates of the bazaar move together, its shifts included.
  Reminders normally go out within the hour, "Send due emails now" sends them at once.
- **Data**: register sellers with items, take the items in, sell half of them, fill the volunteer
  plan.
- **Switches**: registration and approval of the bazaar, the features of the instance.

The tools need `DEMO_TOOLS=true` in the server's environment _and_ the demo mode, so nobody can turn
them on in a production instance from the admin area. Accounts can only be switched to while they
have the public password `123456`. Everything but switching needs an admin, or an instance whose
`admin@bazarpro.de` still has that password. The public demo gives its admin another one
(`DEMO_ADMIN_PASSWORD`), so visitors there switch between organizers and sellers only.

### Dev Container

The repository includes a Dev Container for VS Code with Node.js 22 and the extensions for ESLint,
Prettier and Playwright. Open the folder in VS Code and choose "Reopen in Container". Forwarded
ports: `5173` (Vite) and `3000` (backend).

## Project structure

```text
├── ansible/          # Deployment playbooks and server configuration
├── apps/site/        # Marketing site of bazarpro.de (Astro, static)
├── backend/          # Rust backend: migrations, modules (one per area), auth, demo data, tests
├── docs/             # This documentation, the README screenshots and the GitHub social preview
├── scripts/          # SEO files, backups, screenshots, link preview, event covers
├── server/           # Node server of the web image: static files, server-side SEO, sitemap
├── src/
│   ├── components/   # UI library (shadcn/ui) and shared components
│   ├── hooks/        # Custom React hooks (auth, feature flags, etc.)
│   ├── lib/          # Utilities (PDF generation, image processing), lib/api: backend client
│   ├── native/       # Mobile app (Capacitor): server switch, bearer token
│   ├── shared/       # Constants and rules the app shares with the backend's behaviour
│   └── pages/        # Application routes (organized by role)
├── android/, ios/    # Capacitor projects of the mobile apps
└── playwright/       # E2E test state
```

## Tests

| What                       | Command                                                      |
| -------------------------- | ------------------------------------------------------------ |
| Unit and integration       | `npm run test`                                               |
| Backend                    | `cd backend && cargo test` (needs `DATABASE_URL`, see above) |
| End-to-end                 | `npm run test:e2e`, interactive: `npx playwright test --ui`  |
| Visual regression          | `npm run test:visual` (see below)                            |
| Coverage                   | `npm run test:coverage`                                      |
| Everything but the backend | `npm run test:all`                                           |

The E2E tests wipe and reseed their own database (`E2E_DATABASE_URL`, default
`bazarpro_e2e` on the Postgres of `backend/docker-compose.dev.yml`).

## Visual regression tests

`npm run test:visual` (`playwright.visual.config.ts`, `src/tests/visual/`) opens every page
of the app in its states – visitors, sellers, organizers, helpers and admins, bazaars running,
upcoming, ended, waiting for approval and rejected, with their tabs, dialogs, menus and form
errors – on a laptop and a phone, in the light and the dark theme, and compares each with its
screenshot in `src/tests/visual/__screenshots__/<laptop|phone>-<light|dark>/`. The diffs are
in the HTML report (`npx playwright show-report`).

Screenshots only match when the page is the same on every run, so the tests bring their own
world:

- a throwaway Postgres on port 55499 (`scripts/visual/postgres.sh`) with its clock frozen at
  `VISUAL_NOW` (`src/tests/visual/clock.ts`), the backend on a clock that starts there and the
  browser at the same moment, so "running" and "upcoming" never change (libfaketime,
  `scripts/visual/faketime.sh`);
- the demo data from a dump (`src/tests/visual/fixture`, loaded by `scripts/visual/serve.sh`),
  not a new seed: every seed has new random ids, and every list that orders by them would come
  out differently. Migrations newer than the dump run when the backend starts.

Needs the Postgres server and libfaketime: `sudo apt install postgresql faketime`.

| What                                                     | Command                      |
| -------------------------------------------------------- | ---------------------------- |
| Compare                                                  | `npm run test:visual`        |
| New screenshots after a wanted change                    | `npm run test:visual:update` |
| New demo data (after changing the seed), new screenshots | `npm run test:visual:reseed` |

Fonts render slightly differently on other systems, so the screenshots in the repository
come from CI (`ubuntu-24.04`): the job `visual-test` compares every pull request that changes
something a screenshot can show, the four projects side by side; the label
**`visual:update`** on a pull request takes new screenshots there and commits them to its
branch. Look at them in the diff of the pull request before merging. A new page or state gets
its test in `src/tests/visual/*.visual.ts`; `snap(page, name)` compares the whole page,
`openAndSnap(page, button, name)` a dialog or menu.

## Screenshots of the README

`npm run screenshots` takes the pictures in `docs/screenshots/` with Playwright
(`playwright.screenshots.config.ts`, `scripts/screenshots/`): it starts backend and Vite on
ports 3200 and 5174, fills `bazarpro_screenshots_test` with the English demo data and signs in
as the organizer of the running kids' bazaar. Every picture is taken in the light and the dark theme
(`name-dark.jpg`); the README shows the one that matches the GitHub theme of the reader.

```bash
SCREENSHOTS_DATABASE_URL=postgres://bazarpro:bazarpro@127.0.0.1:55432/bazarpro_screenshots_test \
  npm run screenshots
```

After every release the workflow `Screenshots` (`.github/workflows/screenshots.yml`) takes them
again and opens a pull request into `development` when they changed, so new pictures are looked at
before they reach the README. For the pull request, GitHub Actions needs "Allow GitHub Actions to
create and approve pull requests" (Settings → Actions → General); without it the run leaves the
branch and a link to open the pull request by hand.

## Link preview

`node scripts/social-preview/render.mjs` renders the preview image of shared links from
`scripts/social-preview/scene.tsx` (with the illustrations of the landing page):

- `public/og-image.png` (1200 × 630): Open Graph image of bazarpro.de
- `docs/social-preview.png` (1280 × 640): upload it in the repository settings under
  "Social preview"; GitHub offers no API for it.

To regenerate only the GitHub image, run `node scripts/social-preview/render.mjs --github-only`.

Run `node scripts/social-preview/render.mjs --markets` for `docs/social-preview-markets.png`, the GitHub variant with all four illustrations and a QR code linking to bazarpro.de.
