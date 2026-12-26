# Budget Balancer 50/30/20

**[Open the app](https://budget.garman.one/)** · **[Read the user guide](docs/guide/README.md)**

<img src="docs/guide/images/desktop.png" width="800" alt="The main screen on a computer. Three boards show the items in Needs, Wants and Savings by tier. At the right, the summary compares the split of 54%, 34% and 12% with a preview of 50%, 30% and 20%, above the list of changes.">

A personal, read-only tool for people who plan with [YNAB](https://www.ynab.com). It reads the goals
(targets) on a plan's categories, shows how they split across **Needs / Wants / Savings**
against the 50/30/20 rule, suggests tier-weighted goal changes, and gives you a checklist
of changes to make by hand in YNAB.

To try it with no YNAB account, select **Try a sample plan** on the first screen. The
[tutorial](docs/guide/tutorial.md) uses that plan
([ADR 0025](docs/adr/0025-sample-plan-in-a-separate-store.md)).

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

`pnpm guide:images` uses the same browsers. The images of the tutorial show the sample plan of the app. The other
images show the same invented household through the stand-in for YNAB. Commit only images that Linux made. On any other system, the script writes them to `test-results/guide-images/`
([ADR 0024](docs/adr/0024-user-guide-in-the-repo-with-images-from-a-script.md)).

## Deploy

Every push to `main` deploys to <https://budget.garman.one/>. [Deploy](docs/deploy.md) has the one-time setup,
the steps to deploy by hand, and the check of the security headers.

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
