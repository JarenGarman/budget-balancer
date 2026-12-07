# ADR 0007: Hold a share link in sessionStorage until a plan is open

- Status: accepted
- Date: 2026-12-07

## Context

A share link (ADR 0004) is usually opened on the second phone before that phone is connected to
YNAB. Connecting leaves the page for YNAB's login and comes back with the token in a new
fragment, so the `#setup=…` fragment is lost. Importing also needs the open plan's categories,
to drop and count settings for categories the plan does not have.

## Decision

- On page load, a `#setup=…` fragment is removed from the URL at once (as the OAuth fragment is)
  and kept in `sessionStorage` under `bb:pending-share`.
- Once a plan's categories load, the store decodes the held link and offers it: a summary and
  "Replace this device's setup?". Replacing or cancelling removes the held link. A link that
  cannot be read is reported and removed when the user dismisses the message.
- A link opened in a tab that already has the app (the fragment changes, no page load) goes
  through the same path.
- Replacing saves even over a saved setup that could not be loaded, since the user has just
  chosen to replace it.

The owner chose this on 2026-12-07.

## Alternatives

- **Ask the user to connect first and open the link again:** no new storage, but the spouse
  opens the link twice, and the first time it appears to do nothing useful.
- **Keep the fragment in the URL until the decision:** the link (which holds income) would stay
  in history and bookmarks longer, and it is still lost by the login redirect.

## Consequences

- `sessionStorage` holds one more entry (spec §5.11). It lives only as long as the tab, and holds
  nothing the link itself did not.
- A held link is offered again on every plan load in that tab until the user decides.
