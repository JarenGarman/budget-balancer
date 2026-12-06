# ADR 0004: Share the setup by link fragment or file, with a versioned schema

- Status: accepted
- Date: 2026-12-06

## Context

Two people use the app on their own phones and set it up together once. The setup (tags,
tiers, locks, minimums, planning amounts for balance goals, weights, target shares and income
sources) must reach the second device. The app has no backend and must send nothing to any host but YNAB. The setup holds
income amounts, so it is private.

## Decision

- **Storage:** each device keeps the setup and the preview in `localStorage`, one entry each
  per plan (`bb:setup:<planId>`, `bb:preview:<planId>`). The token stays in `sessionStorage`
  (ADR 0002) and is never part of the setup.
- **Share link:** the setup JSON, compressed with `CompressionStream('deflate-raw')` and
  base64url-encoded, goes in the URL fragment as `#setup=…`. Browsers never send the
  fragment to the server, so the setup does not reach Cloudflare.
- **Setup file:** the same JSON, pretty-printed, as a `.json` file. It moves by AirDrop, the
  share sheet or iCloud Drive, and it is also the backup.
- **Schema version:** the JSON has `version: 1`. Import checks the version first and then
  validates every field with Valibot, to the limits the domain functions enforce plus upper
  bounds far above any real household's (100 million per amount, 366 paychecks a year, a
  weight of 1,000,000), so a setup that imports never makes them overflow. An import fails as
  `corrupt` (cannot be read), `unsupported_version` (a higher version, written by a newer
  build) or `invalid` (anything else wrong).
- **Writes are validated:** saving, sharing and exporting validate first and write only the
  setup's own fields, so a bad value fails where it is written and nothing extra leaks.
- **Size cap:** a link may inflate to at most 1 MiB, so a crafted link cannot make the page
  allocate gigabytes.
- **Stale IDs:** the caller runs `reconcile` on an imported setup. It sets the setup's plan to
  the current plan and drops and counts category IDs that are not in it, so the user sees
  "3 categories no longer apply" rather than settings that do nothing.
- **Bad stored data:** an entry that cannot be used loads as the default with a `problem`
  (`corrupt`, `invalid`, `unsupported_version` or `other_plan`), and is left in place. It may
  be a newer build's setup, and removing it would lose it.

## Alternatives

- **Tags in YNAB category notes:** syncs through YNAB itself, but needs write access (the
  app is read-only by design) or manual note editing, and the income setup would still need
  another channel.
- **Query string instead of fragment:** would send the setup to the server on every load.
- **A small sync backend:** live sync, but it adds accounts, hosting and a place where
  financial data is stored. Both are non-goals.

## Consequences

- No live sync: when one person changes the setup, they share it again.
- A share link holds the household's income in plain (compressed) form. Anyone who has the
  link can read it. The UI should say so where it offers the link.
- The next save replaces a stored entry that loaded with a problem. The app must warn the
  user before saving over it, or an older cached build would erase a newer build's setup.
- A share link stays in browser history and in any chat it was sent through.
- A future schema change needs a new version number and, if old links must keep working, a
  migration from version 1.
