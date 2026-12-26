# Budget Balancer 50/30/20

A personal, read-only tool for people who plan with [YNAB](https://www.ynab.com). It reads the goals
(targets) on a plan's categories, shows how they split across **Needs / Wants / Savings**
against the 50/30/20 rule, suggests tier-weighted goal changes, and gives you a checklist
of changes to make by hand in YNAB.

It never writes to YNAB: it uses an OAuth token that YNAB itself limits to read-only.
It is a static site with no backend. Your data goes only between your browser and
`api.ynab.com`.

The [privacy policy](privacy.html) is served at `/privacy.html`. Users can delete everything the
app keeps with **Delete my data on this device** (Connect screen or Setup).

Budget Balancer is an independent project. It is not affiliated, associated, or in any way
officially connected with YNAB, which does not endorse it. The names YNAB and You Need A Budget
are registered trademarks of YNAB. Every page carries YNAB's required attribution in its footer
([ADR 0010](docs/adr/0010-static-attribution-footer.md)), and the app uses no YNAB logo or
artwork.

## Setup

Requirements: Node (version in [`.nvmrc`](.nvmrc)) and pnpm 12 (version in
`package.json` → `packageManager`).

```bash
nvm use
pnpm install
cp .env.example .env
```

### Register a YNAB OAuth application

1. In YNAB, open **Account Settings → Developer Settings → New Application**.
2. Add the redirect URIs `http://localhost:5173/` and your production URL.
3. Copy the **Client ID** into `.env` as `VITE_YNAB_CLIENT_ID`.

A new OAuth app stays in YNAB's "restricted mode" until reviewed. In that mode it can
issue only 25 access tokens to users other than you, and every 2-hour reconnect uses one
(see [ADR 0002](docs/adr/0002-oauth-implicit-read-only.md)).

Login needs a secure context (`crypto.randomUUID`): use `http://localhost:5173/` or HTTPS.
Opening the dev server by LAN IP address, for example from a phone, will not work.

## Run

```bash
pnpm dev       # http://localhost:5173/
pnpm build     # static files in dist/
pnpm preview   # serve dist/ locally
```

## Test

```bash
pnpm test           # unit tests (Vitest)
pnpm coverage       # unit tests with coverage (80% line floor)
pnpm e2e            # Playwright: WebKit at iPhone 17 / 17 Pro Max, Chromium desktop
pnpm guide:images   # images of the user guide, in docs/guide/images/
pnpm check          # type check, svelte-check, lint, format check, coverage, build
```

Before the first e2e run: `pnpm exec playwright install webkit chromium`. The e2e tests
never reach YNAB: they answer its API from `tests/fixtures/` and stand in for its login page.

`pnpm guide:images` uses the same browsers and the same stand-in for YNAB, with an invented household. Commit
only images that Linux made. On any other system, the script writes them to `test-results/guide-images/`
([ADR 0024](docs/adr/0024-user-guide-in-the-repo-with-images-from-a-script.md)).

## Deploy

The site is an assets-only Cloudflare Worker that serves `dist/` (see
[ADR 0008](docs/adr/0008-cloudflare-workers-static-assets.md)). `public/_headers` sets the
Content-Security-Policy and other security headers; `pnpm preview` and the e2e tests serve the
same headers.

Production: <https://budget.garman.one/>, with the privacy policy at
<https://budget.garman.one/privacy> (Cloudflare redirects `/privacy.html` there). First
deployed 2026-12-08.

Every push to `main` deploys once the `check` and `audit` jobs pass: the `deploy` job in
[`ci.yml`](.github/workflows/ci.yml) builds with the production client ID and runs
`wrangler deploy` ([ADR 0011](docs/adr/0011-deploy-from-ci-on-main.md)).

One-time setup for automatic deploys:

1. In Cloudflare, open **My Profile → API Tokens → Create Token** and use the **Edit Cloudflare
   Workers** template. Limit it to your account and to the zone of your domain (the custom
   domain route needs the zone).
2. In GitHub, open **Settings → Environments**, create `production`, and under **Deployment
   branches and tags** allow only `main`.
3. In that environment, add the secrets `CLOUDFLARE_API_TOKEN` (the token) and
   `CLOUDFLARE_ACCOUNT_ID` (from the Cloudflare account overview), and the variable
   `VITE_YNAB_CLIENT_ID` (the production client ID). The deploy fails if the variable is missing.
4. In **Settings → Rules**, require a pull request and the `check`, `audit`, `actions-lock` and
   `pr-title` checks on `main`: a merge is a deploy, and the PR title becomes the commit subject.

Before the first deploy:

1. In [`wrangler.jsonc`](wrangler.jsonc), add your subdomain as a custom domain:
   `"routes": [{ "pattern": "budget.example.com", "custom_domain": true }]`. The domain's DNS
   must be on Cloudflare.
2. In YNAB's developer settings, add `https://budget.example.com/` (your subdomain, with the
   trailing slash) as a redirect URI of your OAuth application.

To deploy by hand (a redeploy, or when CI is down), put the client ID in `.env` (see
[Setup](#setup)), sign in with `pnpm exec wrangler login`, then:

```bash
pnpm build && pnpm exec wrangler deploy
```

To check the configuration without uploading anything, run `pnpm exec wrangler deploy --dry-run`
after a build (CI does this).

After deploying, check that a deep link also carries the security headers:

```bash
curl -sI https://budget.example.com/any/path | grep -i content-security-policy
```

## Configuration

| Variable                | Where                                | Purpose                                  |
| ----------------------- | ------------------------------------ | ---------------------------------------- |
| `VITE_YNAB_CLIENT_ID`   | `.env`; `production` environment var | Client ID of your YNAB OAuth application |
| `CLOUDFLARE_API_TOKEN`  | `production` environment secret      | Lets CI deploy the Worker                |
| `CLOUDFLARE_ACCOUNT_ID` | `production` environment secret      | Cloudflare account CI deploys to         |

`.env` is gitignored. `.env.example` lists every `.env` variable.

## Dependencies

`pnpm-lock.yaml` locks the packages, and `.github/workflows/actions.lock` locks the GitHub Actions.
Dependabot opens weekly update PRs
([ADR 0016](docs/adr/0016-lock-actions-and-dependabot.md)). After you change a `uses:` line in a
workflow, update the lockfile:

```bash
gh extension install github/gh-actions-lock   # once
gh actions-lock
```

## Security

To report a vulnerability, follow the [security policy](SECURITY.md). Do not open a public issue.

## Design decisions

See [`docs/adr/`](docs/adr/).

## License

[MIT](LICENSE)
