# Privacy and terms launch checklist

The `/privacy` and `/terms` pages are implementation-matched starting documents, not a legal opinion or a guarantee of compliance. They identify the service as independently operated from Virginia, United States. At the owner's request, visible draft notices and contact placeholders have been removed. The owner has deferred a public contact address and operator identity; the Privacy page explicitly acknowledges that a dedicated privacy contact is not yet available. These remain unresolved launch/compliance items, not completed requirements.

Outstanding follow-up:

- Create a monitored, service-specific support/privacy email address. A dedicated mailbox avoids exposing a personal email. Add it to both pages with a working `mailto:` link and replace the Privacy page's contact-unavailable notice.
- Confirm the legal operator identity and any address disclosures required for the audiences served. Do not imply that the product name is a registered company. Obtain jurisdiction-appropriate legal review; a brand and email may not satisfy every jurisdiction's identity requirements.
- Confirm the proposed eligibility policy: adult host accounts, guests aged 13 or older, and parental permission where required. Terms alone do not constitute age verification or a children's privacy compliance program. Define how reports of underage use are handled before enabling use by children.
- Verify production event retention settings, scheduled cleanup, hosting log retention, database recovery history, and any backup retention. The text describes current application defaults, not a guarantee of instantaneous deletion.
- Set up a process for access, correction, deletion, and other applicable privacy requests, including identity verification, exported guest-book copies, and any legally required appeals. There is no new privacy-request inbox or automated request workflow in this change.
- Review Google sign-in storage and provider settings in a real production browser, along with any future analytics or advertising. Decide whether consent tooling is required for the jurisdictions served. No consent banner has been added.
- Review international access, provider agreements and transfer safeguards as applicable. The draft does not claim GDPR certification, absolute security, or universal legal compliance.
- Confirm the legal text and publication date. Legal pages currently retain `noindex` and are omitted from the sitemap; they are directly accessible from the app. Revisit indexing after the outstanding disclosures are resolved.
- Add the published Privacy and Terms URLs to Google Auth Platform branding. These static pages work without login or JavaScript.
- If enforceable recorded acceptance/versioning is needed, add it deliberately to the account/guest flows. The current implementation provides visible notices and links, not a versioned consent or acceptance database.

## Implementation checked

- `server/auth.js`: Google identity data, password hashes for existing accounts, seven-day host cookies, ten-minute nonce cookies, account deletion.
- `server/app.js`: guest attempts, hashed rate-limit identifiers, reports, event ownership, configurable result retention (90-day default).
- `server/store.js`: periodic cleanup, including demo attempts older than 24 hours and results from closed events past their retention period.
- `src/main.jsx`: guest token in local storage; demo uses fictional leaderboard rows alongside the player's own server-stored attempt.
- `src/GuestBook.jsx` and guest-book routes: guest note editing/removal, host access, deletion and TXT/CSV exports; notes survive result cleanup.

## Reference guidance

- [FTC privacy and security guidance](https://www.ftc.gov/business-guidance/privacy-security): privacy statements must reflect actual practices.
- [Google OAuth policies](https://developers.google.com/identity/protocols/oauth2/policies): public homepage and policy links for production apps.
- [ICO storage and access guidance](https://ico.org.uk/for-organisations/direct-marketing-and-privacy-and-electronic-communications/guidance-on-the-use-of-storage-and-access-technologies/): assess cookies and similar storage by purpose and applicable rules.
