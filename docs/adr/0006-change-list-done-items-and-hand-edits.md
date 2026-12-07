# ADR 0006: Change list done items and hand-edit rounding

- Status: accepted
- Date: 2026-12-07

## Context

The change list (Task 13, spec §5.8) is built from the plan's categories and the preview: a
category is listed while its preview amount, rounded in the goal's own cadence, differs from its
YNAB goal. Two gaps showed up while building it.

1. **Done items vanish.** Once the user makes a change in YNAB and reloads, the YNAB goal
   matches the preview, so the item is no longer a change and drops out of the list. The spec
   says such an item is "marked done automatically", but the saved preview held only `amounts`,
   `handEdited` and `done`, so nothing recorded what the goal had been.
2. **Hand edits and rounding.** The preview stores monthly amounts, and the change list rounds
   each proposed goal to the rounding unit (whole dollars by default). A hand edit of
   `$50.50/week` would show as `$51/week`, not what the user typed.

## Decision

- **Persist where each item started.** The saved preview gains `listed`: for each change-list
  item, its YNAB goal in YNAB's terms (`$60/week`) when it was first listed. It is kept up to
  date by `relist` whenever preview amounts change: a category whose amount changes starts over
  (new `from`, not done). While a listed category's YNAB goal matches its preview, the item
  stays in the list as "Done in YNAB", with no checkbox. `listed` is optional in storage, so
  previews saved before it still load. Reset clears it with the rest of the preview.
- **Done in YNAB is derived, not stored.** The plan's `autoDone(changes, preview, fresh)` is not
  built: `buildChangeList` marks an item `inYnab` whenever the loaded categories match, so any
  reload, on any connect, shows it without the store doing anything. The `done` list holds only
  the user's own ticks.
- **Hand edits must be whole rounding units.** A hand-typed figure that is not a multiple of the
  rounding unit is refused with an inline error ("Enter whole dollars."), so the change list
  always shows exactly what was typed. A dated goal's new target cannot be below what is already
  funded, as no monthly amount would give it.

## Alternatives

- **Let done items drop off the list** (no schema change). Simpler, but the user loses sight of
  what they already applied, and "marked done automatically" would mean nothing.
- **Round hand edits silently**, as suggestions are rounded. Surprising: the list would show a
  figure the user did not type.
- **Keep cents in hand edits** whatever the rounding unit. Because the preview stores monthly
  amounts, a goal repeating less than once a year can come back a cent off.

## Consequences

- The saved preview is a little larger: one short string per listed item.
- A goal changed in YNAB to something other than the preview shows as a change again, from the
  new YNAB goal.
- When Task 14 makes the rounding unit a setting, both the change list and the hand-edit check
  follow it.
