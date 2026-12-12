# Budget Balancer 50/30/20 Implementation Plan

> **Archived 2026-12-12.** All 15 tasks are done. Do not add to this file. Its workflow rules and
> its instructions for agentic workers no longer apply: see `CLAUDE.md`. The "As built" notes are
> still the record of edge cases and limits. Later decisions are in the spec, the ADRs and the PR
> descriptions.

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A static, read-only YNAB companion site that shows how goal targets split across Needs/Wants/Savings against 50/30/20, suggests tier-weighted goal changes, and produces a hand-applied change list.

**Architecture:** Svelte 5 single-page app built by Vite into static files served from Cloudflare Workers static assets. All domain logic (goal normalization, income, split, suggestion engine, change list, setup sharing) lives in framework-free TypeScript modules under `src/lib/` with unit tests; Svelte components only render state held in one runes-based store. The browser talks only to `api.ynab.com` with a read-only OAuth implicit-grant token.

**Tech Stack:** pnpm 12, TypeScript 6.0.3, Svelte 5.60, Vite 8.4, @sveltejs/vite-plugin-svelte 7.3, Valibot 1.6, Vitest 5.1 + @vitest/coverage-v8, @testing-library/svelte 5.4 + jsdom 31, Playwright 1.65 (WebKit), ESLint 10 + typescript-eslint 8.74 + eslint-plugin-svelte 3.24, Prettier 3.10 + prettier-plugin-svelte 4.2, svelte-check 4.7, wrangler 4.171. All MIT or Apache-2.0 (checked on npm 2026-12-05).

**Spec:** `docs/design/spec.md` (read it with this plan).

## Global Constraints

- Runtime dependencies are only `svelte` and `valibot` (owner approval needed before adding any other).
- TypeScript pinned to `~6.0.3`: typescript-eslint 8.74 supports `>=4.8.4 <6.1.0`, so not TypeScript 7.
- `strict`, `noUncheckedIndexedAccess`; ESLint `strictTypeChecked`, `reportUnusedDisableDirectives: "error"`, `--max-warnings 0`.
- Scripts: `typecheck`, `lint`, `format:check`, `test`, `coverage`, `check` (as in owner's CLAUDE.md); `check` also runs `svelte-check`.
- Coverage: `lines: 80` threshold, `coverage.include: ["src/**/*.{ts,svelte}"]`.
- Money is integer milliunits (1000 = 1 unit) everywhere; distribution uses largest-remainder so totals stay exact.
- Only GET requests to `https://api.ynab.com/v1`; OAuth `scope=read-only`. No other network hosts. No analytics, cookies, remote fonts or CDNs.
- Token only in memory + `sessionStorage`; setup and preview in `localStorage` per plan. Never log tokens or amounts.
- Default tier weights S=1, A=2, B=4, C=8, D=16; default tier B; default minimum 0; default target shares 50/30/20; default paychecks/year 26.
- Viewports: iPhone 17 = 402×874, iPhone 17 Pro Max = 440×956 (CSS px; confirm against Apple specs in Task 15), desktop 1440×900.
- WCAG 2.2 AA: colour never the only signal, visible focus, targets ≥ 24×24 px.
- Workflow: Task 1 commits on `main`; every later task on its own branch `feat/<task-slug>`, merged by PR. Pushing and opening PRs need the owner's go-ahead.
- Conventional Commits, ending with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. **Token expires mid-session (401):** user keeps tags, preview and change list; sees "Reconnect"; after reconnecting the same plan reloads. → test in Task 4 (client maps 401) and Task 10 (store keeps preview).
2. **Planning income is 0 or not entered:** no `NaN`/`Infinity` percentages; summary says "Enter your income" and suggestions are disabled. → test in Task 7 and Task 11.
3. **Share link or file carries category IDs that no longer exist / plan mismatch:** unknown IDs are dropped and counted ("3 categories no longer exist"); a link for another plan asks before importing. → test in Task 9.
4. **Suggestion can't be met (everything locked, total weight 0, all at minimum):** no division by zero; shortfall equals the unmet amount. → test in Task 8.
5. **Rounding round-trip makes a no-op change:** a suggestion that rounds back to the current YNAB amount does not appear in the change list. → test in Task 6 and Task 13.

---

## File Structure

```
src/
  main.ts                       mount App
  App.svelte                    routes between Connect / PlanPicker / Workspace
  app.css                       tokens, layout breakpoints
  lib/
    money.ts                    milliunit helpers
    domain/types.ts             shared domain types (no logic)
    domain/goals.ts             YNAB category → Goal; monthly equivalent; back-conversion
    domain/income.ts            planning income
    domain/split.ts             group totals vs targets
    domain/suggest.ts           weighted suggestion engine
    domain/changes.ts           change list + auto-done
    ynab/schemas.ts             Valibot schemas for API responses
    ynab/client.ts              GET-only API client, typed errors
    auth/oauth.ts               implicit-grant URL, callback parsing, token storage
    setup/setup-schema.ts       Valibot schema + defaults for Setup
    setup/storage.ts            localStorage persistence per plan
    setup/share.ts              share link + file encode/decode
    state/app.svelte.ts         runes store wiring everything
  components/                   Svelte UI (Tasks 10–14)
tests/e2e/                      Playwright specs + YNAB fixtures
public/_headers                 CSP and security headers
wrangler.jsonc                  Workers static assets config
docs/adr/                       ADRs
```

Unit tests sit beside sources as `*.test.ts`.

---

### Task 1: Scaffold, tooling, CI, license

Priority P0 · Depends on: none · Branch: `main` (initial scaffold)

**Files:** Create `package.json`, `pnpm-lock.yaml`, `tsconfig.json`, `vite.config.ts`, `svelte.config.js`, `eslint.config.js`, `.prettierrc`, `.prettierignore`, `playwright.config.ts`, `index.html`, `src/main.ts`, `src/App.svelte`, `src/lib/domain/types.ts`, `.env.example`, `.github/workflows/ci.yml`, `LICENSE` (MIT, 2026, Jaren Garman), `README.md`, `CLAUDE.md`, `docs/adr/0001-stack.md`, `src/App.test.ts`, `tests/e2e/smoke.spec.ts`. Modify `.gitignore` (add `node_modules/`, `dist/`, `coverage/`, `.env`, `test-results/`, `playwright-report/`).

**Interfaces — Produces `src/lib/domain/types.ts`:**

```ts
export type Milli = number; // integer milliunits; branded since PR #62, see Task 2's note
export type Group = 'need' | 'want' | 'savings';
export type Tag = Group | 'excluded';
export type Tier = 'S' | 'A' | 'B' | 'C' | 'D';
export type TierWeights = Record<Tier, number>;
export interface CategorySetup {
  tag?: Tag;
  tier: Tier;
  locked: boolean;
  minimumPerPeriod: Milli;
  planningMonthly?: Milli;
}
export interface IncomeSource {
  id: string;
  name: string;
  netPerPaycheck: Milli;
  paychecksPerYear: number;
  smoothingSetAsidePerPaycheck: Milli;
  retirementPerPaycheck: Milli;
}
export interface TargetShares {
  need: number;
  want: number;
  savings: number;
} // percents, sum 100
export interface Setup {
  version: 1;
  planId: string;
  categories: Record<string, CategorySetup>;
  incomeSources: IncomeSource[];
  weights: TierWeights;
  shares: TargetShares;
}
export const DEFAULT_WEIGHTS: TierWeights; // { S:1, A:2, B:4, C:8, D:16 }
export const DEFAULT_SHARES: TargetShares; // { need:50, want:30, savings:20 }
```

_As built (commit 374983d on `main`, no PR):_ `DEFAULT_WEIGHTS` and `DEFAULT_SHARES` are frozen and typed `Readonly<…>`, so copy them before changing a value (`src/lib/domain/types.test.ts` pins both). Node is pinned in `.nvmrc` (26.14.0, `engines` `>=26.14.0`) because jsdom 31 needs Node ≥ 22.22.2. Scripts add `svelte-check` (with `--fail-on-warnings`) and `e2e`; `check` does not run e2e. CI has two jobs: `check` (`pnpm check`, then `pnpm e2e`, uploading the Playwright report on failure) and `audit` (`pnpm audit --audit-level=high` and `pnpm licenses list`). Both run on push to `main`, on PRs, weekly, and on demand. The Playwright iPhone projects start from the `iPhone 15` / `iPhone 15 Pro Max` device descriptors with the viewport overridden; Task 15 confirms the sizes.

- [ ] **Step 1:** `pnpm init`; set `"license": "MIT"`, `"private": true`, `"type": "module"`, `"packageManager": "pnpm@12.26.0"`. Add runtime deps `svelte@^5.60.2 valibot@^1.6.0`; dev deps at the versions in Tech Stack plus `@eslint/js`, `globals`, `@types/node`, `@playwright/test`. Run `pnpm licenses list` and confirm only MIT/Apache-2.0/ISC/BSD/0BSD/BlueOak appear.
- [ ] **Step 2:** Configs: tsconfig strict + `noUncheckedIndexedAccess`; Vitest in `vite.config.ts` with `environment: 'jsdom'`, coverage v8 `thresholds.lines: 80`, include `src/**/*.{ts,svelte}`, exclude `src/main.ts`; Playwright projects `webkit-iphone-17` (402×874, `isMobile`, `hasTouch`), `webkit-iphone-17-pro-max` (440×956), `chromium-desktop` (1440×900), `webServer: pnpm build && pnpm preview`.
- [ ] **Step 3: Write failing tests.** `src/App.test.ts`: `renders the app heading` — `render(App)`; expect heading "Budget Balancer". `tests/e2e/smoke.spec.ts`: `home page loads` — `page.goto('/')`; heading visible. Run `pnpm test` → FAIL (App has no heading).
- [ ] **Step 4:** `App.svelte` renders `<h1>Budget Balancer</h1>`; add `types.ts` with the constants above.
- [ ] **Step 5:** Scripts per Global Constraints; `check` = `pnpm typecheck && svelte-check && pnpm lint && pnpm format:check && pnpm coverage && pnpm build`. Run `pnpm check` and `pnpm exec playwright install webkit chromium && pnpm exec playwright test` → all green.
- [ ] **Step 6:** CI workflow: on push/PR and `schedule: cron '0 13 * * 1'`; steps checkout, pnpm setup, `pnpm install --frozen-lockfile`, `pnpm check`, Playwright, `pnpm audit --audit-level=high`.
- [ ] **Step 7:** README (purpose, setup incl. registering a YNAB OAuth app with redirect URIs `http://localhost:5173/` and production URL, `VITE_YNAB_CLIENT_ID` in `.env`, run, test, config). `.env.example`: `VITE_YNAB_CLIENT_ID=your-ynab-oauth-client-id`. `CLAUDE.md`: commands only + approved differences (spec/plan live in `docs/design/`). ADR 0001: Svelte + Valibot + plain fetch.
- [ ] **Step 8: Commit** `chore: scaffold Svelte + TypeScript project with CI`.

---

### Task 2: Money helpers

Priority P1 · Depends on: 1 · Branch: `feat/money`

**Files:** Create `src/lib/money.ts`, `src/lib/money.test.ts`.

**Produces:**

```ts
export function formatMoney(milli: Milli, currency?: string): string; // Intl, en-US, default 'USD'
export function roundToUnit(milli: Milli, unit?: Milli): Milli; // default 1000, half away from zero
export function distribute(total: Milli, weights: readonly number[]): Milli[]; // largest remainder, sums exactly to total; all-zero weights → all 0
```

_As built (PR #16):_ also exports `assertNonNegativeInteger(name, value)`, the shared check every domain module uses to reject bad input. All three functions throw `RangeError` when an amount is not a safe integer. `formatMoney` also throws on an invalid currency code, and an amount that rounds to zero shows without a minus sign. `roundToUnit` throws unless `unit` is a positive integer. `distribute` needs weights that are non-negative safe integers with a safe-integer sum. It uses exact BigInt arithmetic, gives ties to the earlier entry, and splits a negative total as its absolute value, then negates it. With empty or all-zero weights every share is 0, so the caller must treat the whole total as unallocated.

_As built (PR #62, issue #45):_ `Milli` is now a branded type, `number & { readonly [milliBrand]: true }` in `domain/types.ts`, so a plain number (a dollar or cent amount, a percent, a count) is a type error where milliunits are expected ([ADR 0015](../adr/0015-branded-milliunit-type.md)). `money.ts` exports `milli(value)`, the only place a number becomes a `Milli`: it throws `RangeError` on NaN, an infinite value or a fraction, but not past the safe integer range, which stays with the schemas and the existing total checks (a total of YNAB amounts can pass it, and the screens show that as "too large"). The YNAB, setup and stored-preview schemas brand amounts with `v.transform(milli)`. `roundToUnit`, `distribute` and `parseMoneyInput` return `Milli`, and domain code wraps the result of arithmetic on amounts in `milli()`. Percents, shares, weights, counts, cadences and the `RoundingUnit` setting stay plain `number`; code that uses the rounding unit as an amount wraps it. Arithmetic results kept or returned as an amount are wrapped in `milli()`; running totals used only for checks stay plain. Tests that pass NaN, an infinite value or a fraction to check a function's own guard use the test-only `uncheckedMilli` (`src/lib/test-money.ts`). Four "too large" catches (`Workspace`, `IncomeCalculator`, the setup schema's income check) treat any `RangeError` as an overflow, so a future `milli()` throw there would read as "too large"; ADR 0015 records this. No behaviour changes. Spec §3 "Money" updated to name the type.

- [ ] **Step 1: Failing tests:** `formatMoney(123930) === '$123.93'`; `formatMoney(-220) === '-$0.22'`; `roundToUnit(1500) === 2000`; `roundToUnit(-1500) === -2000`; `distribute(200000, [1,16,4])` sums to 200000 and equals `[9524, 152381, 38095]`; `distribute(100, [0,0])` equals `[0,0]`; `distribute(1, [1,1,1])` sums to 1.
- [ ] **Step 2:** `pnpm test src/lib/money.test.ts` → FAIL (module missing).
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Tests pass; `pnpm check` green.
- [ ] **Step 5: Commit** `feat: add milliunit money helpers`.

---

### Task 3: YNAB response schemas

Priority P1 · Depends on: 1 · Branch: `feat/ynab-schemas`

**Files:** Create `src/lib/ynab/schemas.ts`, `src/lib/ynab/schemas.test.ts`, `tests/fixtures/categories.json` (hand-written, fake data, covers every goal type and cadence in spec §5.3, a hidden, a deleted, the "Credit Card Payments" group, "Inflow: Ready to Assign").

**Produces:**

```ts
export const PlanSummarySchema;
export type PlanSummary = { id: string; name: string; last_modified_on: string | null };
export const PlansResponseSchema; // { data: { plans: PlanSummary[] } }
export const YnabCategorySchema;
export type YnabCategory = {
  id: string;
  category_group_id: string;
  category_group_name?: string;
  name: string;
  hidden: boolean;
  internal: boolean;
  deleted: boolean;
  budgeted: number;
  goal_type: 'TB' | 'TBD' | 'MF' | 'NEED' | 'DEBT' | null;
  goal_target: number | null;
  goal_target_date: string | null;
  goal_cadence: number | null;
  goal_cadence_frequency: number | null;
  goal_months_to_budget: number | null;
  goal_overall_funded: number | null;
  goal_overall_left: number | null;
  goal_snoozed_at: string | null;
};
export const CategoriesResponseSchema; // { data: { category_groups: { id, name, hidden, internal, deleted, categories: YnabCategory[] }[] } }
```

Unknown extra fields are allowed and dropped (`v.object`, not `strictObject`).
_As built (PR #19):_ `internal` added (required in spec v1.95.0); `category_group_name` is optional as in the spec, so never filter on it; `goal_cadence_frequency` has no bound (YNAB ignores it for cadences 3–12 and 14), so Task 6 must check it before dividing. _Decided 2026-12-05:_ absent goal fields stay `v.nullish(…, null)` as the spec allows (not required keys); a renamed field would show every goal as $0, which is visible at once.

- [ ] **Step 0:** Check the field names and the plans/categories paths against https://api.ynab.com/papi/open_api_spec.yaml; adjust the type above if they differ, and note the spec version in a comment.
- [ ] **Step 1: Failing tests:** fixture parses; a category with `goal_type: 'XYZ'` fails with a Valibot issue whose path includes `goal_type`; missing `id` fails.
- [ ] **Step 2–4:** run → FAIL; implement; run → PASS.
- [ ] **Step 5: Commit** `feat: validate YNAB plan and category responses`.

---

### Task 4: GET-only YNAB client

Priority P1 · Depends on: 3 · Branch: `feat/ynab-client`

**Files:** Create `src/lib/ynab/client.ts`, `src/lib/ynab/client.test.ts`.

**Produces:**

```ts
export type YnabError =
  | { kind: 'unauthorized' }
  | { kind: 'rate_limited' }
  | { kind: 'network' }
  | { kind: 'invalid_response'; detail: string }
  | { kind: 'http'; status: number };
export type Result<T, E> = { ok: true; value: T } | { ok: false; error: E };
export interface YnabClient {
  listPlans(): Promise<Result<PlanSummary[], YnabError>>;
  listCategories(planId: string): Promise<Result<YnabCategory[], YnabError>>; // flattened, hidden/deleted/CC-payment/internal removed
}
export function createYnabClient(token: string, fetchFn?: typeof fetch): YnabClient;
```

`Result` lives in `src/lib/result.ts` (create it here). The client exposes no method that writes, and every request uses `method: 'GET'`.
_Decided 2026-12-05:_ a response that fails the schema fails the whole call (no per-category parsing), so no goal drops silently out of the math. The `invalid_response` `detail` names where it failed: the category's `name` when the issue is inside one, plus the field (for example `Category "Groceries": goal_type`), built from the Valibot issue path. It never includes amounts or the token.
_As built (PR #21):_ only the first Valibot issue is described. Outside a category, or for a category with no usable name, `detail` is the dot path (for example `data.plans`), or `response body` when there is no path. `detail` can hold a category name, which is the user's own text, so never log it. A token that is not a valid RFC 6750 bearer token returns `unauthorized` without sending a request. A body that is not JSON is `invalid_response` (`body is not JSON`); a body that fails to download is `network`. Requests also send `Accept: application/json`, and the plan ID is URL-encoded. YNAB sends the "Credit Card Payments" group with `internal: false`, so the client drops it by name; the client test pins that name.
_As built (PR #30, issue #22):_ `listPlans(options?)` and `listCategories(planId, options?)` take `RequestOptions = { signal?: AbortSignal }`, and `YnabError` gains `{ kind: 'aborted' }`. Each request times out after 30 s, body included, as `network`. Once `signal` is aborted the call resolves to `aborted`, even if the response had already arrived, and an already-aborted signal sends no request (and wins over an invalid token). Calls never reject. Any abort of `signal` counts as a cancel, so pass one that only user actions abort, not one with its own timeout. Task 10 must treat `aborted` as "drop the result", not an error, and should cancel the previous plan's request when the user switches plans. See [ADR 0005](../adr/0005-ynab-request-timeout-and-cancel.md).

_As built (PR #50, issue #42):_ categories are now parsed one by one, which replaces the 2026-12-05 decision above and the `goal_type` → `invalid_response` expectation in Step 1 below ([ADR 0012](../adr/0012-parse-ynab-categories-one-by-one.md); spec §5.2 updated to match). `listCategories` returns `Result<CategoryList, YnabError>`, where `CategoryList = { readonly categories: readonly YnabCategory[]; readonly skipped: readonly UnreadCategory[] }` and `UnreadCategory = { id, name, field }`, each `string | null`. For a category that fails `YnabCategorySchema`: `id` is its raw `id` if that is text; `name` is its raw `name` if that is text and not blank; `field` is the dot path of the first Valibot issue inside it (for example `goal_type`), or `null` when it is not an object. No field values are kept. A skipped category is not listed when it would be dropped anyway: its group is hidden, deleted, internal or "Credit Card Payments", or its own raw `hidden`, `deleted` or `internal` is `true`. Each group's schema output also has `skipped: SkippedCategory[]`, which is `UnreadCategory` plus `ignorable`. An envelope failure (the response, `category_groups`, a group's own fields, or `categories` that is not an array) still fails the call. `invalid_response.detail` is now `body is not JSON`, `response body`, or a dot path, and never holds a category name. The store keeps the skipped list in `skippedCategories`, replaced on each successful load, kept when a reload fails, and cleared when a plan closes. An import treats skipped IDs as live, so their settings are kept and not counted as dropped. The Workspace shows `skippedCategoriesMessage` (name and field, for example `Groceries (goal_type)`) as a visible banner with `aria-hidden`, read out by an always-mounted visually hidden `role="status"` line. Names are the user's own text, so never log them. _Decided 2026-12-08:_ this reaffirms Task 3's decision that goal fields keep `v.nullish`: YNAB's OpenAPI spec does not list them as required, and with per-category parsing, requiring the keys would skip valid categories. _Decided 2026-12-08:_ a 429 does not read `Retry-After`. YNAB documents none on a 429 and describes a rolling one-hour window. A browser could not read the header anyway: `api.ynab.com` sends an empty `Access-Control-Expose-Headers` (checked 2026-12-08), and `Retry-After` is not CORS-safelisted. The `rate_limited` message says to try again later, within up to an hour. Revisit if YNAB exposes the header.

_As built (PR #61, issue #60):_ `listCategories` no longer drops a group for its own `internal` flag. YNAB sets `internal: true` on ordinary, visible groups: in a real plan, groups YNAB created (Bills, Frequent, Non-Monthly, Goals), "Credit Card Payments" and "Hidden Categories" all had it, so whole groups of goals went missing with no notice. A group is now dropped only when it is hidden, deleted or named "Credit Card Payments". The group schema no longer reads `internal`, so a missing or odd value cannot fail the call and the flag is not on `YnabCategoryGroup`. Categories are still dropped when their own `hidden`, `deleted` or `internal` is `true`; in that plan, only the three "Internal Master Category" categories were `internal`, and that group is now kept, so their own flags are their only guard. A malformed category in a visible group marked internal, other than "Credit Card Payments", is now listed in `skipped`, unless the category itself is hidden, deleted or internal; a malformed `internal` on "Inflow: Ready to Assign" is therefore named in the notice. This replaces "internal" in the PR #50 note's list of groups whose skipped categories are not reported, the "drop hidden, deleted, `internal` groups" instruction in Step 1 below (do not filter groups on `internal`), and the PR #21 note's claim that YNAB sends "Credit Card Payments" with `internal: false`; ADR 0012 is marked as superseded in part. The "Credit Card Payments" name is now that group's only guard: a test pins that card payment categories in a group with another name are kept. The test fixture marks "Bills" and "Credit Card Payments" `internal: true`, adds an empty "Hidden Categories" group, and holds "Inflow: Ready to Assign", "Uncategorized" and "Deferred Income SubCategory" in "Internal Master Category". Spec §5.2 updated to match.

- [ ] **Step 1: Failing tests** (inject a fake `fetchFn`, no network): sends `Authorization: Bearer t` to `https://api.ynab.com/v1/plans`; every call's `init.method === 'GET'`; 401 → `{kind:'unauthorized'}`; 429 → `rate_limited`; `fetchFn` throws → `network`; 200 with bad body → `invalid_response`; a bad `goal_type` in one category → `invalid_response` whose `detail` names that category and `goal_type`, and contains no amounts; 500 → `{kind:'http', status:500}`; `listCategories` drops hidden, deleted, the "Credit Card Payments" group and "Inflow: Ready to Assign". Filter groups before flattening (drop hidden, deleted, `internal` groups and the group named "Credit Card Payments"), then drop hidden, deleted and `internal` categories. Do not use `category_group_name`: it is optional in the spec.
- [ ] **Step 2–4:** FAIL → implement → PASS.
- [ ] **Step 5: Commit** `feat: add read-only YNAB API client`.

---

### Task 5: OAuth implicit grant

Priority P1 · Depends on: 1 · Branch: `feat/oauth`

**Files:** Create `src/lib/auth/oauth.ts`, `src/lib/auth/oauth.test.ts`, `docs/adr/0002-oauth-implicit-read-only.md`.

**Produces:**

```ts
export function buildAuthorizeUrl(clientId: string, redirectUri: string, state: string): string;
export type AuthError = 'state_mismatch' | 'access_denied' | 'malformed';
export function parseAuthCallback(
  hash: string,
  expectedState: string | null,
  nowMs: number,
): Result<{ token: string; expiresAt: number }, AuthError>;
export function beginLogin(
  storage: Storage,
  location: Pick<Location, 'assign' | 'origin' | 'pathname'>,
  clientId: string,
  randomState?: () => string,
): void; // saves state, redirects
export function saveToken(storage: Storage, t: { token: string; expiresAt: number }): void;
export function loadToken(
  storage: Storage,
  nowMs: number,
): { token: string; expiresAt: number } | null; // null if expired
export function clearToken(storage: Storage): void;
```

Storage is always `sessionStorage` in the app; tests pass a fake.
_As built (PR #23):_ adds `consumeLoginState(storage): string | null`, which returns the saved state and removes it, so a state is accepted at most once. Task 10 must call it only when the URL fragment holds an OAuth response (`access_token`, `error` or `state`); on an ordinary page load it would discard a login still in progress. The token type is exported as `StoredToken` (read-only). `parseAuthCallback` checks state before anything else, so a missing or empty saved state, or a missing or different `state`, is always `state_mismatch`. Any OAuth `error` other than `access_denied` is `malformed`. `expires_in` may be absent (the lifetime defaults to 7200 s); when present it must be a positive whole number, and it is capped at 7200 s. `loadToken` also removes an expired, corrupt or invalid entry. Storage keys are `bb.oauth.state` and `bb.oauth.token`. Storage write errors (for example `QuotaExceededError`) propagate. The returned `state` and `error=access_denied` follow RFC 6749 §4.2.2, because YNAB does not document them; a real login has not yet confirmed them.

- [ ] **Step 0:** Confirm the authorize URL and parameters at https://api.ynab.com/#oauth-applications (expected `https://app.ynab.com/oauth/authorize?client_id=…&redirect_uri=…&response_type=token&scope=read-only&state=…`).
- [ ] **Step 1: Failing tests:** URL has `response_type=token`, `scope=read-only`, encoded `redirect_uri`, the given `state`; `parseAuthCallback('#access_token=abc&token_type=bearer&expires_in=7200&state=xyz','xyz',1000)` → `{token:'abc', expiresAt: 7201000}`; wrong state → `state_mismatch`; `#error=access_denied` → `access_denied`; missing token → `malformed`; `loadToken` returns null when `nowMs >= expiresAt`.
- [ ] **Step 2–4:** FAIL → implement (`crypto.randomUUID` default state) → PASS.
- [ ] **Step 5:** ADR 0002: why implicit grant + read-only over a personal token.
- [ ] **Step 6: Commit** `feat: add read-only YNAB OAuth implicit grant`.

---

### Task 6: Goal normalization and back-conversion

Priority P1 · Depends on: 2, 3 · Branch: `feat/goals`

**Files:** Create `src/lib/domain/goals.ts`, `src/lib/domain/goals.test.ts`.

**Produces:**

```ts
export type Goal =
  | {
      kind: 'repeating';
      amount: Milli;
      unit: 'week' | 'month' | 'year';
      every: number;
      snoozed: boolean;
    } // amount per period
  | {
      kind: 'dated';
      target: Milli;
      targetDate: string;
      monthsLeft: number;
      fundedBefore: Milli;
      snoozed: boolean;
    }
  | { kind: 'balance'; target: Milli; snoozed: boolean }
  | { kind: 'none' };
export function toGoal(c: YnabCategory): Goal;
export function monthlyEquivalent(g: Goal, planningMonthly?: Milli): Milli; // balance → planningMonthly ?? 0; none → 0
export function withMonthly(g: Goal, monthly: Milli, unit?: Milli): Goal; // rounds amount/target with roundToUnit; balance/none returned unchanged
export function sameYnabGoal(a: Goal, b: Goal): boolean; // used for auto-done
export function describeGoal(g: Goal): string; // "$60/week", "$1,200 by Jun 2027"
```

Mapping (spec §5.3): cadence 1 → month every `frequency`; 2 → week every `frequency`; 13 → year every `frequency`; 3–12 → month every `cadence − 1`; 14 → year every 2; MF/DEBT with cadence null/0 → month every 1; TBD, or NEED with cadence 0 and a date → `dated` with `fundedBefore = goal_overall_funded − budgeted`; TB, or NEED with cadence 0 and no date → `balance`.
Monthly: week → `amount × 52 / (12 × every)`; month → `amount / every`; year → `amount / (12 × every)`; dated → `(target − fundedBefore) / monthsLeft` (monthsLeft 0 → treat as 1). Round to integer milli with `Math.round`.
Back-conversion inverts these; dated → `target = monthly × monthsLeft + fundedBefore`, date kept.
_As built (PR #25):_ a missing or non-positive `goal_cadence_frequency` on cadence 1, 2 or 13 reads as 1. `balance` goals carry a `reason`: `target-balance` (TB, or NEED with no repeat and no date), or a flag for data the app cannot read: `no-date` (TBD with no date), `no-months` (dated goal with null `goal_months_to_budget`), `no-target` (null `goal_target`, target 0) and `negative-target`. `fundedBefore` is clamped at 0, so a dated goal never gets a negative target. The dated monthly amount is `(target − fundedBefore) ÷ monthsLeft`, never below 0 (spec §5.3 updated to match: it stays independent of this month's assignment when a goal is funded past its target). `withMonthly` returns the same goal when the monthly amount equals its current equivalent (so no-op suggestions never reach the change list), rounds once straight to `unit`, and throws `RangeError` on a negative or non-integer amount or a bad `unit` on every path. `sameYnabGoal` ignores `snoozed`, `reason`, `monthsLeft` and `fundedBefore`.

- [ ] **Step 1: Failing tests** (all milli): weekly $60 → 260000; yearly $1,200 → 100000; cadence 4 $300 → 100000; cadence 1 freq 2 $200 → 100000; cadence 14 $2,400 → 100000; DEBT $250 → 250000; TBD target 1,200,000, overall_funded 600,000, budgeted 100,000, months 7 → fundedBefore 500,000, monthly 100,000; TB with no planning amount → 0, with 50000 → 50000; snoozed flag carried; `withMonthly(weekly60, 216667)` → `$50/week`; `withMonthly(dated, 50000)` → target 850,000, same date; `describeGoal` for dated → `"$1,200 by Jun 2027"`; **Review Focus 5:** `sameYnabGoal(weekly60, withMonthly(weekly60, monthlyEquivalent(weekly60)))` is true.
- [ ] **Step 2–4:** FAIL → implement → PASS.
- [ ] **Step 5: Commit** `feat: normalize YNAB goals to monthly amounts`.

---

### Task 7: Income and split

Priority P1 · Depends on: 1 · Branch: `feat/income-split`

**Files:** Create `src/lib/domain/income.ts`, `src/lib/domain/split.ts`, and their tests.

**Produces:**

```ts
export function planningIncome(sources: readonly IncomeSource[]): {
  monthly: Milli;
  retirementMonthly: Milli;
};
export interface SplitRow {
  categoryId: string;
  group: Group | 'untagged';
  monthly: Milli;
}
export interface GroupSummary {
  group: Group;
  monthly: Milli;
  percent: number | null;
  target: Milli;
  gap: Milli;
} // gap = target − monthly
export interface Split {
  income: Milli;
  groups: Record<Group, GroupSummary>;
  untagged: Milli;
  excluded: Milli;
  unplanned: Milli;
} // unplanned = income − need − want − savings − untagged
export function computeSplit(
  rows: readonly SplitRow[],
  excludedMonthly: Milli,
  income: { monthly: Milli; retirementMonthly: Milli },
  shares: TargetShares,
): Split;
```

Retirement monthly is added to `savings.monthly` as a locked row (the UI shows it as "Retirement (pre-paycheck)").
_As built (PR #26):_ `planningIncome` sums exact yearly milliunits and divides by 12 once. It throws `RangeError` on a negative or non-integer amount or paycheck count, a set-aside larger than net pay (retirement is withheld before the paycheck, so it cannot fund one), or a total past the safe integer range. `computeSplit` requires whole-number shares totalling 100 (Task 9's setup schema must enforce this) and splits targets with `distribute`, so they sum exactly to income. It throws `RangeError` on a negative or non-integer amount, retirement larger than income, a row with an unknown group, or a total past the safe integer range. `percent` is `null` only when income is 0; with zero income every target is 0, so gaps are meaningful only when `percent` is not `null`.

- [ ] **Step 1: Failing tests:** sources A $2,400 × 26 and B ($2,000 − $300 set-aside + $150 retirement) × 20 → `monthly 8_283_333`, `retirementMonthly 250_000`; empty sources → 0; split with income 0 → every `percent === null` (**Review Focus 2**), no `NaN`; a known split computes percents to one decimal and gaps; untagged rows counted in `untagged` and in `unplanned`; excluded not in percents.
- [ ] **Step 2–4:** FAIL → implement → PASS.
- [ ] **Step 5: Commit** `feat: compute planning income and 50/30/20 split`.

---

### Task 8: Suggestion engine

Priority P1 · Depends on: 2 · Branch: `feat/suggest`

**Files:** Create `src/lib/domain/suggest.ts`, `src/lib/domain/suggest.test.ts`, `docs/adr/0003-tier-weighted-suggestions.md`.

**Produces:**

```ts
export interface SuggestItem {
  id: string;
  monthly: Milli;
  tier: Tier;
  locked: boolean;
  minimumMonthly: Milli;
}
export interface Suggestion {
  amounts: Record<string, Milli>;
  shortfall: Milli;
} // amounts for every item, locked unchanged
export function suggestForGroup(
  items: readonly SuggestItem[],
  target: Milli,
  weights: TierWeights,
): Suggestion;
export function boostWeights(w: TierWeights): TierWeights; // mirror: S↔D, A↔C, B↔B
```

Algorithm (water-filling): delta = target − Σmonthly. Cut (delta < 0): eligible = unlocked items with headroom `monthly − minimumMonthly > 0`; loop: `distribute(|remaining|, weights of eligible)`; any item whose share exceeds headroom is set to its floor, removed, and its overflow stays in `remaining`; repeat until no item overflows or none remain; leftover is `shortfall`. Boost (delta > 0): unlocked items, `boostWeights`, no cap. Total weight 0 or no eligible items → amounts unchanged, `shortfall = |delta|`.
_As built (PR #27):_ a cut stops when the eligible items left all weigh 0; goals already held at their floor stay there and the rest is the shortfall. A goal already below its minimum is not cut. `suggestForGroup` throws `RangeError` when an amount, minimum, target or weight is not a non-negative safe integer, an id repeats, a tier is not one of S–D, or the group total or the items' cut or boost weights sum past the safe integer range. `amounts` has no prototype, so any id (even `__proto__`) is an ordinary key.

- [ ] **Step 1: Failing tests** (weights default): items A(S)400k, B(D)400k, C(B)400k, target 1,000,000 → A 390,476, B 247,619, C 361,905, shortfall 0; same with B minimum 300k → A 380,000, B 300,000, C 320,000; boost: same items, target 1,410,000 → A 560,000, B 410,000, C 440,000; locked item never changes; **Review Focus 4:** all locked, target 0 → amounts unchanged, shortfall 1,200,000; all at minimum → shortfall equals the cut; delta 0 → unchanged; sum of amounts equals target whenever shortfall is 0.
- [ ] **Step 2–4:** FAIL → implement → PASS.
- [ ] **Step 5:** ADR 0003: tiers over head-to-head; weighted spread over bottom-up.
- [ ] **Step 6: Commit** `feat: add tier-weighted suggestion engine`.

---

### Task 9: Setup schema, storage, sharing

Priority P2 · Depends on: 1 · Branch: `feat/setup-sharing`

**Files:** Create `src/lib/setup/setup-schema.ts`, `src/lib/setup/storage.ts`, `src/lib/setup/share.ts`, tests for each.

**Produces:**

```ts
export const SetupSchema;
export function defaultSetup(planId: string): Setup;
export interface Preview {
  amounts: Record<string, Milli>;
  handEdited: string[];
  done: string[];
} // monthly per category id
export function loadSetup(storage: Storage, planId: string): Setup; // invalid/missing → defaultSetup
export function saveSetup(storage: Storage, s: Setup): void;
export function loadPreview(storage: Storage, planId: string): Preview;
export function savePreview(storage: Storage, planId: string, p: Preview): void;
export type ShareError = 'corrupt' | 'unsupported_version' | 'invalid';
export function encodeShareFragment(s: Setup): Promise<string>; // "setup=" + base64url(deflate-raw(JSON))
export function decodeShareFragment(hash: string): Promise<Result<Setup, ShareError>>;
export function setupToFile(s: Setup): Blob; // application/json, pretty JSON
export function setupFromFileText(text: string): Result<Setup, ShareError>;
export function reconcile(
  s: Setup,
  liveCategoryIds: readonly string[],
): { setup: Setup; dropped: number };
```

Keys: `bb:setup:<planId>`, `bb:preview:<planId>`. `CompressionStream('deflate-raw')`.

- [ ] **Step 1: Failing tests:** encode → decode round-trips a full setup; random text → `corrupt`; `version: 2` → `unsupported_version`; negative paychecks → `invalid`; storage round-trip; corrupt localStorage → default; **Review Focus 3:** `reconcile` with 3 stale IDs → `dropped === 3`, those keys removed. (Confirm `CompressionStream` exists in jsdom/Node 22+; if not, set the Vitest environment of `share.test.ts` to `node`.)
- [ ] **Step 2–4:** FAIL → implement → PASS.
- [ ] **Step 5: Commit** `feat: persist and share setup`.

_As built (PR #28):_ `loadSetup` and `loadPreview` return `{ value, problem }`: the default value plus why a saved entry was not used (`corrupt`, `invalid`, `unsupported_version`, or `other_plan` when the entry holds another plan's setup); the entry is kept, and the store must warn before saving over it. `reconcile(s, planId, liveIds)` also sets the plan ID it imports into. `saveSetup`, `savePreview`, `encodeShareFragment` and `setupToFile` validate first and throw `RangeError` naming the bad fields; they write only the schema's fields. The schema requires whole-number shares totalling 100, a set-aside no larger than net pay, non-empty unique income source IDs, and upper bounds (amounts ≤ 100 million units, paychecks ≤ 366, weights ≤ 1,000,000; income checked with `planningIncome`), so no valid setup makes the domain functions throw. Unknown keys are dropped. Only a whole-number version above 1 is `unsupported_version`. A link may inflate to at most 1 MiB. Extra exports: `parseSetup`, `setupToJson`, `validOrThrow`, `emptyPreview`. `share.test.ts` runs in the `node` environment (jsdom's `Blob` has no `stream()`). Callers check for `#setup=` before decoding. _Decided 2026-12-07 (PR #34):_ `Preview` stores proposed goals in YNAB's terms (`proposed`, `from`) in place of monthly `amounts`; see Task 13's note and ADR 0006.

---

### Task 10: App shell — connect, plan picker, store

Priority P2 · Depends on: 4, 5, 9 · Branch: `feat/app-shell`

**Files:** Create `src/lib/state/app.svelte.ts`, `src/components/ConnectScreen.svelte`, `src/components/PlanPicker.svelte`, `src/components/Workspace.svelte` (layout only), `src/app.css`, `tests/e2e/fixtures.ts` (Playwright `page.route('https://api.ynab.com/**')` returning `tests/fixtures/*.json`; sets `sessionStorage` state and navigates to `/#access_token=t&expires_in=7200&state=s`), `tests/e2e/connect.spec.ts`, component tests. Modify `src/App.svelte`.

**Produces (`app.svelte.ts`):** `createAppStore(deps: { storage: Storage; session: Storage; client: (token: string) => YnabClient; now: () => number })` with runes state `phase: 'signed-out' | 'choosing-plan' | 'loading' | 'ready' | 'expired' | 'error'`, `plans`, `planId`, `categories: YnabCategory[]`, `setup: Setup`, `preview: Preview`, and methods `handleCallback(hash)`, `choosePlan(id)`, `reload()`, `updateSetup(fn: (s: Setup) => Setup)`, `updatePreview(fn)`. Setup and preview save on every change.

_As built (PR #31):_ `createAppStore` returns an `AppStore`. `AppDeps` adds `beginLogin: (() => void) | null` (`null` when the build has no client ID; see `readClientId` in `config/config.ts`), read through `canConnect` and `connect()`. Extra state: `plan` (derived summary), `error: AppError | null` (`auth`, `ynab` (never `aborted`/`unauthorized`), `storage`, `unexpected`), `loadProblems` and `unsaved: { setup, preview }`; `setup` is `null` until a plan is open. Extra methods: `start(hash)` (page load; only an `isOAuthResponse` fragment, new in `oauth.ts`, consumes the login state, and `boot()` strips it from the URL first), `switchPlan()`, `retry()`, `replaceSavedData()`. The async methods never reject on an expected failure: YNAB errors, and a storage `DOMException` on any read or write, become `phase: 'error'`; any other throw becomes `unexpected` and is rethrown. At most one request is in flight, and starting one, expiry or `switchPlan` aborts the one before, whose result is dropped. 401 or an expired token clears the token and sets `expired` but keeps the plan, categories, setup and preview; an open plan stays in `Workspace` through `expired` and `error`. `updateSetup`/`updatePreview` throw `RangeError` on an invalid value or a setup for another plan, and do not save an entry listed in `loadProblems`; a failed save sets that entry's `unsaved` flag until it is next saved. Failing to save `bb:last-plan` (spec §5.1 and §5.11 updated to match) is ignored. Exports: `PreviewSchema` from `setup/storage.ts`; `openStorage` (`state/browser.ts`) returns `null` when site storage is blocked, and `main.ts` then shows a message. Layout: tabs below 768 px; three columns from 768 px; summary and changes in a side panel from 1024 px. Task 11 fills the group panels and the summary slot. Component tests stub `matchMedia` with `stubViewport`; e2e calls `mockYnab(page)` before the first `goto`, and it refuses (and records in `otherHosts`) every other non-localhost host.

_As built (PR #52, issue #51):_ the visual design (ADR 0013) lives in `src/app.css`. Colours come
from tokens defined once for each scheme (`--canvas`, `--surface`, `--surface-raised`, `--text`,
`--muted`, `--border`, `--accent`, `--on-accent`, `--danger`, `--focus`, `--need`, `--want`,
`--savings`, `--hover-border`, `--glow`), along with `--radius`, `--radius-pill`, `--duration`
and `--ease`. Components use these tokens only: `src/styles.test.ts` fails on a colour literal in
a `<style>` block, and `src/theme.test.ts` checks the token pairs the app uses for WCAG AA in both schemes. Its
`contrastRatio` and `readTokens` helpers are private to that test file; there is no
`src/theme.ts`. Accent and danger are not text on `--surface-raised` (about 4.45:1 in Latte).
A `Record<Group, string>` in that test fails type checking until a new group gets its
`[data-group]` rule.
An element that belongs to one group carries `data-group="need|want|savings"`, which sets
`--group`. A new group-coloured element needs that attribute, and text in a group colour goes on
`--surface` only. Panels use `--surface` on the `--canvas` page. Hover, press and the primary
glow are global rules that skip `:disabled`, and they turn off under `prefers-reduced-motion`.
Under `forced-colors: active`, the selected tier (`[aria-checked='true']`), the pressed lock (`[aria-pressed='true']`) and the selected tab (`[aria-selected='true']`) are filled with the system `Highlight` and `HighlightText` colours, in scoped rules in `GoalRow.svelte` and `Workspace.svelte`, and keep a `CanvasText` focus ring. An outline there would hide focus. The hover tests run only on chromium-desktop, because every WebKit project is a touch iPhone. The font
is `@fontsource-variable/manrope`, and `vite.config.ts` keeps `.woff2` files out of `data:`
URLs for the CSP. The e2e `expectAccessible` waits for transitions to finish, and `a11y.spec.ts`
runs in both colour schemes.

_As built (PR #54, issue #43):_ handled failures that the user sees without detail now write one structured console entry through `log(level, event, fields)` in `src/lib/log.ts` ([ADR 0014](../adr/0014-structured-console-logger.md)). The entries hold no financial data and no tokens, so spec §5.11 stays as it is. `EVENTS` is a closed list. Each event names the fields it may carry, and each field has a closed type: `reason` (`not_json` or `invalid`), `stage` (`request` or `body`), `timedOut` (boolean), `entry` (`setup` or `preview`) and `errorName`. Other exports are the types `ErrorName`, `LogFieldValues`, `LogField`, `LogEvent`, `LogFieldsOf<E>` and `LogLevel`. TypeScript refuses an unknown event, a value outside its type and a missing field. It refuses an unlisted field only in an object literal, so a wider object or a cast reaches the run-time check. At run time `log` drops a field that is not listed or not valid, and does not write an unknown event. `errorName(thrown)` returns only the `name` of a thrown object, as the branded `ErrorName`, so a plain string such as a category name does not type-check as one. Its run-time check only asks for a short identifier, and gives `unknown` otherwise. `log` and `errorName` never throw. Each set of strings is one tuple that gives both its type and its run-time check. A new field needs an entry in `LogFieldValues` and in `VALID`, and the type check refuses `VALID` without it. The app never logs the message of an error, because it can hold user text. The events are as follows. `auth.stored_token_discarded` is a corrupt or invalid stored token, not an expired or missing one. `ynab.request_failed` is a `network` result, with `stage` and `timedOut`. An HTTP status, a bad body and a cancel are not logged. `storage.unavailable`, `storage.failed`, `storage.entry_not_saved`, `storage.last_plan_not_saved` and `storage.forget_failed` are a storage `DOMException`. The share events are `share.link_not_made`, `share.sheet_failed`, `share.copy_failed`, `share.file_unreadable` and `share.link_not_held`. Each entry is `{ app: 'budget-balancer', level, event, fields }`. Failures that the app rethrows, or shows to the user with their cause, are not logged. A new log call must first add its event and fields to `EVENTS`. `log` writes an entry each time a failure happens, so a lasting failure can repeat an entry once for each edit (ADR 0014). Tests that reach a logged failure spy on the console method.

- [ ] **Step 1: Failing tests:** store — callback stores token and lists plans; one plan → skips picker; 401 during `reload()` → phase `expired` and `preview` unchanged (**Review Focus 1**); after reconnect the last plan reloads. e2e — connect → plan picker → workspace shows plan name; the token is removed from the URL.
- [ ] **Step 2–4:** FAIL → implement → PASS (all three Playwright projects).
- [ ] **Step 5:** Layout: below 768 px one column with Needs/Wants/Savings tabs and a sticky summary slot; ≥ 1024 px three columns plus a side panel. Use `env(safe-area-inset-*)`.
- [ ] **Step 6: Commit** `feat: connect to YNAB and choose a plan`.

---

### Task 11: Categorize and current split

Priority P2 · Depends on: 6, 7, 10 · Branch: `feat/categorize`

**Files:** Create `src/components/GoalRow.svelte`, `GroupPanel.svelte`, `SummaryBar.svelte`, `UntaggedList.svelte`, their tests, `tests/e2e/categorize.spec.ts`. Modify `Workspace.svelte`.

- GoalRow: name, `describeGoal`, monthly equivalent, snoozed badge, tag select (Need/Want/Savings/Excluded), tier segmented control S–D (arrow keys), lock toggle, minimum input in the goal's own unit, planning-amount input for `balance` goals only.
- SummaryBar: per group bar with label, `percent`, target and gap in text (not colour alone); untagged and unplanned/overcommitted lines; "Enter your income" when income is 0.

_As built (PR #32):_ the join of categories and setup is a pure module, `domain/categorize.ts`: `categoryRows(categories, setup)` → `CategoryRow[]` (see the type; untouched categories get `DEFAULT_CATEGORY_SETUP`, and no-goal categories are kept at 0), `currentSplit(rows, setup)`, `withCategory(setup, id, patch)` (a `CategoryPatch` key that is `undefined` is ignored; `tag: null` or `planningMonthly: null` removes that key) and `goalPeriod(goal)`. `currentSplit` throws `RangeError` when YNAB's goal amounts total past the safe integer range (YNAB bounds them only to safe integers); `Workspace` catches it and shows a notice in place of the summary, so Task 13 must catch it the same way around any split it computes. `money.ts` adds `parseMoneyInput(text, max?)` (non-negative, at most two decimals, a trailing point allowed, optional `$` and commas; `null` when invalid) and `formatMoneyInput(milli)` (throws on a negative or non-integer amount; rounds sub-cent amounts to the nearest cent with integer arithmetic, so only whole cents read back exactly). Task 12 should reuse `MoneyField.svelte`: it commits on `change`, caps input at `MAX_MILLI` with its own message, announces errors through an always-present live region, and clears an error when `value` changes from outside. Typed text that is not committed is lost if the row moves to another list. GoalRow shows tier, lock and minimum only for goals with a `goalPeriod` (repeating and dated, the ones Task 13's engine can change), and the planning amount only for balance goals, with the reason in text (spec §5.6 updated to match). The minimum is stored per the goal's own period; Task 13 converts it to monthly. When a category's group changes its row is rebuilt in another list, so `Workspace` announces "<name> moved to <group>." in a polite live region, opens that group's tab on phones, and moves focus to the row's new group select. The Untagged list shows once categories have loaded; the summary's Untagged line shows while any untagged category has a goal, even at $0 (spec §5.2 updated to match). On phones the pinned summary shows each group's percent and gap only, and `Workspace` sets `scroll-padding-top` to its height and scrolls a focused control out from under it (WebKit ignores the padding for partly visible controls; spec §5.10 updated to match). The bars are `<meter>` elements hidden from screen readers, and styles are set only through the CSSOM (no inline style attributes, for Task 15's CSP). E2E seeds income in `localStorage` until Task 12; `@axe-core/playwright` (MPL-2.0, dev only) checks the WCAG 2.2 AA tags. _Decided 2026-12-07:_ `categorize.spec.ts` keeps seeding income, since `income.spec.ts` covers typing it in.

- [ ] **Step 1: Failing tests:** tagging a category moves it to that group and updates the summary; arrow keys change tier; locked row shows lock state to screen readers (`aria-pressed`); income 0 → "Enter your income" (**Review Focus 2**); e2e on iPhone 17 viewport: tag three categories, summary percents update; axe check (`@axe-core/playwright` is a dev dep — add it here) reports no violations.
- [ ] **Step 2–4:** FAIL → implement → PASS.
- [ ] **Step 5: Commit** `feat: tag categories and show current split`.

---

### Task 12: Income calculator UI

Priority P2 · Depends on: 7, 10 · Branch: `feat/income-ui`

**Files:** Create `src/components/IncomeCalculator.svelte`, test, `tests/e2e/income.spec.ts`. Modify `Workspace.svelte` (an "Income" section/tab).

- Rows per source: name, net per paycheck, paychecks/year (default 26), smoothing set-aside, retirement. Add/remove source. Shows monthly planning income and retirement monthly live.

_As built (PR #33):_ `IncomeCalculator` takes `sources` and `onchange(sources)` and reports the whole list after each committed edit, add or remove; `Workspace` passes it to `store.updateSetup`. It reports only lists the setup schema accepts: a set-aside above net pay (flagged on whichever field was changed) or a total past the safe integer range is shown as an inline error and not reported. New sources get the first id of the form `s1`, `s2`, … that no source uses, 26 paychecks and $0 amounts. Labels name a source by its name, add its 1-based row position when another source has the same name ("Teaching (2)"), and use "income source <row>" while it has no name. After Add, focus moves to the new source's name field once the parent shows it, and stays on Add if the parent never does. `MoneyField` gains an optional `validate(value) → message | null` prop, and the new `WholeNumberField` (0 to `max` inclusive) has one too. Both now share `CommittedInput` (`components/committed-input.svelte.ts`), so Task 13's fields should use it. Rejected text stays in the field until its saved value changes from outside, even when a sibling field saves. It is checked again whenever the state `validate` reads changes, and saved as soon as it passes. If `onchange` throws, the field shows `NOT_SAVED` and rethrows. In `Workspace` the calculator is an "Income" region that follows the summary in DOM and reading order. On phones it sits below the summary; on desktop it is in the main column, beside the summary, above the Untagged list. It is a section, not a tab. Its `<h3>` holds a disclosure button (`aria-expanded`, ▸/▾ marker) whose text includes the monthly total. It opens whenever a plan with no income sources is opened.

- [ ] **Step 1: Failing tests:** entering the Task 7 example values shows `$8,283.33`; non-numeric or negative input shows an inline error and is not saved; removing a source updates the total.
- [ ] **Step 2–4:** FAIL → implement → PASS.
- [ ] **Step 5: Commit** `feat: add income calculator`.

---

### Task 13: Preview, suggestions, change list

Priority P2 · Depends on: 6, 8, 11 · Branch: `feat/preview`

**Files:** Create `src/lib/domain/changes.ts` + test, `src/components/PreviewControls.svelte`, `ChangeList.svelte`, tests, `tests/e2e/preview.spec.ts`. Modify `GoalRow.svelte` (preview amount input), `SummaryBar.svelte` (current vs preview).

**Produces (`changes.ts`):**

```ts
export interface Change {
  categoryId: string;
  name: string;
  from: string;
  to: string;
  done: boolean;
}
export function buildChangeList(
  cats: readonly YnabCategory[],
  preview: Preview,
  unit: Milli,
): Change[]; // skips no-ops (sameYnabGoal) and balance/none goals
export function autoDone(
  changes: readonly Change[],
  preview: Preview,
  fresh: readonly YnabCategory[],
): string[]; // ids whose YNAB goal now matches preview
```

_As built (PR #34):_ the preview stores proposals, not monthly amounts ([ADR 0006](../adr/0006-change-list-done-items-and-hand-edits.md)): Task 9's `Preview` is now `{ proposed, from, handEdited, done }`, where `proposed` and `from` map category IDs to a `GoalProposal` (new in `types.ts`: a repeating goal's `amount`, `unit` and `every`, or a dated goal's `target` and `targetDate`), and `emptyPreview()` matches; a preview saved with `amounts` loads as `invalid`. `Change` has `status: 'todo' | 'ticked' | 'inYnab'` in place of `done`. `buildChangeList(rows: CategoryRow[], preview)` takes rows, not categories, and needs no unit: it lists grouped categories whose proposal differs from their YNAB goal, ticked only while YNAB still has the `from` goal, plus any category whose YNAB goal now matches its proposal, as `inYnab` from `from`. `autoDone` is not built. `setProposal(preview, id, goal, proposal | null)` is the only way proposals change: a new or different proposal records `from` and clears the tick, and the same one leaves the preview as it is. `toggleDone(preview, id, done)` handles ticks. `DEFAULT_ROUNDING_UNIT` (1000) lives in `changes.ts` until Task 14 makes it a setting, which must be a positive integer. `goals.ts` adds `ChangeableGoal`, `isChangeable`, `toProposal`, `sameProposal`, `applyProposal` (`null` for a dated proposal on a goal no longer dated), `formatGoalAmount` and `formatMonth`, and `withMonthly` keeps a changeable goal's type. `domain/preview.ts` holds the rest. `suggest(rows, setup, preview, unit)` returns `{ preview, shortfalls: GroupShortfall[] }`. It runs `suggestForGroup` per group from the current YNAB goals and holds hand-edited rows as locked at their proposal. It counts balance planning amounts and (in Savings) retirement as fixed. It rounds each result in the goal's own terms, never below its minimum (one unit up instead), and keeps an unchanged proposal. It removes proposals that are no change, for locked goals, and for categories outside the groups (hand edits too), but never one already made in YNAB. It throws `RangeError` as `currentSplit` and `suggestForGroup` do; `Workspace` disables Apply when there is no income or the split is too large (`PreviewControls`' `blocked`), and lets anything else throw. `handEdit(preview, id, goal, value, unit)` proposes the figure as typed and throws unless `checkHandEdit(value, unit)` (a whole number of units) passes. `perPeriod(goal, proposal)` is the field's figure. `previewRows` applies proposals of grouped rows only. `minimumMonthly(goal, minimumPerPeriod)` converts minimums. `shortfallMessage(s, share)` gives spec §5.7's wording. The summary shows the preview split beside the current one, with a notice when the proposals are too large to add up (spec §5.7 and §5.8 updated to match). "Reset preview" empties the preview and stays focusable (`aria-disabled`). E2E: `mockYnab` gains `editCategory(id, fields)`, and `fixtures.ts` gains `seedSetup(page, monthlyIncome, categories)`.

- [ ] **Step 1: Failing tests:** change list shows `"$60/week" → "$50/week"`; a preview amount that rounds back to the current goal yields no entry (**Review Focus 5**); balance goals never listed; after reload with fresh categories matching the preview, the item is done; "Apply suggestions" fills preview from `suggestForGroup` for each group but keeps hand-edited rows; "Reset" clears hand edits; shortfall message text matches spec §5.7.
- [ ] **Step 2–4:** FAIL → implement → PASS.
- [ ] **Step 5: Commit** `feat: preview goal changes with suggestions and change list`.

---

### Task 14: Setup sharing UI and settings

Priority P3 · Depends on: 9, 10 · Branch: `feat/share-ui`

**Files:** Create `src/components/ShareSetup.svelte`, `ImportPrompt.svelte`, `Settings.svelte` (tier weights, target shares that must total 100, rounding unit), tests, `tests/e2e/share.spec.ts`.

- "Send setup" uses `navigator.share({ url })` when available, else copies the link. "Export file" downloads `budget-balancer-setup.json`; "Import file" uses `<input type=file accept="application/json">`. Opening a share link shows the summary and asks "Replace this device's setup?"; a different `planId` adds a warning; the fragment is stripped after the decision.

_As built (PR #35):_ `Setup` gains `roundingUnit` (`RoundingUnit`, one of `ROUNDING_UNITS` = 10, 1000, 5000, 10000 milliunits), still version 1: the schema fills in `DEFAULT_ROUNDING_UNIT` ($1, moved from `changes.ts` to `types.ts`) when stored or shared data leaves it out, so a parsed setup always has it (spec §5.7 and §5.9 updated to match). Changing the unit does not re-round the preview: suggested proposals change on the next Apply, hand edits on Reset, and Settings says so. A share link is stripped from the URL on load (`boot`, or `shareLinkArrived` on `hashchange`; `isShareLink` in `share.ts`) and held in `sessionStorage` under `PENDING_SHARE_KEY`, or in memory if storage refuses it, until the open plan's categories load ([ADR 0007](../adr/0007-hold-share-link-through-sign-in.md); spec §5.9 and §5.11 updated to match; this replaces the step's "stripped after the decision"). The store adds `pendingImport: PendingImport | null` (readable: the setup already `reconcile`d into the open plan, `dropped`, `otherPlan`; or a `ShareError`; `source` is an `ImportSource`), `categoriesLoaded`, `canImport` (false while an import waits), `openShareLink(hash)`, `importFileText(text)` (ignored unless `canImport`), `confirmImport()` (only for the open plan; saves even over a setup listed in `loadProblems`, clearing it once saved; leaves the preview) and `dismissImport()`. One import is offered at a time; answering a link import forgets the held link, answering a file import does not. Every categories load offers a held link if no import waits; `#closePlan` drops the prompt but keeps the link; a link is not offered if another plan opens while it is decoded; a decode that throws forgets the link and rethrows. `domain/settings.ts` adds `checkShares`, `ShareTexts` and `SettingsPatch`; `messages.ts` adds `shareErrorMessage`. In `Workspace`, `ImportPrompt` shows among the banners and takes focus; Settings and `ShareSetup` sit in a closed "Setup" disclosure section after Income. Weights save per field; shares save with "Save shares" only when they total 100, and typed text lapses when the saved shares change. `ShareSetup` builds the link whenever the setup changes, so Send calls `navigator.share` (or the clipboard, then a read-only link field) within the tap; it says when no link can be made. The exported file's URL is revoked after 40 s, and files over 1 MiB are refused unread.

_As built (PR #58, issue #44):_ `types.ts` exports `GROUPS` (a frozen tuple in display order, from which `Group` is derived; the order also breaks ties when `split.ts` divides income) and `GROUP_LABELS` ("Needs", "Wants", "Savings"); use them rather than a local list. `TargetShares` is `Record<Group, number>`, the setup schema's tag list is built from `GROUPS`, and `categorize.ts` exports `isGroup(place)`, which `changes.ts` and `preview.ts` use. `domain/settings.ts` adds `shareTotal(texts)`: the sum while each share is a whole number from 0 to 100 (any total), otherwise `null`, so Settings shows "Total: –" while a share is over 100; `shareTotal` and `checkShares` read the shares by group, not by position. The store adds `linkWaiting`, true only while a share link is held in `sessionStorage` (one held in memory alone would not survive connecting). `start` re-reads it from `sessionStorage`; it is false once a link import is answered, once a decode throws, and once `forgetDevice` has deleted the data. If `sessionStorage` refuses a link, an earlier stored link is removed (logged as `share.link_not_dropped` if that is refused too), so it cannot come back in place of the later one. `ConnectScreen` takes a required `linkWaiting` and, while it is true, fills an always-mounted `role="status"` region with "A shared setup is waiting. It will be shown after you connect and open a plan." It shows on the Connect and Reconnect screens (spec §5.9 updated to match). The later of two links is the one offered: after decoding, a held link is offered only if it is still the held link, and a link opened while an earlier link's question is showing replaces that question. A file's question stays, and a link opened during it stays held. `Workspace` keys `ImportPrompt` on the pending import, so a replacing question mounts afresh and takes focus.

_As built (PR #71, issue #59):_ When decoding a held share link throws (on a plan load or in `openShareLink`), the link is forgotten only if it is still the held link, then the error is rethrown, so the store still moves to the `unexpected` error and the call rejects, as before. A different link opened while the decode ran stays held (and, if `sessionStorage` took it, `linkWaiting` stays true); with no later link, a throw still forgets the link and `linkWaiting` turns false. The later link's decode is not stopped by the error, so its question is offered while the `unexpected` error banner shows; confirming it saves the setup but leaves the error, which clears on `retry` or the next successful load and keeps the question (issue #72 tracks whether to hold the question until then instead). This narrows the PR #35 note's "a decode that throws forgets the link" and the PR #58 note's "once a decode throws" to a throw while that link is still held.

- [ ] **Step 1: Failing tests:** share link opened in a fresh browser context imports after confirm; cancel leaves setup unchanged; stale IDs report "N categories no longer exist"; shares not totalling 100 block saving with an inline error.
- [ ] **Step 2–4:** FAIL → implement → PASS.
- [ ] **Step 5: Commit** `feat: share setup by link or file`.

---

### Task 15: Hardening and Cloudflare deployment config

Priority P3 · Depends on: 11, 12, 13, 14 · Branch: `feat/deploy-config`

**Files:** Create `public/_headers`, `wrangler.jsonc`, `tests/e2e/a11y.spec.ts`, `docs/adr/0004-cloudflare-workers-static-assets.md`. Modify `README.md` (deploy section).

_As built (PR #36):_ the ADR is [0008](../adr/0008-cloudflare-workers-static-assets.md) (0004 was taken; it records the docs check and why not Pages); spec §3 and §6 updated to match. Viewports confirmed: iPhone 17 402×874 (Apple tech specs), 17 Pro Max 440×956 (Apple's compare page). `vite preview` serves `public/_headers` through `previewHeaders` in `build/headers.ts` (`build/` is in the type check and coverage; `tsconfig.json` sets `allowImportingTsExtensions` because Vite's native config loader wants `vite.config.ts`'s import of it to carry `.ts`). The reader joins a header that several rules set, as Cloudflare does, does not serve `/_headers` itself, and throws a line-numbered `SyntaxError` at config load on syntax it does not imitate (`!` detach, placeholders, non-path patterns, non-token names) or past Cloudflare's 100 rules or 2,000 characters a line. Every e2e test now imports `test` and `expect` from `tests/e2e/fixtures.ts`, whose automatic `cspViolations` fixture fails a test on any `securitypolicyviolation`; later e2e specs must do the same. So any change that needs inline styles or scripts, another host, or `data:` beyond images must change `_headers`. Login's `redirect_uri` and share links use the site root (`origin` + `/`), not the page's path, since every path serves the app but only the root is registered. `wrangler` (4.171.0, dev only) has its `esbuild` and `workerd` install scripts denied in `pnpm-workspace.yaml`; CI runs `wrangler deploy --dry-run`. `wrangler.jsonc` has no route: the owner adds the custom domain before the first deploy (README → Deploy). _Decided 2026-12-07:_ the CSP uses `form-action 'none'` in place of Step 2's `form-action https://app.ynab.com`, since no form submits (login navigates with `location.assign`).

_As built (PR #47, issue #39):_ first deployed 2026-12-08; `wrangler.jsonc` routes to the custom domain `budget.garman.one`, and the production redirect URI is `https://budget.garman.one/`. The policy's public URL is `/privacy`: Workers static assets redirects `/privacy.html` there (307), so the existing links still work. Details in [ADR 0008](../adr/0008-cloudflare-workers-static-assets.md#as-built).

_As built (PR #49, issue #48):_ a push to `main` deploys from CI: the `deploy` job in `ci.yml` needs `check` and `audit`, runs in the GitHub environment `production` (secrets `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`; variable `VITE_YNAB_CLIENT_ID`, required, else the job fails), rebuilds with the client ID, and runs `pnpm exec wrangler deploy`. Runs on `main` are no longer cancelled by a newer push; they queue. See [ADR 0011](../adr/0011-deploy-from-ci-on-main.md); ADR 0008's manual-deploy consequence is superseded.

_As built (PR #40, issue #37):_ privacy policy and data deletion, for YNAB's OAuth review (#24). `privacy.html` is a second Vite entry (`build.rolldownOptions.input` in `vite.config.ts`) with no script, styled by `src/app.css` and `src/privacy.css` ([ADR 0009](../adr/0009-static-privacy-policy-page.md); spec §5.11 updated to match). Contact: `privacy@garman.one`. `forgetAppData(storages)` (`state/forget.ts`) removes every `bb.`/`bb:` key, tries every storage even when one fails, then throws the first error; any new storage key must keep that prefix, or deletion misses it. The store adds `forgetDevice(origin: 'here' | 'other-tab' = 'here')`: it cancels the request in flight, closes the plan, clears `plans` and the in-memory share link, then deletes from `session` first and then `storage`. A `DOMException` becomes the new `AppError` `{ source: 'forget' }` (the failure screen offers the control again); any other error is `unexpected` and rethrown. `AppDeps` gains optional `announceForget`, called after a deletion made here; `main.ts` posts on a `BroadcastChannel` (`budget-balancer`) and calls `forgetDevice('other-tab')` on receipt, so other tabs neither keep the sign-in nor write data back. `forgotten` is a getter, true only while `signed-out` after a deletion, cleared by `connect()`. `ForgetDevice.svelte` confirms first, with focus on Cancel, Escape to cancel, and closes the question when Delete is pressed. `ConnectScreen` takes `forgotten` and `forget`, links the policy above Connect, and focuses the "deleted" notice. Links now use `--accent` app-wide. #38 must add the policy link to its footer on every screen, the policy page included.

_As built (PR #63, issue #56):_ when more than one storage fails, `forgetAppData` now throws the first failure that is not a `DOMException` (a bug, including a thrown `undefined`), and the first failure only when every failure is a `DOMException`; it still tries every storage first. This replaces the PR #40 note's "then throws the first error". So a storage refusal can no longer hide a bug: `forgetDevice` reports it as `unexpected` and rethrows it, and shows `{ source: 'forget' }` only when every failure was a refusal (spec §5.11 updated to match). The refusal that came with a bug is not logged as `storage.forget_failed`.

_As built (PR #41, issue #38):_ YNAB attribution footer. The footer is static HTML, identical in `index.html` (after `#app`, so it also shows with the "needs storage" message and without the app's script) and `privacy.html` (after `<main>`), styled by `.site-footer` in `src/app.css` ([ADR 0010](../adr/0010-static-attribution-footer.md); spec §5.10 and §5.11 updated to match). It holds the privacy policy link and YNAB's required text word for word, with `https://www.ynab.com` as a link. `src/footer.test.ts` fails if either copy loses that text or a link, or if the two differ, so change both together. The footer must stay a child of `<body>` (outside `#app`, which `main.ts` overwrites when storage is blocked); the unit test checks this. It is a `contentinfo` landmark in normal flow after the content, in line with `main` (on the policy page, its 42rem column), and its policy link is at least 24 px tall; the Connect screen and Setup keep their own policy links, so e2e tests that click one scope it to its region. The `no-months` goal reason now reads "YNAB goal has no months left in its period." No YNAB logo or artwork is used; any later one (such as "Works with YNAB") needs the owner's approval and must be self-hosted for the CSP.

- [ ] **Step 0:** Confirm on Cloudflare docs that Workers static assets is the current recommendation and that it honours `_headers`; confirm iPhone 17 / 17 Pro Max CSS viewport sizes; update constants if needed.
- [ ] **Step 1: Failing test:** `a11y.spec.ts` runs axe on every screen in all three Playwright projects; e2e asserts the preview server returns the CSP header.
- [ ] **Step 2:** `_headers`: `Content-Security-Policy: default-src 'self'; connect-src https://api.ynab.com; img-src 'self' data:; style-src 'self'; script-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action https://app.ynab.com`, plus `Referrer-Policy: no-referrer`, `X-Content-Type-Options: nosniff`. `wrangler.jsonc`: `assets.directory: "./dist"`, `not_found_handling: "single-page-application"`, no Worker script.
- [ ] **Step 3:** Fix every axe finding; tests pass; `pnpm check` green.
- [ ] **Step 4:** README deploy steps (`pnpm build && pnpm exec wrangler deploy`, custom domain route, add the production redirect URI in YNAB). **Do not deploy** — the owner runs or approves it.
- [ ] **Step 5: Commit** `chore: add security headers and Cloudflare deploy config`.

---

## Work Breakdown for GitHub Projects

One task = one issue = one Claude Code session = one PR.

| #   | Task                              | Priority | Depends on | Can run in parallel with |
| --- | --------------------------------- | -------- | ---------- | ------------------------ |
| 1   | Scaffold, tooling, CI, license    | P0       | —          | —                        |
| 2   | Money helpers                     | P1       | 1          | 3, 5, 9                  |
| 3   | YNAB response schemas             | P1       | 1          | 2, 5, 9                  |
| 4   | GET-only YNAB client              | P1       | 3          | 5, 6, 8, 9               |
| 5   | OAuth implicit grant              | P1       | 1          | 2, 3, 4, 9               |
| 6   | Goal normalization                | P1       | 2, 3       | 4, 5, 8, 9               |
| 7   | Income and split                  | P1       | 1          | 2–6, 8, 9                |
| 8   | Suggestion engine                 | P1       | 2          | 4–7, 9                   |
| 9   | Setup schema, storage, sharing    | P2       | 1          | 2–8                      |
| 10  | App shell                         | P2       | 4, 5, 9    | 7, 8                     |
| 11  | Categorize + current split        | P2       | 6, 7, 10   | 12, 14                   |
| 12  | Income calculator UI              | P2       | 7, 10      | 11, 14                   |
| 13  | Preview, suggestions, change list | P2       | 6, 8, 11   | 12, 14                   |
| 14  | Sharing UI + settings             | P3       | 9, 10      | 11–13                    |
| 15  | Hardening + deploy config         | P3       | 11–14      | —                        |

Critical path: 1 → 3 → 4 → 10 → 11 → 13 → 15 (10 also waits on 5 and 9; 11 on 6 and 7; 13 on 8).
P0 = blocks everything; P1 = core logic; P2 = usable app; P3 = sharing, polish, deploy.
