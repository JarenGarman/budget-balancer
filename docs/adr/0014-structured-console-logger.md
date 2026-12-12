# ADR 0014: Structured console logger with a field allowlist

- Status: accepted
- Date: 2026-12-11
- Corrected 2026-12-12: the rule cited in Context is now in the repository (issue #78).

## Context

Several handled failures left no trace. The app discarded a corrupt stored token as "not
connected" (PR #23 Review B). The YNAB client dropped the error behind a `network` result (PR #30
Review B). Other `catch` blocks dropped a storage error or a share-sheet refusal the same way.
Reviews deferred reporting these "until a logger exists" (issue #43). The standards in
[`CLAUDE.md`](../../CLAUDE.md) ask for structured logs and no hidden failures. Spec §5.11 forbids financial data or tokens
in logs, and third-party requests. Its Content-Security-Policy limits `connect-src` to
`api.ynab.com`.

## Decision

- A dependency-free module, `src/lib/log.ts`, exports `log(level, event, fields)` and
  `errorName(thrown)`. It writes one object, `{ app, level, event, fields }`, with
  `console.info`, `console.warn` or `console.error`. It sends nothing over the network and
  stores nothing.
- Events are a closed list. Each event names the fields it may carry. Each field has a closed
  type: a set of strings, a boolean, or an error class name. An error class name has the
  branded type `ErrorName`, which only `errorName()` makes, so a plain string cannot pass as
  one. In an object literal, a field that the event does not list does not type-check. An
  unknown event, a value outside its type and a missing field do not type-check either.
  TypeScript does not check the extra properties of a wider object or a cast, so the run-time
  check below is the guard there.
- `log` checks the same allowlist at run time, so a cast cannot pass data through. It drops a
  field that the event does not list, and a value outside its type. An error name that is not a plain
  identifier becomes `unknown`. An unknown event is not written. Each set of strings is one
  tuple that gives both the type and its run-time check. At run time `log` only checks
  that an error name is an identifier. The brand keeps out a one-word name such as a category.
- `errorName` reads only a thrown value's `name`, never its `message`, which can echo the
  request URL, a token or the user's own text.
- `log` and `errorName` never throw, so logging cannot turn a handled failure into an
  unhandled one. `errorName` runs at the call site, before `log`, so it must not throw either.
- Handled failures log at `warn`. Bugs are still rethrown and reach the console through the
  browser, as before.

## Consequences

- A new event, or a new field, means editing the allowlist in `log.ts`. That is deliberate:
  review sees every kind of data that can be logged.
- The console shows which handled failure happened and the error class. That is enough to tell
  a full quota from blocked storage, or a timeout from going offline. It never shows what
  the user was working on.
- Unit tests that reach a logged failure see one console entry. Tests that check it spy on the
  console method.
- `log` writes an entry each time a handled failure happens, with no de-duplication. While a
  failure lasts, the same entry can repeat once for each edit. For example, a browser without
  `CompressionStream` logs `share.link_not_made` each time the setup changes, and full storage
  logs `storage.entry_not_saved` for each saved edit. We accept this: the entries stay in the
  local console, and each one is a real failure. To log once for each failure state, the store
  and `ShareSetup` would need state that is reset on the next success. That state could itself
  hide a second failure of a different kind.

## Alternatives

- **A logging library (for example `pino` or `loglevel`):** each adds a runtime dependency,
  which needs the owner's approval. None enforces a field allowlist by type. The module
  holds about 70 lines of code.
- **Free-form fields with a deny list (for example `token` or `amount`):** a deny list misses
  any name that nobody thought of. The type system cannot help.
- **Logging error messages:** a `fetch` error message can contain the request URL. A storage
  error message can contain a key. Class names are enough to diagnose these failures.
- **Sending logs to a server:** spec §5.11 forbids third-party requests, and the CSP lets the
  app connect only to `api.ynab.com`. It also needs a privacy policy change and the user's
  consent.
