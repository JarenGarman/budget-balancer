# ADR 0006: Preview proposals, change list done items and hand-edit rounding

- Status: accepted
- Date: 2026-12-07 (revised the same day after PR #34's reviews)

## Context

The change list (Task 13, spec §5.8) shows each goal change the preview proposes, for the user to
make by hand in YNAB. Task 9 stored the preview as a **monthly amount** per category. Building and
reviewing Task 13 showed what that costs:

1. **Done items vanish.** Once the user makes a change in YNAB, the goal matches the preview, so
   the item is no longer a change and drops out of the list. Nothing recorded what the goal had
   been, so it could not be "marked done automatically" as the spec says.
2. **Dated proposals drift.** A dated goal's monthly amount becomes a target through its months
   left and its funding, and both change every month. A target of $1,500 typed in December came
   back as about $1,457 in January.
3. **Some edits are lost.** For a dated goal funded past its target, every target up to the
   funded amount is the same monthly amount (0), so typing one changed nothing.
4. **Hand edits and rounding.** The change list rounded each proposed goal to the rounding unit,
   so a hand edit of `$50.50/week` would show as `$51/week`.
5. **Stale state.** Running suggestions again dropped items already made in YNAB, and a tick
   stayed on an item after a different value was typed in YNAB.

## Decision

- **Store proposals in YNAB's own terms.** The saved preview keeps, per category, the proposed
  goal as the user sets it in YNAB (`GoalProposal`: a repeating goal's amount, unit and repeat,
  or a dated goal's target and date), and in `from` the YNAB goal it started from. Monthly figures
  for the summary are worked out from the proposal when needed. A proposal therefore means the same
  thing every time it is read, and hand edits are stored exactly as typed. Nothing is deployed, so
  previews saved by the earlier build (monthly `amounts`) simply load as invalid.
- **Done in YNAB is derived, from `from`.** A category whose YNAB goal matches its proposal is
  listed, from where it started, as "Done in YNAB", with no checkbox, in any place. The user's own
  ticks are kept in `done` but count only while YNAB still has the `from` goal, so a different value
  typed in YNAB shows up as a change again. The plan's `autoDone` is not built.
- **Setting a proposal starts over only when it changes.** The same proposal again keeps its
  `from` and tick, so running suggestions again keeps changes already made in YNAB.
- **Hand edits must be whole rounding units**, the same rule suggestions follow. A hand edit that
  is not is refused with an inline error ("Enter whole dollars.").

## Alternatives

- **Keep monthly amounts and patch each case**: record each dated edit's months left and funding,
  refuse ambiguous edits, and special-case re-runs and ticks. Smaller, but the rules would be
  scattered, and the drift would only be worked around.
- **Let done items drop off the list.** Simpler, but the user loses sight of what they already
  applied, and "marked done automatically" would mean nothing.
- **Round hand edits silently**, or **keep cents whatever the unit**. Both were considered when
  amounts were monthly. With proposals stored as typed, cents could be kept exactly; the
  whole-unit rule stays so hand edits and suggestions follow one rounding rule.

## Consequences

- If YNAB's cadence or date for a goal changes after a proposal is made, the change list still
  shows the proposal in its own terms (for example `$55/month → $50/week`), and the hand-edit field
  starts from YNAB's current figure.
- A dated proposal on a goal that is no longer dated has no monthly amount, so the summary counts
  the goal at its current amount.
- When Task 14 makes the rounding unit a setting, suggestions and the hand-edit check follow it;
  the setting must be a positive integer.
