# ADR 0012: Parse YNAB categories one by one

- Status: accepted (replaces the 2026-12-05 "whole call fails" decision in Task 4 of the plan)
- Date: 2026-12-08

## Context

The YNAB client validated the whole categories response at once, so one malformed category
failed the load for the entire plan. The user saw "YNAB sent data this app cannot read" and
could not use the app at all until YNAB's data changed. The rule behind it was that no goal may
drop silently out of the math.

## Decision

- Each category is validated on its own. One that fails is left out of the plan's categories.
  Its ID, its name and the path of the field that failed go in the `skipped` list, but none of
  its values. The envelope (the response, the group list and each group's own fields)
  is still validated as a whole, and a failure there still fails the call.
- `listCategories` returns `{ categories, skipped }`. Each `skipped` entry is
  `{ id, name, field }`; any of them is `null` when YNAB sent nothing readable for it. A skipped category is not listed if the
  app would drop it anyway: it sits in a hidden, deleted or internal group, or in "Credit Card
  Payments", or its own raw `hidden`, `deleted` or `internal` flag is `true`. (Superseded in
  part by PR #61, issue #60: a group's `internal` flag no longer counts, because YNAB sets it on
  ordinary groups.)
- The Workspace names the skipped categories and the field that failed in a notice, which a
  status line reads out. It shows names, never amounts.
- An import treats skipped IDs as live, so the settings for a skipped category are kept.

No goal drops silently: a skipped one is named on screen.

## Consequences

- One malformed category no longer blocks the plan. The rest loads, and the notice says what
  is missing from the totals.
- The 50/30/20 totals leave out the skipped categories until YNAB sends them in a valid form.
  The notice says so.
- A skipped category keeps its tag and settings. They apply again as soon as the category
  reads.
- `invalid_response` now covers only the envelope, so its `detail` never holds a category
  name.

## Alternatives

- **Keep failing the whole call:** this is safe for the math, but one bad field blocks every
  category in the plan.
- **Skip without telling the user:** this breaks the rule that no goal drops silently.
- **Keep the category with its bad fields set to `null`:** a goal with a `null` target shows as
  $0, and the user cannot tell that from a real $0 goal.
