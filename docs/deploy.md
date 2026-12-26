# Deploy

The site is an assets-only Cloudflare Worker that serves `dist/` (see
[ADR 0008](adr/0008-cloudflare-workers-static-assets.md)). `public/_headers` sets the
Content-Security-Policy and other security headers; `pnpm preview` and the e2e tests serve the
same headers, but Vite replaces `Cache-Control` on most HTML pages.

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
3. In Cloudflare, turn off the functions that add a script to the HTML
   ([ADR 0027](adr/0027-no-transform-on-the-html-pages.md)). The bot settings apply to the full
   domain, so all other sites on that domain also lose this protection.
   - In **Web Analytics → Manage site**, select **Disable**.
   - In **Security → Settings**, turn off **Bot fight mode** and, if it is there, **JS detections**.
   - If **JS detections** is not there, set `enable_js` to `false` with the
     [Bot Management API](https://developers.cloudflare.com/api/resources/bot_management/). This
     setting can stay on after you turn off **Bot fight mode**.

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

## Check for scripts that are not in the build

Cloudflare can add a script to the HTML ([ADR 0027](adr/0027-no-transform-on-the-html-pages.md)). A
dashboard setting can change this without a deploy. After you deploy or change a Cloudflare setting,
list the scripts:

```bash
for path in / /privacy /any/path; do
  echo "$path"
  curl -fsS "https://budget.example.com$path" | grep -oi '<script[^>]*>'
done
```

`/` and `/any/path` must each show one script, `/assets/main-<hash>.js`. `/privacy` must show none. If
`curl` shows an error, the check is not complete. If there is another script, look for the setting
that adds it. An inline `<script>` can come from `enable_js` (see
[Before the first deploy](#before-the-first-deploy)).

Then check that Cloudflare still compresses the JavaScript. The command must show a
`content-encoding` line:

```bash
js=$(curl -fsS https://budget.example.com/ | grep -o '/assets/main-[^"]*\.js')
curl -fsS -o /dev/null -D - -H 'Accept-Encoding: gzip, br' "https://budget.example.com$js" |
  grep -i content-encoding
```
