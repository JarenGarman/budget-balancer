# ADR 0011: Deploy from CI on every push to main

- Status: accepted
- Date: 2026-12-08

## Context

ADR 0008 made each deploy a manual `wrangler deploy` that the owner runs. Issue #48 asks for a
merge to `main` to deploy the site by itself. A merge already needs the owner's go-ahead and
passing CI, so merging is the approval. A deploy must never ship a build that failed a check, or
a build without the YNAB client ID, because that site cannot sign in.

## Decision

A `deploy` job in `.github/workflows/ci.yml`:

- runs only on a push to `main`, after `check` and `audit` pass (`needs`);
- uses the GitHub environment `production`, limited to the `main` branch. It holds the secrets
  `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` and the variable `VITE_YNAB_CLIENT_ID`;
- builds again with the client ID and fails if the variable is empty. `check`'s `dist/` has no
  client ID, so the job does not reuse it;
- deploys with `pnpm exec wrangler deploy`, the Wrangler version in the lockfile.

The workflow cancels a stale run on a new push except on `main`, and the deploy job has its own
concurrency group with `cancel-in-progress: false`. So a deploy is never cut off halfway. With
GitHub's default `queue: single`, a newer waiting run replaces an older waiting one, so the
newest commit on `main` is the one that deploys.

Checked on GitHub's and Cloudflare's docs on 2026-12-08: `cancel-in-progress` accepts an
expression using the `github` context; `environment` accepts `name` and `url`; Cloudflare's
GitHub Actions guide uses the secrets `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` and a
token with the "Edit Cloudflare Workers" permissions, scoped down as far as possible.

## Alternatives

- **Cloudflare Workers Builds (connect the repository in the dashboard):** no secrets in GitHub,
  but it builds and deploys on its own, without waiting for this repository's checks.
- **`cloudflare/wrangler-action`:** one more third-party action; `pnpm exec wrangler deploy`
  does the same with the Wrangler version the lockfile pins.
- **Keep deploying by hand:** no secrets outside the owner's machine, but `main` and the live
  site drift apart until someone remembers to deploy.

## Consequences

- The Cloudflare API token lives in GitHub. Scope it to the one account and the `garman.one`
  zone; the custom domain route needs the zone.
- Merging to `main` deploys to production. Rules on `main` should require a pull request and
  the `check` and `audit` checks.
- The manual command in README → Deploy still works, for a redeploy or if CI is down.
