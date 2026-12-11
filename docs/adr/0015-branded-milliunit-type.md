# ADR 0015: Branded type for milliunit amounts

- Status: accepted
- Date: 2026-12-11

## Context

All money in the app is held as integer milliunits (spec "Money": 1000 = one currency unit).
The type `Milli` was a plain alias of `number`, so a dollar amount, a cent amount, a percent or a
count could be passed where milliunits were expected without a type error. PR #19's Review B
suggested a branded type and deferred it to a project-wide decision (issue #45). The app already
brands one other value: `ErrorName` in `log.ts` (ADR 0014) is a `string` with a `unique symbol`
brand.

## Decision

- **Shape:** `Milli` is `number & { readonly [milliBrand]: true }`, where `milliBrand` is a
  `declare const … : unique symbol` in `src/lib/domain/types.ts`, the same pattern as
  `ErrorName`. The brand exists only in types; at run time a `Milli` is an ordinary number.
- **One constructor:** `milli(value)` in `src/lib/money.ts` is the only place app code turns a
  `number` into a `Milli`. It throws `RangeError` unless the value is a whole number (not NaN,
  infinite or fractional). It does not check the safe integer range: the schemas already refuse
  amounts past it, and a total of YNAB amounts (each a safe integer) can still pass it. The app
  shows that case as a notice ("too large per month", "too large to add up"), so a throw in
  `milli()` would change behaviour. The existing range guards (such as `formatMoney`, the
  income, split and suggestion totals, and `GoalRow`) stay where they are. In app code, the cast
  that adds the brand is inside `milli()` and nowhere else; the test-only `uncheckedMilli` below
  is the one other cast.
- **Where values are branded:**
  - At the Valibot schemas that read amounts from outside the app: YNAB responses
    (`ynab/schemas.ts`), the setup schema (`setup/setup-schema.ts`) and the stored preview
    (`setup/storage.ts`). Each amount schema ends in `v.transform(milli)`, after the checks
    that make `milli` safe to call, so parsed data is typed `Milli` with no cast.
  - In `money.ts`: `milli`, and the helpers that return amounts (`roundToUnit`, `distribute`,
    `parseMoneyInput`) return `Milli`.
  - At each place where an arithmetic result is stored or returned as an amount. TypeScript
    drops the brand from the result of `+`, `-`, `*`, `/` and `Math.*`, so that result is passed
    through `milli()`. Running totals used only for checks and comparisons (for example
    `committed` in `split.ts` and `total` in `preview.ts`) stay plain `number`.
    Fixed amounts in code, such as `0`, are made with `milli()` too. The `RoundingUnit`
    setting stays a literal union of plain numbers, because it is a choice from a list; code
    that uses it as an amount wraps it with `milli()`.
- **What stays plain `number`:** percents, target shares, tier weights, paycheck counts,
  cadences, month counts, and the weights passed to `distribute`. A `Milli` is still a `number`,
  so it can be read, compared, formatted and passed anywhere a `number` is accepted.
- **Tests:** type-level tests use `// @ts-expect-error` with a reason to show that a plain
  number is refused where milliunits are expected. Existing tests build their amounts with
  `milli()`; their values and expectations stay the same. Tests that feed a function an invalid
  amount (NaN, an infinite value or a fraction) to check its own guard use `uncheckedMilli` from
  `src/lib/test-money.ts`, a test-only cast, so `milli()` does not throw first.

## Consequences

- Passing a plain number where milliunits are expected is a type error. The one way to make a
  `Milli` from a number is `milli()` (plus the test-only `uncheckedMilli`), so review can search
  for it.
- A `Milli` is a whole number of milliunits but not always a safe integer. Code that needs a
  safe integer still checks, as before.
- Every arithmetic result kept or returned as a `Milli` carries a run-time whole-number check.
  Amounts are already integers, and each result is a sum or difference of integers or is
  rounded, so the check does not throw for any input the app accepts today; it would catch a NaN
  or a fraction from a future bug.
- Four places catch any `RangeError` and treat it as an amount past the safe range:
  `Workspace.svelte` (the current and preview splits), `IncomeCalculator.svelte` and the
  setup schema's income check. A `milli()` throw inside the code they wrap would show there as
  "too large" or as an invalid setup, not as a bug. That cannot happen with data the schemas
  accept; narrowing those catches to a dedicated overflow error would change which failures
  they hide, so it is left out of this refactor.
- Arithmetic reads a little longer (`milli(a - b)` instead of `a - b`).
- Svelte components take amounts as `Milli` props or derive them from the store, and typed input
  becomes an amount only through `parseMoneyInput`.

## Alternatives

- **Valibot's `v.brand('Milli')`:** schemas would brand with no transform, but the domain type
  would depend on Valibot's `Brand` type, while domain modules are kept framework-free. The
  constructor in `money.ts` would still need a cast or a parse.
- **An object wrapper (`{ milli: number }`) or a class:** the compiler would also stop
  arithmetic and comparison, but every amount would need unwrapping and stored or shared data
  would change shape. That is a behaviour change, which issue #45 rules out.
- **Typed arithmetic helpers (`addMilli`, `subtractMilli`, …) instead of `milli(a - b)`:** more
  API for the same check, and each operator would need its own helper.
- **Keep `Milli = number`:** no protection against mixing units.
