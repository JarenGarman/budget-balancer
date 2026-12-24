# ADR 0023: Links open a new tab while a change is not saved

- Status: accepted
- Date: 2026-12-24

## Context

If the browser refuses a save, or if a change waits for "Replace saved data", the change is in memory only
(ADR 0022). "Switch plan" and "Reconnect YNAB" ask before they drop such a change. "Privacy policy" in Setup
and the two footer links did not ask. They opened in the same tab, and the app then read the saved data again
([issue 116](https://github.com/JarenGarman/budget-balancer/issues/116)).

The footer is static HTML outside the app, and is the same in both pages (ADR 0010).

These facts were measured in the Chromium and WebKit builds of Playwright on 2026-12-24:

- After each of the three links and the browser's Back, the change was gone.
- If a `click` listener sets `target="_blank"`, the browser opens that click in a new tab. This is also so
  for the Enter key. The change stays in the first tab.
- The new tab has no `window.opener`, and its `sessionStorage` is empty.

## Decision

- While a change is not saved, a click on a link opens a new tab. When all changes are saved, the links open
  in the same tab, as before.
- `main.ts` has one `click` listener on the document. Thus it also applies to the footer, and the HTML of the
  footer does not change.
- The listener sets the target for one click only, and the browser opens the tab. Thus a click with a
  modifier key and a click with the middle button work as before.
- In the plan picker, the links open in the same tab. The user agreed to lose the changes there.

The owner chose this on 2026-12-24 (issue 116).

## Alternatives

- **The question of "Switch plan":** it is the same for each way to leave. But a user who only wants to read
  the policy must then lose the changes. It also needs more code: the store must know the link, and "Stay" must
  move the focus to a footer outside the app.
- **Always a new tab:** it needs only HTML. But it changes the links for each user, also when there is
  nothing to lose.
- **The `beforeunload` question of the browser:** it also covers a reload and a closed tab. But Safari on iOS
  [does not support it](https://developer.mozilla.org/docs/Web/API/Window/beforeunload_event) [first-party].

## Consequences

- The change is still in memory only. If the browser discards the first tab, the change is lost.
- Text that the user typed but did not save, such as new target shares, does not count as a change. A link
  then opens in the same tab, and the text is lost. "Switch plan" does not ask about such text either.
- "Back to Budget Balancer" in the new tab opens the Connect screen, because the new tab has no token. The
  first tab still has the plan and the change.
- Nothing says before the click that a new tab opens. WCAG 2.2 asks for this only at level AAA
  ([SC 3.2.5](https://www.w3.org/WAI/WCAG22/Understanding/change-on-request) [official spec]), and the
  target of the app is AA.
- A new link in the app gets this behaviour too. This is wrong for a link to a part of the same page. Change
  the listener before you add such a link.
