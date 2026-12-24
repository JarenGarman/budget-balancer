# ADR 0020: A guided flow for the first setup

- Status: accepted
- Date: 2026-12-24

## Context

A new user must sort each item, rank the items of each group and enter an income before the split means
something. The sort cards closed after the last card, and the main screen then showed three boards, an
empty income section and a split of 0%. The user had to find the next step.

The owner approved the [sort-and-rank redesign](../design/2026-12-23-sort-and-rank-design.md) on
2026-12-23. Its section 5 gives the steps: sort, rank, income, result.

## Decision

- **One flow.** It shows one step at a time, in place of the main screen: the cards, a board for each
  group that needs an answer, the income if it is 0, and the result. "Finish later" is on each step.
- **The flow saves no position.** Each answer is saved at once in the setup. The app calculates the next
  step from the setup, so a saved position would be a second record of the same facts. The two could
  disagree, for example after the user accepts a shared setup. A run of "Sort 5 items" starts at the
  first item with no answer.
- **The flow hides the split until the result.** If the user could see the split while they sort, it
  could push them to give answers that reach 50/30/20. The split must show what the plan is, not what
  the target is.
- **The flow opens by itself only for an empty setup:** the categories have loaded, an item has a goal,
  and no item is sorted. It opens at most one time each time that a plan opens. After one answer, the
  user knows the flow, and the main screen has buttons for the rest.
- **The flow waits for two things.** If the saved setup could not be read, the app cannot save new
  answers, so the flow stays closed. If a shared setup waits for an answer, that question comes first,
  because "Replace setup" would remove the new answers. This includes a link that the app still reads,
  and a link that it holds only in memory.
- **The main screen stays in the page, hidden, while the flow is open.** It then keeps text that was not
  saved. But if the user changes the income in the flow, the hidden calculator starts again: it could
  save an old amount that the new income allows. Thus two boards or two income calculators can be in
  the page, and their ids have a prefix from `$props.id()`.

## Alternatives

- **Open the main screen and point to the next step:** this needs less change. But the user sees all
  controls at once, and the split shows before the answers.
- **Save the position in `localStorage`:** a user who comes back continues at the same card. But it is
  more stored data, with its own version and errors. Without it, the main screen has a button for the
  items that remain.
- **Show a small split on each step:** the user sees their progress. But this is the pressure that the
  flow must prevent.
- **Open the flow each time that an item is not sorted:** a new category in YNAB would then take the user
  away from the main screen at each start.

## Consequences

- After a reload, the flow does not open at the same step. If no item is sorted, it starts again at the
  first item. If one is sorted, the main screen opens. "Decide later" is forgotten.
- If the user chose "Decide later" for each item, the flow opens again the next time that the plan opens.
- The browser's Back button leaves the app during the flow. Task 5 of the build plan changes this.
