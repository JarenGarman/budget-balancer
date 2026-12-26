# ADR 0008: Host on Cloudflare Workers static assets

- Status: accepted
- Date: 2026-12-07

## Context

The app is a static site (spec §3) on a subdomain of the owner's Cloudflare-managed domain. The
spec left Cloudflare Pages versus Workers static assets to the builder, after checking current
docs. It needs a strict Content-Security-Policy set by response headers (spec §5.11), and every
path must open the app.

## Decision

Deploy an assets-only Worker: `wrangler.jsonc` with `assets.directory: "./dist"`,
`not_found_handling: "single-page-application"` and no `main` script. Security headers live in
`public/_headers`, which Vite copies into `dist/`.

Checked on Cloudflare's docs on 2026-12-07:

- Workers static assets reads `_headers` from the assets directory and applies its rules to
  asset responses; the file itself is not served. Limits: 100 rules, 2,000 characters a line.
- An assets-only Worker needs `name`, `compatibility_date` and `assets.directory`; `main` is
  optional. A custom domain is a route with `custom_domain: true`.
- Cloudflare's Pages-to-Workers migration guide presents Workers as the platform with the
  broader feature set. Pages' remaining advantage, custom domains outside Cloudflare zones, does
  not apply: the owner's domain is on Cloudflare.

`vite preview` serves the same `_headers` file (`build/headers.ts`), so every e2e test runs under
the production policy, and `a11y.spec.ts` fails on any CSP violation. The reader accepts only the
syntax this project uses, joins repeated headers as Cloudflare does, does not serve `_headers`
itself, and throws on other syntax or past Cloudflare's limits, so the preview cannot quietly
differ from Cloudflare. ([ADR 0027](0027-no-transform-on-the-html-pages.md) adds one exception, for
`Cache-Control`.) CI runs `wrangler deploy --dry-run` to check the config without uploading.

## Alternatives

- **Cloudflare Pages:** also honours `_headers`, but Cloudflare publishes a guide for moving
  from Pages to Workers, not the reverse, and Pages offers nothing this app needs.
- **`wrangler dev` as the e2e server:** applies `_headers` with Cloudflare's own code, but adds a
  second local server, the Workers runtime (`workerd`), to every e2e run, and the docs do not say
  it applies `_headers` locally.
- **A Worker script that sets headers:** more code and a runtime to test, for headers a static
  file already sets.

## Consequences

- `wrangler` is a dev dependency. Its install scripts (`esbuild`, `workerd`) are denied in
  `pnpm-workspace.yaml`: an assets-only deploy runs neither.
- The docs do not say outright that `_headers` applies to the single-page-application fallback.
  After the first deploy, check the CSP header on a deep link (README → Deploy).
- Deploying is a manual step the owner runs or approves. (Superseded by
  [ADR 0011](0011-deploy-from-ci-on-main.md): a push to `main` deploys from CI.)

## As built

_As built (PR #47, issue #39):_ first deployed 2026-12-08 to the custom domain
`budget.garman.one`, set in `wrangler.jsonc`'s `routes`. A deep link (`/any/path`) returns the
full `_headers` set, so `_headers` does apply to the single-page-application fallback. Workers
static assets redirects `/privacy.html` to `/privacy` (307); the app's links to `/privacy.html`
still work through that redirect, and `/privacy` is the policy's public URL.
