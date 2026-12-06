# ADR 0002: OAuth implicit grant with the read-only scope

- Status: accepted
- Date: 2026-12-05

## Context

Budget Balancer only reads from YNAB. It is a static site with no server, so it cannot keep a
client secret. YNAB offers three ways to get a token: a personal access token, the OAuth
authorization code grant, and the OAuth implicit grant. A personal access token cannot be
limited to read-only. With the `read-only` scope, YNAB answers every write with `403`.

## Decision

- Use the **OAuth implicit grant** (`response_type=token`) with **`scope=read-only`**.
- Send a random `state` (from `crypto.randomUUID`), keep it in `sessionStorage`, and use each
  saved state at most once. A callback is rejected before its token or error is read when
  its `state` is missing from the fragment, no state was saved, or the two differ. The YNAB
  docs do not show `state` or `error` in the implicit redirect, so the app follows RFC 6749
  §4.2.2; a real login must confirm this.
- Keep the token in memory and `sessionStorage` only, never `localStorage`, with its expiry.
  YNAB documents a 2-hour lifetime but does not promise `expires_in` in the fragment, so the
  app uses `expires_in` when present and 2 hours when absent. It never trusts more than 2
  hours, and an `expires_in` that is not a positive whole number rejects the callback.
- Personal access tokens are not supported.

## Alternatives

- **Personal access token:** simplest, but has full write access, and the user would paste a
  long-lived secret into a web page.
- **Authorization code grant (with PKCE):** gives refresh tokens, but YNAB documents it for
  apps that hold a client secret, which needs a server. The implicit grant fits a static site.

## Consequences

- No code path can change the user's budget, even with a bug: YNAB enforces the scope.
- Users reconnect every 2 hours; there is no refresh token. The app keeps the preview across
  reconnects.
- The token is in the URL fragment on return. The fragment is never sent to a server, and
  the app must remove it from the address bar with `history.replaceState` as soon as it is
  read.
- The client ID is public. It comes from `VITE_YNAB_CLIENT_ID` at build time.
- **Risk:** a new YNAB OAuth app starts in restricted mode, limited to 25 access tokens for
  users other than the app's owner. The limit counts tokens, not users, and YNAB does not say
  whether it resets. Every 2-hour reconnect issues a new token, so the second user may reach it
  within days. Lifting the limit needs YNAB to review the app.
