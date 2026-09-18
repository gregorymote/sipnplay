# Sip & Play

A mobile-first wedding trivia app with private host accounts. Each host manages only their own events. Guests follow an event QR code, enter a display name, answer at their own pace, and see that wedding's leaderboard without creating an account.

## Run locally

Requires Node.js 24 or later and PostgreSQL 14+. See [deployment setup](docs/deployment.md) for local database configuration, SQLite import, and Vercel/Neon automation.

```sh
npm ci
docker compose up -d --wait
# Set DATABASE_URL and TEST_DATABASE_URL using .env.example first.
npm run db:migrate
npm run dev
```

- Sample guest experience: http://localhost:5173
- Event management: http://localhost:5173/manage
- Without Google configured, the first local visit to `/manage` creates an operator account. This bootstrap flow is not public password registration.
- Existing password accounts keep working. Public host signup uses Google when configured.

The homepage is a clearly labeled fictional demo. Its sample leaderboard combines six fixed fictional players with only the current visitor's completed score, using the same shared-rank rule as real events. No other visitors appear and there is no shared demo leaderboard API. Demo attempts are saved privately for resume for 24 hours, then become inaccessible. Expired records are deleted by daily hosted cleanup or every 15 minutes on a long-running Node server. Completed players can return to the event page to view the leaderboard or revisit their own results without starting another attempt.

The demo is separate from managed weddings and cannot be edited or deleted through the admin API. Existing wedding links and data remain unchanged.

New events ask for an event title and each partner's name separately. The 10 starter questions use those names in prompts and answer choices. Review the sample answers before publishing. Names are inserted only at creation: changing an event title later never rewrites customized questions.

## Routes

- `/`: public, playable demo; no directory of real weddings.
- `/about`: crawlable HTML about wedding trivia and guest books, with links to the demo and host workspace.
- `/leaderboard`, `/play`, `/results`: demo views; scores remain private to the current browser.
- `/e/:slug`: a specific wedding's welcome page, including for returning players.
- `/e/:slug/leaderboard`, `/e/:slug/play`, `/e/:slug/results`: route-driven guest views with refresh and browser back/forward support. Play/results routes require the current browser's attempt; finished players cannot restart through `/play`.
- `/manage`: redirects to `/manage/events`.
- `/manage/events`: the authenticated host event dashboard.
- `/manage/events/:id/details`, `/questions`, `/branding`, `/results`, `/guestbook`: individual editor tabs, with refresh, bookmarks, and browser back/forward support.
- `/manage/account`: connected sign-in methods, recent sign-in confirmation, and account deletion.
- `/operator`: account suspension and abuse reports; available only to designated operators.
- Old `/admin` links redirect to their new equivalents, preserving deep links. The internal `/api/admin` endpoints retain their existing names and ownership checks.
- Unknown paths show a not-found page instead of opening the demo.

Opening a protected editor link while signed out preserves the destination after login. Unsaved edits survive tab navigation; leaving the editor prompts before discarding them. The original editable sample wedding remains available for existing installations, but no longer powers the public homepage.

## Included

- Independent events, guest links, QR-code downloads, and leaderboards.
- Between 1 and 50 multiple-choice questions, editable answers and order.
- Event name, date, venue, welcome and closing messages.
- Advanced page text in Event details: eight event-specific fields for the header tagline, cover and introduction captions, introduction and join headings, closed-event heading/message, and footer. Blank overrides use the original wording; each field has a reset control. Older custom field labels and button text remain compatible but are no longer exposed as editor settings.
- Guests can share their event from the header, copy its link, or download a black-on-white QR code. The public demo has an About link instead of a share control and labels its start actions as a demo.
- Three visual styles and custom accent colors. Covers offer a curated photo or an independently chosen background color with optional botanical, wedding-ring, champagne, or border line art. Cover text and artwork automatically use contrasting ink (at least 4.5:1 contrast). Earlier preset covers remain compatible. No image uploads or new external image URLs; existing custom URLs are preserved until replaced.
- Private full-page preview from the editor includes unsaved changes and a local practice game. Preview does not publish the event, create attempts, save guest tokens, or lock questions. Closing preview preserves unsaved edits and discards practice results.
- Draft, live, and ended states; duplicate events to reuse a setup.
- Progress saved after every answer, with server-side scoring.
- One point per correct answer; equal scores receive equal ranks.
- Live leaderboard updates every 15 seconds while visible and CSV result exports.
- Google host signup, existing password sign-in, and PostgreSQL persistence across restarts and deployments.
- Ownership checks for every management operation, including exports, duplicates, and leaderboard moderation.
- Host controls to hide inappropriate leaderboard names, guest reporting, and operator suspension.
- Account deletion removes owned events, guest results, provider identities, and sessions.

Question sets lock once a guest joins, even after their results expire. Duplicating an event creates a fresh draft without guest results.

## Guest book

Enable the toggle in the event's **Guest book** tab and save changes to invite completed players to leave an optional private note from their results page. It is off by default. Each completed attempt can leave one note of up to 2,000 characters, edit it, or remove it from the same browser. Notes are never included in public leaderboards. The private editor preview supports practice notes without saving them; the public demo does not collect notes.

The event's **Guest book** tab lets its owner read or delete notes and download a plain-text keepsake or CSV for a spreadsheet. Both exports include guest names, notes, and dates; they download directly, with no extra storage service. Turning the toggle off stops new submissions but preserves existing notes. Notes survive trivia-result expiry and remain until deleted individually or with the event/account. Duplicating an event does not copy its notes. Include this separate retention policy in your privacy notice before launch.

## Google sign-in

1. Create a Google Auth Platform project and a **Web application** OAuth client, following [Google's setup guide](https://developers.google.com/identity/gsi/web/guides/get-google-api-clientid).
2. Add the app's exact origins to **Authorized JavaScript origins**: for example `http://localhost:5173` locally and your actual HTTPS origin in production. `localhost` and `127.0.0.1` are different origins.
3. Set `GOOGLE_CLIENT_ID` in `.env` or the server environment and restart the app. `.env.example` lists the available settings. This Google Identity Services flow needs the client ID, not a client secret.
4. Configure Google's app name, support email, audience, and required website/privacy information. While the consent configuration is in testing, add your testing accounts. Complete Google's publishing requirements before inviting the public.

The app renders Google's own sign-in button and verifies credentials on the server using the official `google-auth-library`. Audience, issuer, expiry, and signature verification are delegated to that library; the app additionally requires a verified-email claim and a short-lived, single-use nonce bound to the initiating browser/session.

Identity is keyed by `(provider, subject)`, not by email. A matching email never automatically merges accounts. To connect Google to an existing password account, sign in with the password, open **Account**, confirm the current password if necessary, and use a Google account with the same email. Returning Google sign-ins continue to use the stable subject even if Google's email changes. Google verification authenticates an account; it does not prove a unique real-world person or current ownership of a non-Google email inbox.

There is no public password signup or email-based password reset in this version. New hosts use Google's account recovery. Existing passwords are retained for migration and local administration; hosts can connect Google to streamline future access. Further providers can be added to `identities` without changing event ownership.

## Ownership and migration

Run `npm run db:migrate` before starting the app. Existing SQLite installations can be imported with `npm run db:import -- data/sipnplay.sqlite` into an otherwise empty PostgreSQL database. Import upgrades a temporary snapshot without modifying the source, then copies it in one transaction. Stop the old app during a real cutover. See [migration and deployment instructions](docs/deployment.md).

- Existing admin IDs and password hashes are preserved in `users` and `password_credentials`.
- Existing sessions are migrated. Sensitive account actions require a fresh sign-in.
- Existing non-demo events are assigned to the original admin (the lowest existing admin ID), who becomes the first operator. Guest links, questions, answers, and scores are preserved.
- New Google accounts start with empty event lists and the `host` role. First public signup never gains operator privileges or claims unowned events.
- Operator access permits moderation, not unrestricted editing/exporting of another host's private workspace.

On a fresh Google-enabled deployment, create your own Google account through the app, then grant operator access from the server:

```sh
npm run manage -- operator your-email@example.com
```

If an old database had events but no admin account, those events remain unowned and unavailable to guests until explicitly assigned:

```sh
npm run manage -- assign-legacy your-email@example.com
```

In production, password bootstrap is disabled unless `BOOTSTRAP_TOKEN` is configured, and the setup form requires that token. Remove it after setup. The last active operator cannot delete their account until another operator is designated.

## Free-service limits and retention

- Default limits: three active events (draft or live) and 20 total events per host. Limits apply to creation, duplication, and reopening; existing live games are not cut off.
- Guests have no account requirement or fixed event-capacity cutoff. Signup/sign-in, event creation, joins, and reports are rate-limited using shared PostgreSQL counters. Transactions protect quotas, joins, question locking, and answer scoring across app instances.
- Results for newly created events are deleted 90 days after the event is ended. The duration is captured on creation and can be configured for future events. Hosts can export CSV results before expiry.
- Legacy events retain their previous indefinite retention behavior. Their existing data is not silently assigned a new deletion deadline.
- Event questions and branding remain after results expire, and still count toward the total event limit.
- Suspending a host revokes sessions and makes their guest events unavailable. Restoring the host preserves their events but requires signing in again.

Host workspaces are private, but published guest links are unlisted, not invitation-authenticated. Anyone with a guest link can play or view visible results. There is no public event directory or event PIN in this version.

## Guest identity

An anonymous random token identifies each guest's attempt, stored in their browser and hashed in the database. Reloading or reopening the same event on that browser resumes the saved attempt. Completed attempts cannot be replayed or rescored with the same token.

Without a guest list or account verification, a person using a different browser/device or clearing browser storage can enter again. This MVP intentionally keeps joining account-free; strict one-person enforcement would require invitations or another identity check. For managed weddings, display names and scores are visible to anyone with the event link. Demo results are visible only with that visitor's anonymous token and expire after 24 hours.

## Hosting

```sh
npm run build
npm run db:migrate
npm start
```

The recommended target is Vercel + Neon. [Deployment instructions](docs/deployment.md) cover environment setup, CI-gated deploys, backups, and the remaining launch checklist. A conventional Node/Docker host also works behind HTTPS. PostgreSQL is external to the container; no local database volume is needed. Configure Google and operator access before distributing the public URL.

`npm run dev`, `npm start`, and the management commands load `.env` if present. Environment variables already set by the host take precedence. Docker deployments should provide variables through the container runtime.

| Variable                | Default            | Purpose                                                                                    |
| ----------------------- | ------------------ | ------------------------------------------------------------------------------------------ |
| `PORT`                  | `5173`             | HTTP port                                                                                  |
| `DATABASE_URL`          | required           | PostgreSQL runtime connection; use Neon's pooled TLS URL                                   |
| `DIRECT_DATABASE_URL`   | runtime URL        | Direct PostgreSQL connection for migrations and backups                                    |
| `TEST_DATABASE_URL`     | required for tests | Disposable database for isolated test schemas; never production                            |
| `CRON_SECRET`           | unset              | Bearer secret for the daily hosted cleanup endpoint                                        |
| `NODE_ENV`              | development        | Set to `production` to serve the built app                                                 |
| `COOKIE_SECURE`         | true in production | Set to `false` only for local HTTP production previews                                     |
| `GOOGLE_CLIENT_ID`      | empty              | Enables Google sign-in and public host signup                                              |
| `BOOTSTRAP_TOKEN`       | empty              | Optional secret for initial production operator setup                                      |
| `MAX_ACTIVE_EVENTS`     | `3`                | Per-account draft/live event limit                                                         |
| `MAX_EVENTS`            | `20`               | Per-account total event limit                                                              |
| `RESULT_RETENTION_DAYS` | `90`               | Results retention after closing, for newly created events                                  |
| `TRUST_PROXY`           | unset              | Comma-separated trusted proxy addresses/networks; do not trust arbitrary forwarded headers |
| `BACKUP_DIR`            | `backups`          | Output directory for the backup command                                                    |

QR codes use the origin of the page where they are generated. For actual guests, open the admin area using the deployed public HTTPS address before downloading codes. A `localhost` QR code only works on the host computer. For a same-Wi-Fi preview, open the app using the computer's LAN address and port.

`GET /api/health` checks database availability. Guest APIs never send the full answer key before completion. Sessions use HTTP-only cookies; retained passwords are salted and hashed with scrypt. If a reverse proxy is used, configure `TRUST_PROXY` for the actual trusted proxy so visitor rate limits use the correct address; otherwise they conservatively group requests under the proxy's address.

Create a PostgreSQL custom-format backup with `pg_dump` installed:

```sh
npm run backup
```

An opt-in GitHub workflow makes encrypted daily offsite backups with seven-day artifact retention. Local backups are not encrypted. Backups contain private account and guest data and are not removed by account deletion or result expiry. Configure the workflow secrets, keep an independent copy of the encryption key, and test restoration before a real wedding. Hosted monitoring/alerts and uptime checks still need to be configured by the operator.

Before public launch, publish your service contact, privacy notice, and usage terms, configure Google for your domain, and verify real Google sign-in. No public deployment, Google project, email delivery service, or monitoring account is provisioned by this repository.

## Verification

```sh
npm test
npm run test:e2e
npm run build
```

API tests run against isolated schemas in `TEST_DATABASE_URL`. They cover two-account isolation, spoofed ownership, Google nonce/replay/linking behavior, role restrictions, quotas, moderation, deletion, retention, SQLite import, concurrent migrations, and concurrent requests across independent instances. Google verification is injected only in tests; production uses Google's official library. Browser tests exercise the Google button/account flow with a simulated provider and the real PostgreSQL-backed host/guest flow on port 5174. Real Google consent and provider sign-in still require a configured Google project. Screenshots are captured in `test-results/`.

Browser tests default to `/usr/bin/google-chrome`; set `CHROME_PATH` to your Chrome or Chromium executable if needed.

## Structure

- `server/app.js`: authenticated administration, public event APIs, and scoring.
- `server/store.js`: PostgreSQL pool, transactions, shared locks, and cleanup.
- `server/migrate.js`, `server/migrations/`: explicit versioned schema migrations.
- `server/import-sqlite.js`, `server/legacy-store.js`: optional existing-data import.
- `server/auth.js`: password compatibility, Google verification, provider identities, sessions, and account deletion.
- `server/manage.js`: server-side operator promotion and explicit legacy-event assignment.
- `server/backup.js`: PostgreSQL custom-format dumps.
- `api/index.js`, `vercel.json`: hosted API, frontend routing, and cleanup schedule.
- `.github/workflows/`: automated checks, opt-in deployment, and encrypted backups.
- `server/template.js`: editable sample questions and branding defaults.
- `src/main.jsx`: guest flow and host workspace.
- `src/GoogleSignIn.jsx`, `src/HostSettings.jsx`: Google sign-in, account settings, and operator tools.
- `src/styles.css`: responsive themes and layouts.

Events include a `gameType` field. Trivia is the only implemented game; future game types can share event branding, links, and administration while adding their own play and scoring handlers.

Cover photography is bundled locally from Unsplash: [The reception](https://images.unsplash.com/photo-1511795409834-ef04bbd61622), [Table for everyone](https://images.unsplash.com/photo-1519225421980-715cb0215aed), and [Garden ceremony](https://images.unsplash.com/photo-1523438885200-e635ba2c371e). The small fixed library uses the app's existing static hosting; it needs no per-user storage service. DM Sans and Libre Caslon Display are bundled locally through Fontsource, with their licenses in `public/` and system fallbacks. Guest pages do not request Google Fonts.
