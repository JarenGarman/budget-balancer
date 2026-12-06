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
  is the right answer to both.
- **Cancel:** `listPlans` and `listCategories` take an optional `{ signal }`. A cancel through
  it resolves to a new error kind, `aborted`, and never rejects. If the signal is already
  aborted, no request is sent.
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
- **`AbortSignal.any` and `AbortSignal.timeout`:** shorter, but they need a recent WebKit,
  and Vitest's fake timers do not control `AbortSignal.timeout`, so the 30-second tests would
  have to wait in real time. Combining by hand is a few lines.

## Consequences

- Every client call settles within about 30 seconds and never rejects.
- Callers must handle `aborted`, normally by ignoring the result. Task 10 should cancel the
  previous plan's request when the user switches plans.
- A request that is slow but would have finished after 30 seconds now fails; the user retries.
