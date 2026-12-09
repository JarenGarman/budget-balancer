# ADR 0012: Parse YNAB categories one by one

- Status: accepted (replaces the 2026-12-05 "whole call fails" decision in Task 4 of the plan)
- Date: 2026-12-08

## Context

The YNAB client validated the whole categories response at once, so one malformed category
failed the load for the entire plan. The user saw "YNAB sent data this app cannot read" and
could not use the app at all until YNAB's data changed. The rule behind it was that no goal may
drop silently out of the math.

## Decision

- Each category is validated on its own. One that fails is left out of the plan's categories,
  and its name is kept. The envelope (the response, the group list and each group's own fields)
  is still validated as a whole, and a failure there still fails the call.
- `listCategories` returns `{ categories, skipped }`. `skipped` lists the names of the left-out
  categories, or `null` for one with no readable name. A skipped category is not listed if the
  app would drop it anyway: it sits in a hidden, deleted or internal group, or in "Credit Card
  Payments", or its own raw `hidden`, `deleted` or `internal` flag is `true`.
- The Workspace names the skipped categories in a notice. It shows names, never amounts.

No goal drops silently: a skipped one is named on screen.

## Alternatives

- **Keep failing the whole call:** this is safe for the math, but one bad field blocks every
  category in the plan.
- **Skip without telling the user:** this breaks the rule that no goal drops silently.
- **Keep the category with its bad fields set to `null`:** a goal with a `null` target shows as
  $0, and the user cannot tell that from a real $0 goal.
