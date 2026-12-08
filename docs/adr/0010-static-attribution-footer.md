# ADR 0010: Static HTML footer for YNAB's attribution

- Status: accepted
- Date: 2026-12-07

## Context

YNAB's API Terms of Service ("Attribution & Intellectual Property", https://api.ynab.com/#terms)
require a fixed statement that the app is not affiliated with YNAB and that YNAB's names are its
trademarks. Its OAuth app review (#24) checks for it. Issue #38 asks for that text on every
screen, with the privacy policy link. The app is a Svelte single-page app (`index.html`), and the
privacy policy is a second, script-free page (`privacy.html`, ADR 0009).

## Decision

- The footer is static HTML, identical in `index.html` (after `#app`, outside the Svelte app) and
  `privacy.html` (after `<main>`), styled by `.site-footer` in `src/app.css`.
- `src/footer.test.ts` parses both files and fails if either footer loses the verbatim text or
  either link, or if the two copies differ.

The owner chose this on 2026-12-07 (issue #38).

## Alternatives

- **A `Footer.svelte` component in `App.svelte`:** tested like the other components, but the
  policy page has no script, so it would still need a hand copy there. It would also miss the
  "needs storage" message that `main.ts` writes in place of the app, and any failure of the
  app's script.

## Consequences

- The attribution shows on every screen, before and without the app's script, and needs no CSP
  change.
- The markup exists twice; the unit test keeps the copies identical. Change both together.
- In the production build, Vite links `app.css` in each page's `<head>`, so the footer is styled
  even when the app's script fails. Only under `pnpm dev`, where the script injects the CSS, is
  it briefly unstyled.
