# ADR 0022: Pin the "not saved" message to the top of the screen

- Status: accepted
- Date: 2026-12-24

## Context

If the browser refuses a save, the change stays in memory only, and a reload loses it. A message says so.
The message was at the top of the page and scrolled away with it. On a board with 40 items, the message
was 966 px above a screen of 402 × 874 px when the user placed the last item
([issue 105](https://github.com/JarenGarman/budget-balancer/issues/105)). A user who sees the screen got no
signal, and could rank a full board and lose it.

The same loss was possible when the saved data could not be read. The app does not save over that data
until the user chooses "Replace saved data", and that message also scrolled away.

The top and the bottom of a phone screen already hold other parts. These heights are from Chromium and
WebKit on 2026-12-24:

| Screen       | Pinned summary   | Message |
| ------------ | ---------------- | ------- |
| 402 × 874 px | 235 px           | 92 px   |
| 320 × 640 px | 259 px to 283 px | 116 px  |

The item panel and the controls of the flow are docked to the bottom, and take at most half of the screen.

## Decision

- The message is `position: sticky` at the top of the screen, in the flow and on the main screen. It is
  before the plan name in the page, so it covers nothing at the top of the page.
- On phones, the message takes the place of the pinned summary. The summary then scrolls with the page,
  until the changes are saved.
- The message shows from the first change that is not saved, for both causes. The store keeps the two
  causes apart: `unsaved` for a save that failed, and `paused` for a change that waits for "Replace saved
  data". The button stays in the message at the top of the page, next to the reason.
- The page scrolls a control with keyboard focus out from under the message
  ([WCAG 2.2 SC 2.4.11](https://www.w3.org/WAI/WCAG22/Understanding/focus-not-obscured-minimum.html)
  [official spec]). It does so again when the message appears, and when the higher summary comes back,
  because the control can already have the focus. As in ADR 0019, it does not scroll for a press on a button.
- The docked parts get the height of the pinned part from one custom property, `--pinned`. They leave 8rem
  between the two for the focused item.

## Alternatives

- **Pin the message and the summary:** the split stays in view. But at 320 × 640 px, 113 px are then left
  for the item panel.
- **A message at the bottom of the screen:** it is near the button that the user presses. But the docked
  parts are there, and it must move each time that one opens or closes.
- **A message in each docked part:** it needs no room at the top. But the sort cards, the income step and
  the desktop have no docked part.
- **Pin the full message about the saved data, with its button:** the user can correct the problem from
  each scroll position. But the message is higher than the summary, and shows before a change can be lost.
- **A message that goes away after a time:** the user can miss it, and the risk stays.

## Consequences

- During a failure, a phone user must scroll up to see the split.
- To use "Replace saved data", the user must scroll to the top of the page.
- The message has no maximum height. At 320 × 256 px, which is a window of 1280 × 1024 px at 400% zoom,
  one text takes 116 px and both texts take 220 px. A message that scrolls would save room, but the
  keyboard would then need a stop in it.
- The first failure adds the message above the page content. In the Chromium and WebKit builds of
  Playwright, the browser corrects the scroll position, so the board does not move.
