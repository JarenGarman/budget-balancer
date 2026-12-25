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
  and kept in `sessionStorage` under `bb:pending-share`. If `sessionStorage` refuses it, the link
  is kept in memory for that page instead, so holding a link never fails the app.
- Once a plan's categories load, the store decodes the held link and offers it: a summary and
  "Replace this device's setup?". Replacing or cancelling removes the held link. A link that
  cannot be read is reported and removed when the user dismisses the message. One import is
  offered at a time: a held link waits while a file import is open, and a file cannot be imported
  while a link waits for an answer.
- After each answer to a file import, the store offers the held link at once. "Replace setup"
  replaces and saves the setup first, so the question about the link is then about the setup of the
  file. If the decoder throws, because of a bug or in a browser without `DecompressionStream`, the
  setup of the file stays. The app then forgets the link and shows an error.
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
- A held link is offered again each time a plan's categories load in that tab (including a
  refresh of the same plan) until the user decides.
- A held link that only lives in memory is lost if the page is left, for example to sign in.
