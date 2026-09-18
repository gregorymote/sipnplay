# Security Review - September 18, 2026

## Follow-up hardening

The runtime and backup database roles have now been provisioned and verified
against production using certificate-validated TLS. They have no role/database
creation, table ownership, inherited privileged memberships, or RLS bypass.
Runtime DDL is denied; backup writes are denied. Vercel now serves production
using `sipnplay_runtime`; migrations retain their separate owner login.
Migration commands reapply grants to newly introduced tables.

An age-encrypted production backup was restored into a network-isolated,
disposable PostgreSQL 18 container, and counts matched across all 12 tables.
Only ciphertext was written to a host file; the restore container was removed.
GitHub has a read-only backup credential and the public encryption recipient,
not the private recovery identity. Daily seven-day-retention backups are enabled.
The private identity still needs to be placed in the owner's password manager;
a local copy alone is not sufficient disaster-recovery key escrow.
Neon's configured restore-history window is six hours (21,600 seconds); the
daily encrypted backups provide a separate, longer recovery history.

This follow-up also adds an enforced Content Security Policy, camera/microphone/
location restrictions, a Google-compatible opener policy, immutable Action SHA
pins, and six-hourly public health checks. Browser tests run with the same CSP
and explicitly test that injected inline scripts cannot execute. Account-provider
MFA, workflow notification preferences, paid branch protections, distributed
abuse controls, and periodic restore drills remain operator follow-ups. The
original findings below document the initial review rather than current status.

Follow-up verification: 14 API/database tests and 18 browser tests passed;
`npm audit` reported zero known vulnerabilities. A Gitleaks scan of committed
history found only four verified false positives for the public `ownership_v1`
migration marker. Only those exact historical fingerprints are excluded, and
the pinned scanner now runs in CI. No scanner can guarantee that history is
free of every kind of credential.

Production rollout passed CI and smoke checks (run `35398231836`). A fresh
live health request was observed executing as `sipnplay_runtime`. Google's
client library and sign-in frame loaded under the enforced CSP with no policy
violations; its nonce cookie was Secure, HttpOnly, and SameSite=Strict. A real
Google account sign-in still merits an owner smoke test. The first GitHub backup
run (`35397855745`) succeeded and its downloaded artifact decrypted with the
local recovery identity. The first health-check run (`35399009018`) also passed.

## Scope and limitations

Source review, local API and browser regression tests, dependency advisories,
GitHub configuration, and read-only production database metadata. No guest
questions, answers, account emails, or guest-book messages were inspected in
production. This is not an independent penetration test or a security guarantee.

## Remaining findings

1. **High: confirm and restrict the production database runtime role.** The
   provisioning scripts use `neondb_owner`. An authenticated metadata check
   confirms that role owns the tables and has `CREATEROLE`, `CREATEDB`, and
   `BYPASSRLS`. Vercel redacts the runtime secret, so its current identity could
   not be independently confirmed. If it still uses the provisioned owner, an
   application compromise has unnecessary database privileges. Create a separate
   non-owner runtime role with only required table/sequence access; keep DDL
   credentials exclusively in the migration pipeline. Test permissions and
   future migration grants before switching production. RLS is not enabled;
   tenant isolation currently depends on application ownership checks.

2. **Medium: backup recovery is not operationally verified.** The encrypted
   backup workflow exists, but `ENABLE_DATABASE_BACKUPS` is not enabled. No
   recovery drill was performed, and the Neon restore window was not verified.
   Configure backup credentials, escrow the encryption key outside GitHub, enable
   scheduled backups, and restore one into an isolated database. Encryption
   without a recoverable key is not a recovery plan.

3. **Medium: existing links and guest disclosure.** One existing production
   event uses the old 24-bit random link suffix. Existing URLs were deliberately
   not rotated because printed QR codes could break. Enable the new passcode
   option for personal events. Passcodes are optional, so existing events remain
   accessible to anyone with their link until the owner enables protection.
   Authorized guests can still copy content or forward both link and passcode.
   Do not store sensitive personal information in trivia questions.

4. **Medium: repository protection is limited.** GitHub refused the branch
   protection API with an upgrade/public-repository requirement for this private
   repository. CI checks run, but enforced protected-branch review was not
   established. Keep the repository private; consider an appropriate paid plan
   for required reviews/checks. Account MFA and recovery methods for GitHub,
   Vercel, Neon, Cloudflare, and Google were not verified in this review.

5. **Defense in depth:** a tested Content Security Policy, tighter infrastructure
   abuse controls, alerting, and dependency-action SHA pinning remain follow-up
   work. Existing rate limits are per user/IP and can be bypassed with many IPs;
   guests on shared venue Wi-Fi also share some limits. There was no production
   load test or destructive testing.

## Remediations in this batch

- Optional guest passcodes enforced on event metadata, gameplay, results,
  leaderboard, reporting, and guest-book APIs, not just the UI.
- Salted scrypt passcode hashes; random, hashed server-side access sessions;
  HttpOnly, SameSite=Strict, Secure-in-production event cookies lasting seven days.
  Rotating or removing a passcode revokes previous guest access sessions.
- Passcode hashes excluded from management responses; copied events retain
  protection without copying guest access sessions.
- New and duplicated events use 128-bit random link suffixes.
- Rate limiting for unlock attempts and event metadata requests.
- No-index response headers for guest event routes and APIs. These discourage
  indexing but are not authorization controls.
- Database error details no longer logged by the API error handler.
- Publishing warning and privacy notice updated for actual guest visibility.
- GitHub vulnerability alerts and automated security-fix PRs enabled. They were
  previously disabled despite version-update PRs being configured.
- CI now fails on npm advisories rated high or critical.

## Verification

- `npm audit --json`: zero known advisories in the installed dependency tree.
- GitHub Dependabot security alerts: empty after enabling alerts.
- Five open version-update PRs: Vite 8, Lucide 1, and three GitHub Actions v7
  upgrades. These are not evidence of known vulnerabilities in the current
  versions. Major upgrades remain separate compatibility work; they were not
  silently merged during this security patch.
- Regression coverage includes cross-owner access, Google nonce/replay/account
  linking, server-side scoring, concurrent writes, guest-book access and CSV
  safety, passcode API gating, hash redaction, revocation, and removal.
- Browser coverage includes the mobile passcode gate and protected deep links.
- Production database metadata audit used a provisioning credential, not an
  unredacted runtime secret. The client socket confirmed certificate-authorized
  TLS 1.3. `pg_stat_ssl` showed false behind the proxy, which does not describe
  the verified client-to-Neon TLS connection.
- No `.env`, `.vercel`, or local database files are tracked in the current tree.
  This is not a comprehensive historical secret scan.

## Existing controls reviewed

Owner-scoped management queries, verified Google identity and nonce binding,
hashed host sessions, HTTP-only host cookies, same-origin JSON mutations,
parameterized queries, escaped React text, allowlisted branding assets, body and
event quotas, server-computed scores, and guest-book export formula escaping.
Passing tests support these specific paths; they cannot prove the absence of
all vulnerabilities.
