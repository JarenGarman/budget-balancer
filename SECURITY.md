# Security policy

## Supported versions

Only the current version is supported. It is the latest commit on `main`, which is also the version
at <https://budget.garman.one/>. There are no older releases to fix.

If you host your own copy, update it from `main` to get security fixes.

## Report a vulnerability

**Do not open a public issue, pull request or discussion for a vulnerability.**

1. Open the [private report form](https://github.com/JarenGarman/budget-balancer/security/advisories/new).
   You need a GitHub account.
2. Describe the problem and its effect.
3. Give the steps to reproduce it. Include the browser and its version.
4. Submit the report. Only you and the maintainer can see it, unless one of you adds another person.

Do not include a real YNAB access token, a real share link or real financial data. Use invented
values. If a token of yours was exposed, remove the app's access in your YNAB account settings.

For a question about your data that is not a vulnerability, see the
[privacy policy](https://budget.garman.one/privacy).

## What to expect

One person maintains this project in their spare time, so there is no guaranteed response time.
There is no bug bounty.

The maintainer will:

- reply in the private report, and say if the report is accepted or give the reason if it is not
- fix an accepted vulnerability on `main`, which deploys to the live site
- publish a security advisory when users or people who host a copy must act
- credit you in the advisory, unless you ask not to be named.

Please keep the problem private until the fix is live.

## Scope

In scope:

- the code in this repository
- the live site at <https://budget.garman.one/>
- the build and deploy workflows in `.github/workflows/`.

These are examples of problems to report:

- a way to read or leak the YNAB access token, the saved setup or plan data
- script injection, for example through a share link, a setup file or a YNAB category name
- a way to get past the sign-in `state` check or the Content-Security-Policy
- a request that sends user data to a host other than `api.ynab.com`
- a token, an amount or other user data in the console logs
- a way to change the deployed site without a merge to `main`.

Out of scope:

- YNAB and Cloudflare services. Report those problems to YNAB or Cloudflare.
- Attacks that need a compromised device, browser or browser extension.
- Denial of service, spam and social engineering. Do not test these.
- Scanner output that does not show a real effect on this app.

Test only with your own YNAB account and your own data. Where you can, test a local copy
([README](README.md#setup)) and not the live site.

## Security design

The app has no backend and no user accounts of its own.

- **Read-only access:** the app asks YNAB for the `read-only` scope, so YNAB refuses every write
  ([ADR 0002](docs/adr/0002-oauth-implicit-read-only.md)).
- **Short-lived token:** the app keeps the token in memory and `sessionStorage` for 2 hours at most.
- **Content-Security-Policy:** the page runs scripts only from its own site and connects only to
  `api.ynab.com` ([`public/_headers`](public/_headers)).
- **Validated input:** the app validates YNAB responses, share links and setup files before it uses
  them.
- **Limited logs:** the logger writes only the events and fields on its allowlist
  ([ADR 0014](docs/adr/0014-structured-console-logger.md)).

### Known limits

These are accepted decisions. Report one only if you find an effect that is not described here.

- A share link holds the setup, which includes income amounts, in a form that anyone with the link
  can read. The link can stay in browser history and in chats
  ([ADR 0004](docs/adr/0004-setup-sharing.md)).
- The setup in `localStorage` is not encrypted. A person who can use your browser profile can read
  it. **Delete my data on this device** removes it.
- The YNAB client ID is public. It is not a secret.
