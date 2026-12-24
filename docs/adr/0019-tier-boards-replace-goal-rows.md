# ADR 0019: Tier boards replace the goal rows

- Status: accepted
- Date: 2026-12-23

## Context

The main screen listed each item of a group in a row with all its controls: tier, lock, minimum, new
goal and group. With the 14 test items, the page was 5,929 px tall on a phone of 402 × 874 px. The
tier was a radio group in each row, so the user could not compare the items of one tier. The owner
approved the [sort-and-rank redesign](../design/2026-12-23-sort-and-rank-design.md) on 2026-12-23.

## Decision

- Each group shows a **tier board**: a lane for locked items, a lane for each tier, and a list of the
  items to rank. Items that suggestions cannot change are in a separate list below, with no tier.
- An item on a board is one button. It selects the item and opens the **item panel**, which holds the
  controls of that item. Only one item has its panel on screen at a time. "Planning amount" is not in
  the panel. It stays on the board, below its item.
- The tiers and the lock are plain buttons with `aria-pressed`, not a radio group. In a radio group, an
  arrow key selects at once
  ([WAI-ARIA radio group pattern](https://www.w3.org/WAI/ARIA/apg/patterns/radio/)). On a board, that
  would move the item at each key press.
- A tier or the lock is one choice of six. Thus a tier choice removes the lock, and a second press on
  the lock does nothing. In the goal rows, the lock was a toggle that did not change the tier.
- Each tier label has its group's colour at one of five strengths. ADR 0013 rejected a colour for each
  tier, because five more colours become busy next to three group colours. Here there is no new colour,
  and the letter shows the tier too.
- The selected item has `aria-current`, not `aria-pressed`, because a second press does not undo the
  selection. "Close" does.
- "Move to…" opens a list of places and replaces the group menu. A move to another group makes the item
  unranked, because a tier compares an item with the others of its group. An item cannot go back to
  Untagged.
- Below 1024 px, the panel is docked to the bottom of the screen if the viewport is at least 600 px high.
  Its height leaves room for an item below the pinned summary, so it does not cover the focused item
  ([WCAG 2.2 SC 2.4.11](https://www.w3.org/WAI/WCAG22/Understanding/focus-not-obscured-minimum.html)).
- When keyboard focus goes to an item that the panel or the summary covers, the page scrolls the item
  clear. For a press on a button, the page does not scroll. A scroll between the press and the
  release would move the button away from the pointer, and the press would do nothing.

## Alternatives

- **Keep the rows and shorten them:** this needs less change. But each row keeps its controls, and the
  items of one tier are still not together.
- **Drag and drop:** this is usual for tier lists. But WCAG 2.2 SC 2.5.7 requires a second way without a
  drag, so the buttons would be necessary too.
- **A radio group for the tier:** this is the usual control for one choice of five. It needs a separate
  button to confirm the choice, or it moves the item at each arrow key.
- **`scroll-padding-bottom` for the docked panel:** the browser then does the scroll. But the padding
  also applies to the controls in the panel, so each focus move there scrolled the page.

## Consequences

- The arrow keys no longer change a tier. The Tab key goes through the six buttons.
- To change two items, the user opens the panel two times.
- On a small phone, the panel can be too low for all its controls. The user then scrolls the panel.
- The Untagged list keeps the row and the group menu until the sort cards replace it.
