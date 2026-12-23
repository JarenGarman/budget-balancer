# ADR 0017: Report each unfinished deletion, in this tab and to the other tabs

- Status: accepted
- Date: 2026-12-23

## Context

"Delete my data on this device" can fail in two ways. The browser can refuse to change a storage
(a `DOMException`), or a storage can throw a bug. Before issue #65, a bug showed the general error
("Something went wrong. Reload the page to try again."), also when another storage refused. Each
failure also ended the deletion before the other open tabs were told. Those tabs stayed signed in
and could write the deleted data back.

The issue left one choice open: to show the `forget` error, with its delete control, before a bug
is rethrown.

## Decision

- Each failure shows the `forget` error: a refusal, a bug, or both. It says that some data is still
  on the device, offers the deletion again, and names the browser setting that clears the data.
- A bug is still rethrown after that, so it reaches the console. Each refusal is logged.
- The other tabs are told on each outcome, and told whether the deletion finished. A tab that is
  told of an unfinished deletion deletes its data and signs out. It does not say that the data was
  deleted, because the first tab may still hold some.

## Alternatives

- **Show the `forget` error only when a refusal comes with a bug:** a bug alone keeps the general
  error. That error does not say that data is left, and it has no delete control.
- **Tell the other tabs nothing about the result:** one message is simpler, but the other tabs then
  say "Your data on this device has been deleted" when that can be false.
- **Never show the "deleted" notice in the other tabs:** also one message, but a tab that signs out
  after a finished deletion then gives no reason.

## Consequences

- A bug that occurs each time shows the same screen again. The user can then clear the site's data
  in the browser settings.
- A tab that was opened before this change ignores the message for an unfinished deletion, as
  before. A reload corrects that.
