# ADR 0009: Serve the privacy policy as a static page

- Status: accepted
- Date: 2026-12-07

## Context

YNAB's OAuth Application Requirements (https://api.ynab.com/#oauth-requirements, last updated
2025-05-28) ask for a privacy policy that is shown prominently in the app and whose URL is entered
in YNAB's developer settings. Its reviewers open that URL directly. The app is a single-page
Svelte app with no router, served under a strict CSP (`script-src 'self'`, `style-src 'self'`).

## Decision

- The policy is `privacy.html`, a second Vite HTML entry (`build.rolldownOptions.input`) with no
  script. Vite bundles its stylesheets (`src/app.css`, `src/privacy.css`) as files on the same
  origin, so the page meets the CSP without changes.
- The app links it as `/privacy.html` from the Connect screen (before sign-in) and from Setup;
  the footer of #38 adds a link on every screen.
- Data deletion is a control in the app ("Delete my data on this device"), since the data lives
  only in the browser; the policy points to it and gives a contact address.

The owner chose this on 2026-12-07 (issue #37).

## Alternatives

- **A `#privacy` view inside the Svelte app:** tested like the rest of the app, but the page
  needs JavaScript to show anything, and a hash route adds routing for one page.

## Consequences

- The policy loads even if the app's script fails, and has a stable URL for YNAB.
- Its text is plain HTML: there are no unit tests for it, and e2e checks that it is served,
  linked, accessible and free of script. Keep it accurate by hand when spec §5.11 changes, and
  change its "Last updated" date with it.
- Cloudflare's default HTML handling may redirect `/privacy.html` to `/privacy`; both reach the
  page. Check the URL after the first deploy (#39) and register the one it settles on with YNAB.
