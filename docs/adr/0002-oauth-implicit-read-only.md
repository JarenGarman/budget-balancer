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
  saved state at most once. A callback whose `state` is missing or different is rejected
  before its token or error is read.
- Keep the token in memory and `sessionStorage` only, never `localStorage`, with its expiry.
  YNAB documents a 2-hour lifetime but does not promise `expires_in` in the fragment, so the
  app uses `expires_in` when present and 2 hours when absent.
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
- The token is in the URL fragment on return. The app removes it with
  `history.replaceState` (Task 10), and the fragment is never sent to a server.
- The client ID is public. It comes from `VITE_YNAB_CLIENT_ID` at build time.
- A new YNAB OAuth app starts in restricted mode (25 tokens for users other than the owner),
  which is enough for this app's two users.
