# ADR 0026: Links ignore presses for a moment after each press

- Status: accepted
- Date: 2026-12-26

## Context

A press can make the page shorter. A link can then move under the finger, and the second tap of a double tap
opens it. The user then leaves the app
([issue 128](https://github.com/JarenGarman/budget-balancer/issues/128)).

Each step of the flow ignores its buttons for 200 ms after it opens, but not "Back" and "Finish later"
(spec §5.10). This does not include the links of the page. The footer is not even part of the app (ADR 0010).

These facts were measured in the Chromium build of Playwright on 2026-12-26. The screens were 402 px and
1440 px wide, and from 560 px to 1000 px high. These presses can put a link under the finger:

- "Skip" on the income step: the YNAB website.
- "Cancel" in the question of "Delete my data on this device", on the Connect screen: the YNAB website. This
  occurred at each height with a width of 402 px.
- "Delete" in the same question, from Setup: the two links of the footer.
- "Delete" on the Connect screen: "Privacy policy" and "step-by-step tutorial", which are links in the app.

"Show my split" does the same on the iPhone 17 Pro Max project of Playwright.

A touch presses what is under the finger when it lifts. In Chromium, a second tap that started 100 ms after the
first one and lasted 140 ms opened a link that ignored presses for 200 ms.

## Decision

- **After each press on the page, all links ignore presses for 200 ms.** The time is the same as for a step of
  the flow.
- **`App.svelte` starts the time for each click on the document.** It sets a class on the body, and the class
  sets `pointer-events: none` on the links. Thus the HTML of the footer does not change.
- **A press that starts in that time starts the 200 ms again.** Thus a second tap can end after the first 200 ms,
  if it lasts less than 200 ms.
- **The keyboard still opens a link in that time.** Only a press can be the second tap of a double tap.

## Alternatives

- **Only after a step of the flow opens:** this is what issue 128 asks for. But the deletion question is not
  part of the flow, and it has the same problem on more screens.
- **Cancel the click on a link that comes too soon after another click:** it needs no class. But a test cannot
  see when the links take presses again, so each test that presses a link must wait for a fixed time.
- **`inert` on the footer:** it also takes the focus away from a link, and it does not include the links in the
  app.

## Consequences

- A new link or a new button needs no code of its own for this.
- A double tap on a link that opens a new tab (ADR 0023) opens one tab. Before, it opened two in Chromium.
- `privacy.html` has the same footer and no script, so its links always take presses.
- A second tap can still open a link if it starts more than 200 ms after the first one. On a touch screen, it can
  also do so if it lasts more than 200 ms.
- A link under a mouse pointer loses its hover look for that time.
- A button that moves under the finger still acts, if its component does not ignore presses.
