# Deploy

The site is an assets-only Cloudflare Worker that serves `dist/` (see
[ADR 0008](adr/0008-cloudflare-workers-static-assets.md)). `public/_headers` sets the
Content-Security-Policy and other security headers; `pnpm preview` and the e2e tests serve the
same headers.

Production: <https://budget.garman.one/>, with the privacy policy at
<https://budget.garman.one/privacy> (Cloudflare redirects `/privacy.html` there). First
deployed 2026-12-08.

Every push to `main` deploys once the `check` and `audit` jobs pass: the `deploy` job in
[`ci.yml`](../.github/workflows/ci.yml) builds with the production client ID and runs
`wrangler deploy` ([ADR 0011](adr/0011-deploy-from-ci-on-main.md)).

## Set up automatic deploys

Do these steps one time:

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

## Before the first deploy

1. In [`wrangler.jsonc`](../wrangler.jsonc), add your subdomain as a custom domain:
   `"routes": [{ "pattern": "budget.example.com", "custom_domain": true }]`. The domain's DNS
   must be on Cloudflare.
2. In YNAB's developer settings, add `https://budget.example.com/` (your subdomain, with the
   trailing slash) as a redirect URI of your OAuth application.

## Deploy by hand

For a redeploy, or when CI is down, put the client ID in `.env` (see
[Setup](../README.md#setup)), sign in with `pnpm exec wrangler login`, then:

```bash
pnpm build && pnpm exec wrangler deploy
```

To check the configuration without uploading anything, run `pnpm exec wrangler deploy --dry-run`
after a build (CI does this).

## Check the security headers

After deploying, check that a deep link also carries the security headers:

```bash
curl -sI https://budget.example.com/any/path | grep -i content-security-policy
```
