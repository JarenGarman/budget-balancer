# ADR 0005: YNAB request timeout and cancel

- Status: accepted
- Date: 2026-12-06

## Context

The YNAB client (Task 4) passed no `AbortSignal` to `fetch`. A request that stalls, behind a
captive portal or on a weak mobile connection, never settled, so the UI would wait forever
with no error and no retry. The app shell (Task 10) also needs to drop a request the user has
moved on from: a slow `listCategories` for one plan must not land after they picked another.

## Decision

- **Timeout:** every request gets 30 seconds, from sending it to reading the whole body. A
  timeout is a `network` error: to the user it is the same as being offline, and "try again"
  is the right answer to both. 30 seconds is long enough for a slow mobile connection to finish
  a categories response, and short enough that a user waiting on a spinner gets an answer.
- **Cancel:** `listPlans` and `listCategories` take an optional `{ signal }`. Once it is
  aborted, the call resolves to a new error kind, `aborted`, and never rejects. A cancel wins
  over every other outcome: it is checked before the request (an aborted signal sends nothing)
  and again after it, so a cancel that lands after the response arrived still gives `aborted`
  and a stale result never reaches the caller. Any abort of the signal counts as a cancel,
  whatever its reason, so callers pass a signal that only the user's actions abort.
- **Combining signals:** one `AbortController` per request, aborted by a `setTimeout` or by an
  `abort` listener on the caller's signal. The timer and the listener are removed when the
  call settles.

## Alternatives

- **Report a cancel as `network`:** the UI would show "can't reach YNAB" for a request the
  user abandoned, unless every caller tracked which requests it had cancelled. A separate
  kind lets the store drop the result in one place.
- **Reject the promise on a cancel (`AbortError`):** every other failure is a returned
  `Result`; one that throws would need a `try` around every call.
- **A separate `timeout` kind:** the user's next step is the same as for `network`, so the
  UI would treat them alike.
- **`AbortSignal.any` and `AbortSignal.timeout`:** shorter, but Vitest's fake timers do not
  control `AbortSignal.timeout` (checked under jsdom), so the 30-second tests would have to
  wait in real time. With a `setTimeout` instead, `AbortSignal.any` is not needed either, and
  combining by hand is a few lines.
- **A timeout set by the caller:** every caller would need to remember one; a fixed timeout in
  the client covers them all.

## Consequences

- Every client call settles within 30 seconds and never rejects, given a `fetch` that honours
  its signal (the real one does).
- Callers must handle `aborted`, normally by ignoring the result. Task 10 should cancel the
  previous plan's request when the user switches plans.
- A request that is slow but would have finished after 30 seconds now fails; the user retries.
- A request that timed out or was cancelled in the browser may still have reached YNAB, so it
  can count against the limit of 200 requests per hour per token.
