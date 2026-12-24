# ADR 0021: The steps of the flow in the browser's history

- Status: accepted
- Date: 2026-12-24

## Context

The guided flow (ADR 0020) shows many steps on one page. During the flow, the browser's Back left the
app. On an iPhone, a swipe from the edge of the screen does the same. The
[design](../design/2026-12-23-sort-and-rank-design.md), section 8, says that the browser's Back and
"Back" on the screen must do the same thing.

These facts were measured in Chromium and WebKit on 2026-12-24:

- A link that changes only the fragment, such as a share link, adds an entry with a `null` state. The
  browser then sends `popstate`, and after it `hashchange`.
- Chromium keeps 50 entries
  ([`kMaxSessionHistoryEntries`](https://github.com/chromium/chromium/blob/main/third_party/blink/public/common/history/session_history_constants.h)
  [first-party]) and drops the oldest ones. It ignores a move to an entry that is gone, and sends no
  event. A plan with 45 goals and some "Decide later" answers has more than 50 steps.
- After Back, both browsers scroll to where the page was when the user left that entry. They do so after
  `popstate`, as the [HTML standard](https://html.spec.whatwg.org/multipage/browsing-the-web.html#updating-the-document)
  [official spec] says. Chromium also does it after a reload.

## Decision

- **One entry for each step.** `src/lib/state/flow-history.ts` adds it with `pushState`. The state is
  `{ flow: depth }` and nothing else. The depth is the index of the step in the list that `Flow` holds.
  The first step uses the entry that was open before the flow, with no state.
- **"Back" on the screen moves in the browser's history too.** Thus the screen and the history cannot
  disagree. `Flow` changes its step only when the browser sends `popstate`.
- **The state is unknown data.** A Valibot schema reads it. An entry with any other state is the first
  step.
- **A new fragment is not a step back.** If the state is `null` and the fragment is not the one from the
  start of the flow, a link added the entry. The entry then gets the depth of the open step.
- **The flow leaves no steps behind.** When it closes, the browser goes back over all its entries. After
  a reload, `boot` does this, also if the app then shows the Connect screen. While no flow is open,
  `Workspace` does it for each entry of a flow that the browser opens, for example with Forward.
- **A dropped entry does not stop "Back".** The module calculates the oldest depth that still has an
  entry. Before that depth, "Back" changes the state of the oldest entry and does not move.
- **The browser does not scroll during the flow.** `history.scrollRestoration` is `manual` until the
  flow closes, because each step scrolls to its own start (spec §5.10).
- **The browser's Back commits a typed amount first,** as a press on "Back" does. If the field refuses
  the amount, the browser goes forward again and the step shows the error.

## Alternatives

- **A fragment for each step, such as `#step-3`:** the browser's history then needs no state. But the
  fragment also carries share links and the sign-in token, and the three could collide. A user could
  also save or share the address of a step, and that step has no meaning without the answers before it.
- **One extra entry that the app adds again after each Back:** the history stays short. But Chromium
  [skips the entries of a page](https://github.com/chromium/chromium/blob/main/docs/history_manipulation_intervention.md)
  [first-party] that adds one with no action of the user, so the next Back could leave the app. The
  browser's Forward would not work.
- **The Navigation API:** it can cancel some moves and it lists the entries. But it cannot cancel each
  Back, and older browsers do not have it.
- **A question before the user leaves the app (`beforeunload`):** each answer is saved at once, so the
  user loses nothing. The question would only be in the way.

## Consequences

- The tab's history holds step numbers. They are not plan data. `privacy.html` and spec §5.11 say so.
- "Back" on the screen waits for the browser, for a few milliseconds. A second press in that time does
  nothing.
- After more than 50 steps in Chromium, the browser's own Back stops at the oldest entry that is left.
  "Back" on the screen still goes to the first step.
- Playwright cannot make the back-swipe of an iPhone. The owner must test it.
