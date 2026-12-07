# Budget Balancer 50/30/20

A personal, read-only companion to [YNAB](https://www.ynab.com). It reads the goals
(targets) on a plan's categories, shows how they split across **Needs / Wants / Savings**
against the 50/30/20 rule, suggests tier-weighted goal changes, and gives you a checklist
of changes to make by hand in YNAB.

It never writes to YNAB: it uses an OAuth token that YNAB itself limits to read-only.
It is a static site with no backend. Your data goes only between your browser and
`api.ynab.com`.

> Status: early development. You can connect to YNAB and choose a plan; the split,
> income and suggestions screens are still to come.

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
pnpm test        # unit tests (Vitest)
pnpm coverage    # unit tests with coverage (80% line floor)
pnpm e2e         # Playwright: WebKit at iPhone 17 / 17 Pro Max, Chromium desktop
pnpm check       # type check, svelte-check, lint, format check, coverage, build
```

Before the first e2e run: `pnpm exec playwright install webkit chromium`. The e2e tests
never reach YNAB: they answer its API from `tests/fixtures/` and stand in for its login page.

## Configuration

| Variable              | Where  | Purpose                                  |
| --------------------- | ------ | ---------------------------------------- |
| `VITE_YNAB_CLIENT_ID` | `.env` | Client ID of your YNAB OAuth application |

`.env` is gitignored. `.env.example` lists every variable.

## Design decisions

See [`docs/adr/`](docs/adr/).

## License

[MIT](LICENSE)
