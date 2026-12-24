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

- **One entry for each step.** `src/lib/state/flow-history.ts` adds it with `pushState`. The first step
  uses the entry that was open before the flow, with no state.
- **The state is the position of the entry.** It is `{ flow: position }` and nothing else. The position
  is how many entries are between this one and the first one of the flow. The module holds in memory
  which step each position shows. Thus it always knows how far it is to the first entry, also after a
  reload.
- **"Back" on the screen moves in the browser's history too.** Thus the screen and the history cannot
  disagree. `Flow` goes back or forward only when the module reports a move.
- **The state is unknown data.** A Valibot schema reads it. An entry with any other state is the first
  entry.
- **A new fragment is not a step back.** If the state is `null` and the fragment is not the one from the
  start of the flow, a link added the entry. The entry gets the next position and shows the open step.
- **The flow leaves no steps behind.** When it closes, the browser goes back over all its entries. After
  a reload, `boot` does this, also if the app then shows the Connect screen. While no flow is open, a
  listener in `main.ts` does it for each entry of a flow that the browser opens, for example with
  Forward.
- **A flow adds at most 40 entries for its steps.** Thus the browser does not drop the first entry, and
  there is room for the entries of links. After that, a new step uses the last entry, and each other
  entry shows the step after the one that it had. "Back" on the screen shows the steps that have no
  entry in the first entry, and the browser does not move.
- **The browser does not scroll during the flow.** `history.scrollRestoration` is `manual` until the
  flow closes, because each step scrolls to its own start (spec §5.10).
- **The browser's Back commits a typed amount first,** as a press on "Back" does. If the field refuses
  the amount, the browser goes forward again and the step shows the error.

## Alternatives

- **The number of the step as the state:** the module then needs no list in memory. But a link adds an
  entry with no step of its own, and the browser drops entries of a long flow. The number is then not
  the distance to the first entry, and a move can go too far or not far enough. In tests, "Back" stopped.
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

- The tab's history holds numbers that count the entries of the flow. They are not plan data.
  `privacy.html` and spec §5.11 say so.
- "Back" on the screen waits for the browser, for a few milliseconds. A second press in that time does
  nothing.
- The browser's own Back goes back at most 40 steps, and then leaves the app. "Back" on the screen still
  goes to the first step.
- A user who opens 10 or more links after step 40 of one flow can lose the first entry in Chromium. "Back"
  on the screen can then stop. An answer or "Finish later" still works.
- Playwright cannot make the back-swipe of an iPhone. The owner must test it.
