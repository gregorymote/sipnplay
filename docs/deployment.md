# Deployment: Vercel + Neon

The app uses PostgreSQL for events, identities, sessions, attempts, and rate limits. React remains a Vite app. Vercel serves its static build and routes `/api/*` to one Express function. No file uploads or persistent application disk are needed.

## Local development

Requires Node 24 and PostgreSQL 14 or later (CI and the recommended hosted database use PostgreSQL 17).

1. Start the local database: `docker compose up -d --wait`.
2. Set `DATABASE_URL` and `TEST_DATABASE_URL` using the local examples in `.env.example`. Never point tests at production, even though tests use isolated schemas.
3. Run `npm ci` and `npm run db:migrate`.
4. Optionally import existing data with `npm run db:import -- data/sipnplay.sqlite` before creating accounts in PostgreSQL.
5. Run `npm run dev`.

For this existing workspace, local data has already been imported into a native PostgreSQL 14 cluster in the ignored `data/postgres/` directory on port 54329; `.env` points there. After a machine restart, start it with `/usr/lib/postgresql/14/bin/pg_ctl -D data/postgres -l data/postgres.log -o '-p 54329 -h 127.0.0.1 -k /tmp' start` before `npm run dev`. This cluster listens only on loopback and uses local trust authentication; it is for development only. Do not run the Compose database on that same port simultaneously. The original SQLite file remains available as a pre-migration copy.

Migrations are explicit, checksummed, transactional, and protected against simultaneous migration jobs. Never edit an applied migration; add the next numbered SQL file. Application startup and HTTP requests do not run migrations.

The import command snapshots SQLite (including committed WAL data), upgrades only that temporary snapshot, and imports in one PostgreSQL transaction. It preserves IDs, question sets, URLs, password hashes, sessions, and scores. It refuses a destination containing accounts, non-demo events, or attempts. The source SQLite file is not modified. Stop the old app during a real cutover so writes after the snapshot are not lost. Do not import into an already-live database.

## One-time hosted setup

1. Create a Neon project with PostgreSQL 17 or 18 in a region close to your Vercel function region. The current hosted project uses PostgreSQL 18. Use a separate project or branch for staging. Never give preview deployments production database credentials.
2. Create a Vercel project for this repository with Node 24. The checked-in configuration selects Vite and includes the API function. Link it once with the Vercel CLI or dashboard to obtain the project and organization IDs.
3. Add these **Production** environment variables in Vercel:
   - `DATABASE_URL`: Neon's pooled connection string, with its supplied TLS parameters. Keep this server-only, never `VITE_DATABASE_URL`.
   - `GOOGLE_CLIENT_ID`: your existing Google Web application client ID.
   - `CRON_SECRET`: a long random secret, for example `openssl rand -hex 32`.
   - `NODE_ENV=production` (normally set by the platform).
   - Optional event quotas and retention from `.env.example`.
4. Leave `BOOTSTRAP_TOKEN` unset for public Google signup. Do not set `COOKIE_SECURE=false` in production. The app trusts Vercel's overwritten forwarded IP header only when the platform sets `VERCEL=1`; other reverse proxies require an explicit trusted `TRUST_PROXY` configuration.
5. In Google Auth Platform, add the exact production HTTPS origin to Authorized JavaScript origins. Configure the app's audience/publication and privacy/support information. This flow needs no client secret. Test real sign-in from the final domain, not only a preview URL.
6. In GitHub, create a `production` environment, restrict it to `main`, and enable required deployment approval when available on your plan. Add environment secrets `VERCEL_TOKEN`, `VERCEL_ORG_ID`, `VERCEL_PROJECT_ID`, and `DIRECT_DATABASE_URL` (Neon's non-pooled TLS URL).
7. Add a **repository** variable `ENABLE_PRODUCTION_DEPLOY=true`. Add `APP_URL` to the production environment variables, e.g. `https://your-app.vercel.app`. This must be the public, unprotected guest domain for smoke checks.
8. Push to `main` or run **CI and Deploy** on `main`. After checks pass and any environment approval, it builds, migrates, deploys, and tests the public URL. Direct Vercel Git deployments are disabled in `vercel.json` so they cannot bypass CI.
9. Sign in yourself through Google, then run `npm run manage -- operator your-email@example.com` from a trusted terminal with the production database URL set. Public signup never grants operator access.

The repository does not provision accounts, set secrets, enable paid plans, or deploy until explicitly configured. Public deployment is an operator action. GitHub pull-request jobs have no production secrets and never run production migrations.

## Automation and cost controls

- CI runs formatting, all API/concurrency tests against a disposable PostgreSQL service, the production build, and Chromium browser tests. Failure screenshots expire after seven days.
- Production deploys run only after CI succeeds, are serialized, and are not cancelled midway through migrations. Use additive/backward-compatible migrations: the old application can still receive requests while migrations run. A failed deployment does not undo an applied migration.
- Vercel invokes `/api/cron/cleanup` once daily with `Authorization: Bearer <CRON_SECRET>`. Missing or incorrect secrets are rejected. Expired demo attempts are inaccessible immediately at 24 hours even when physical deletion waits for cleanup. Long-running Node deployments also clean every 15 minutes.
- Rate limits live in PostgreSQL and are shared across function instances; expired buckets are removed by cleanup. Guest mutations are serialized per event/host, not globally. Google account creation/linking uses an account lock to prevent duplicate identity/bootstrap races.
- Leaderboards refresh every 15 seconds while visible. Editor counts refresh every 30 seconds while visible. Hidden tabs do not poll. This lowers request and database usage, but an open visible page still consumes compute.
- Dependabot proposes weekly package and monthly GitHub Actions updates. It does not auto-merge them.
- Vercel Hobby permits personal noncommercial projects, not every service that happens to be free. Neon, Vercel, and GitHub Actions have separate free-tier quotas. Review current terms, enable usage notifications, and avoid attaching payment methods/upgrading without a budget decision.
- Standard GitHub runners are free for public repositories; private repositories draw from included minutes. Backup artifacts also use storage quota. Keep artifact retention short and disable the backup workflow when using another verified backup service.

References: [Vercel Vite/API hosting](https://vercel.com/docs/frameworks/frontend/vite), [Vercel Hobby usage](https://vercel.com/docs/limits/fair-use-guidelines), [Neon pooling](https://neon.com/docs/connect/connection-pooling), [Vercel daily cron limits](https://vercel.com/docs/cron-jobs/usage-and-pricing), [GitHub Actions usage](https://docs.github.com/en/actions/concepts/billing-and-usage).

## Dependency security maintenance

On December 13, 2026, compatible application dependency updates removed all
11 npm-audit flagged packages from the app's dependency tree. The resulting
lockfile reported zero known advisories, with 14 API/database tests and 18
browser tests passing. Minimum direct versions were raised to the tested
releases. Unnecessary major upgrades to Vite, Lucide, and Vercel Functions were
not required to resolve the application advisories.

Workflow actions are pinned to checkout 7.0.1, setup-node 7.2.0, and
upload-artifact 7.0.2 immutable commits. The deployment CLI is pinned to Vercel
69.1.0; its pull/build/prebuilt-deploy options were checked locally, but the
updated hosted workflow still needs a CI deployment run after these changes
are pushed.

The CLI is installed separately by npx and is **not covered by the application's
clean audit**. An isolated lockfile audit of Vercel 69.1.0 still reported 35
flagged packages (14 moderate, 20 high, one critical), including upstream tar,
undici, and Zod dependencies. A non-forced remediation trial on the suggested
65.x alternative did not produce a clean CLI tree either. These are unresolved
deployment-tool advisories, not proof that every affected feature is reachable
in our workflow. Do not claim the entire toolchain is vulnerability-free or
apply untested cross-major dependency overrides. Keep deployments restricted to
trusted main-branch code and monitor Vercel for patched releases. This patch
does not update the workstation's Node/npm installation or audit managed
platform operating systems.

## Backups and restoration

`npm run backup` uses `pg_dump` to write a private-mode custom-format dump to `backups/` (gitignored). Install a PostgreSQL client version at least as new as the server. Set `DIRECT_DATABASE_URL` for Neon. Local dumps are not encrypted; store them securely and never commit them.

For automated offsite backups:

1. Create a GitHub environment named `backups` with a direct, TLS-verified `DIRECT_DATABASE_URL` for the read-only `sipnplay_backup` role. Restrict this environment to `main`. Do not require interactive approval if unattended scheduling is desired.
2. Generate an age identity with `age-keygen -o recovery-key.txt` in a private directory. Keep the private identity in a password manager outside GitHub; losing it makes the backups unusable. Set repository variable `BACKUP_RECIPIENT` to its public recipient (`age-keygen -y recovery-key.txt`), and `ENABLE_DATABASE_BACKUPS=true`. Never upload the private identity to GitHub.
3. Run **Encrypted Database Backup** manually once. It uses PostgreSQL 18's `pg_dump` (compatible with PostgreSQL 17 and 18 servers), encrypts before uploading, and retains encrypted artifacts for seven days. Private account and guest data never appear in a plaintext artifact. Workflow logs and repository access should still be restricted.
4. Enable GitHub workflow failure notifications and periodically verify the scheduled run actually happens. Schedules may be delayed or disabled by the platform; this is not a guaranteed backup SLA.

Test restoration into a new empty staging database, never over production:

```sh
# Set PGDATABASE to the staging direct connection string in your shell environment.
set -o pipefail
age -d -i recovery-key.txt backup.dump.age | pg_restore --no-owner --no-acl --exit-on-error --dbname="$PGDATABASE"
```

Verify event counts, ownership, Google sign-in, and a complete guest game after restoring. Restore the app revision matching the backup before applying newer migrations. Account deletion/result expiry does not erase earlier backups; the seven-day artifact retention is a separate policy. Local encrypted copies require separate retention management. A production backup was successfully decrypted and restored into a network-isolated PostgreSQL 18 container on September 18, 2026, with all 12 table row counts matching. Repeat drills periodically; a database restore alone does not verify Google login or the full restored application.

### Database roles and monitoring

Production uses `sipnplay_runtime` for pooled app connections and `sipnplay_backup` for read-only direct backup connections. Neither owns tables or has role/database creation or RLS-bypass privileges. `neondb_owner` remains confined to deployment migrations and operator administration. `server/database-grants.js` reapplies table/sequence grants after migrations, including newly introduced tables; it does not grant runtime DDL, TRUNCATE, or migration-history writes. When provisioning another environment, create these SQL roles without privileged memberships, grant CONNECT, revoke PUBLIC CREATE on the app schema, and run the migration command as the schema owner. Never provision the app login through a console option that automatically grants elevated memberships.

The six-hourly Production Health Check validates public routes and authorization boundaries without submitting guest data. Enable GitHub Actions failure notifications for both health and backup workflows, and check them periodically. GitHub scheduling and notifications are not a guaranteed alerting SLA. Required branch protections remain unavailable on the current private-repository plan, and provider MFA/recovery settings still need account-owner verification.

## Before a real wedding

- Confirm the final public domain and generate fresh QR codes from that domain.
- When changing the public domain, update the canonical/social URLs in `about.html` and the URLs in `public/sitemap.xml` and `public/robots.txt`. The About page is a separate Vite HTML entry served at `/about`, including before JavaScript runs.
- Exercise real Google signup/sign-in and two-account isolation on the hosted service.
- Test guest play, resume, results, leaderboard, and deep-link refresh on mobile devices.
- Load-test the expected guest burst in staging; local concurrency tests are not a hosted capacity guarantee.
- Complete a backup/restore drill and configure external uptime checks and failure notifications. Avoid frequent database health checks that keep a free Neon instance awake unnecessarily.
- Complete the outstanding items for `/privacy` and `/terms`: follow [the legal launch checklist](legal-launch.md), supply a monitored support contact, confirm operator disclosures, and verify production retention. Visible draft notices and placeholders were removed at the owner's request; the missing privacy contact remains explicitly acknowledged on the Privacy page.
- Review the public-unlisted nature of event links and the limits of browser-based guest identity with hosts.
- Confirm Vercel Hobby eligibility and sufficient quota headroom for the event.

The current deployment pipeline reports smoke-test failure but does not automatically roll back a promoted deployment. Use Vercel's previous deployment rollback for application failures; database recovery requires the separately tested procedure above.
