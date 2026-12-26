# ADR 0025: A sample plan in a separate store

- Status: accepted
- Date: 2026-12-26

## Context

A visitor could see nothing of the app before they connected to YNAB. A person with no YNAB account could not
use it at all ([issue 124](https://github.com/JarenGarman/budget-balancer/issues/124)).

YNAB also limits this app to 25 access tokens for users other than the owner (ADR 0002). Thus a person who only
wants to look can use a token that another person needs.

The user guide already has an invented household, with a plan in the format of YNAB (ADR 0024).

## Decision

- **The Connect screen has the button "Try a sample plan".** It opens the household of the user guide with no
  item sorted, so the flow opens by itself (ADR 0020).
- **The sample has a store of its own.** It is a second `AppStore`, with storage in memory and a client that
  answers from a file of the app. It never gets the storage of the browser. Thus it cannot read or change a saved
  setup, a saved preview or a token.
- **The first store continues behind the sample.** It holds a share link that opens at that time, and it obeys a
  deletion from another tab. The header of the sample says that a shared setup is waiting.
- **The plan is in the main script.** Thus the app sends no request when the sample opens.
- **The date of a goal moves with the current month.** YNAB counts the current month in the number of months
  left. Thus a goal with 6 months left has a date 5 months after the current month, and its monthly amount is
  always the same.
- **Links open in a new tab while the sample is open.** The answers are in memory only, so the reason of ADR 0023
  applies.
- **The sample has no control to share the setup or to delete data.** Its setup is for a plan that is not in
  YNAB, and it saves no data. "Delete my data on this device" is on the Connect screen.

The owner chose the date and the new tab on 2026-12-26.

## Alternatives

- **A sample mode in the first store:** it needs no second store. But each function that saves or reads must then
  know the mode, and one error could write the sample over a real setup.
- **Save the sample in the browser:** a reload would then keep the answers. But the app would keep a new kind of
  data, and a visitor would have to delete it.
- **Load the plan only when the sample opens:** the main script is then smaller. But the app sends a request, and
  the sample can fail with no network.
- **A fixed date:** the tutorial and the app would then show the same date. But the monthly amount would change
  each month, and the date would soon be in the past.

## Consequences

- The main script grows from 166.6 kB to 176.8 kB. With gzip, it grows from 56.3 kB to 58.0 kB.
- A reload ends the sample, and the answers are lost. The Connect screen says that the app does not save them.
- No change can show "Done in YNAB" in the sample, because its goals do not change. The tutorial says this.
- The date in the tutorial is correct only for January 2027. The tutorial says how the app calculates it.
- The store loads no plan without a token. Thus the storage in memory of the sample has a value in its place. That
  value is not a token of YNAB, and the app does not send it.
- If the browser blocks site data, the app does not start, so the sample does not open. The sample itself needs
  no storage of the browser. The message of the app says how to continue.
- The sample does not remove the limit of 25 tokens. Only a review of the app by YNAB does that.
