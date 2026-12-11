# ADR 0014: Structured console logger with a field allowlist

- Status: accepted
- Date: 2026-12-11

## Context

Several handled failures left no trace. The app discarded a corrupt stored token as "not
connected" (PR #23 Review B). The YNAB client dropped the error behind a `network` result (PR #30
Review B). Other `catch` blocks dropped a storage error or a share-sheet refusal the same way.
Reviews deferred reporting these "until a logger exists" (issue #43). The global rules ask for
structured logs and no silently swallowed failures. Spec §5.11 forbids financial data or tokens
in logs, and the app may not send anything to a host other than `api.ynab.com`.

## Decision

- A dependency-free module, `src/lib/log.ts`, exports `log(level, event, fields)` and
  `errorName(thrown)`. It writes one object, `{ app, level, event, fields }`, with
  `console.info`, `console.warn` or `console.error`. It sends nothing over the network and
  stores nothing.
- Events are a closed list. Each event names the fields it may carry. Each field has a closed
  type: a set of strings, a boolean, or an error class name (`errorName`). A field the
  event does not list, or an unknown event, does not type-check.
- `log` checks the same allowlist at run time, so a cast cannot pass data through. It drops a
  field that the event does not list, and a value outside its type. An error name that is not a plain
  identifier becomes `unknown`. An unknown event is not written.
- `errorName` reads only a thrown value's `name`, never its `message`, which can echo the
  request URL, a token or the user's own text.
- `log` never throws, so logging cannot turn a handled failure into an unhandled one.
- Handled failures log at `warn`. Bugs are still rethrown and reach the console through the
  browser, as before.

## Consequences

- A new event, or a new field, means editing the allowlist in `log.ts`. That is deliberate:
  review sees every kind of data that can be logged.
- The console shows which handled failure happened and the error class. That is enough to tell
  a full quota from blocked storage, or a timeout from going offline. It never shows what
  the user was working on.
- Unit tests that reach a logged failure see one console entry; tests that check it spy on the
  console method.

## Alternatives

- **A logging library (for example `pino` or `loglevel`):** each adds a runtime dependency,
  which needs the owner's approval. None enforces a field allowlist by type. The module
  is under 100 lines.
- **Free-form fields with a deny list (for example `token` or `amount`):** a deny list misses
  any name that nobody thought of. The type system cannot help.
- **Logging error messages:** a `fetch` error message can contain the request URL. A storage
  error message can contain a key. Class names are enough to diagnose these failures.
- **Sending logs to a server:** this breaks the rule that the app talks only to
  `api.ynab.com` (spec §5.11). It also needs a privacy policy change and the user's consent.
