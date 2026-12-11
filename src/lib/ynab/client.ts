/**
 * Read-only client for the YNAB API.
 *
 * It sends only `GET` requests and has no method that writes, so no code path here can modify
 * YNAB data (spec §2). Every successful response is validated against the schemas in `./schemas`.
 * A response whose envelope fails validation fails the whole call. A single malformed category is
 * left out instead, and its name is returned in `skipped` so the user is told; no goal drops
 * silently out of the math.
 */
import * as v from 'valibot';
import { errorName, log } from '../log';
import type { Result } from '../result';
import {
  CategoriesResponseSchema,
  PlansResponseSchema,
  type PlanSummary,
  type SkippedCategory,
  type YnabCategory,
  type YnabCategoryGroup,
} from './schemas';

/**
 * A category YNAB sent malformed, so it is not in {@link CategoryList.categories}. It holds no
 * field values: the name is the user's own text (show it, never log it), and `field` is a path.
 */
export type UnreadCategory = Pick<SkippedCategory, 'id' | 'name' | 'field'>;

/** A plan's budget categories, and the ones that could not be read. */
export interface CategoryList {
  /** The categories a user budgets for, flattened across groups. */
  readonly categories: readonly YnabCategory[];
  /**
   * Malformed categories that were left out, in response order. Only categories the app would
   * otherwise keep are listed.
   */
  readonly skipped: readonly UnreadCategory[];
}

const BASE_URL = 'https://api.ynab.com/v1';

/**
 * The group YNAB creates for credit card payment categories; these are not spending goals.
 * It is matched by name, since YNAB marks many ordinary groups `internal` too (see
 * {@link budgetCategories}). If YNAB renames or localizes it, its categories would enter the
 * split; the client tests pin the current name and that limit.
 */
const CREDIT_CARD_PAYMENTS_GROUP = 'Credit Card Payments';

/**
 * An OAuth bearer token (RFC 6750 `b64token`). Anything else could not be sent in a header, or
 * would make `fetch` reject before any request is made.
 */
const BEARER_TOKEN = /^[A-Za-z0-9\-._~+/]+=*$/;

/**
 * How long one request may take, from sending it to reading the whole body. A stalled request
 * (a captive portal, a weak mobile connection) would otherwise never settle.
 */
const REQUEST_TIMEOUT_MS = 30_000;

/**
 * Why a YNAB call failed.
 *
 * - `unauthorized`: 401, or a token that is not a valid bearer token; either way the user must
 *   reconnect.
 * - `rate_limited`: 429; YNAB allows 200 requests per hour per token, in a rolling window. It
 *   carries no wait: YNAB documents no `Retry-After`, and a browser could not read one anyway,
 *   since YNAB's `Access-Control-Expose-Headers` is empty.
 * - `network`: `fetch` rejected, the body could not be read (offline, DNS, CORS, connection
 *   dropped), or the request took longer than 30 seconds.
 * - `aborted`: the caller cancelled the request through its `signal`. This is not a failure to
 *   show the user: they moved on (for example to another plan), so drop the result.
 * - `invalid_response`: the body was not JSON, or its envelope (anything outside a category) did
 *   not match the schema. `detail` is `body is not JSON`, `response body` (the body is not an
 *   object), or the path, for example `data.category_groups.2.name`. It never holds the failing
 *   value or the token.
 * - `http`: any other non-2xx status (never 401 or 429, which have their own kinds).
 */
export type YnabError =
  | { kind: 'unauthorized' }
  | { kind: 'rate_limited' }
  | { kind: 'network' }
  | { kind: 'aborted' }
  | { kind: 'invalid_response'; detail: string }
  | { kind: 'http'; status: number };

/**
 * A `network` failure as {@link createYnabClient}'s `send` sees it: whether sending the request
 * or reading its body failed, and what was thrown. `get` logs it and returns a plain `network`.
 */
interface NetworkFailure {
  readonly kind: 'network';
  readonly stage: 'request' | 'body';
  readonly thrown: unknown;
}

/** What `send` can fail with: any {@link YnabError} but `network`, or a {@link NetworkFailure}. */
type SendError = Exclude<YnabError, { kind: 'network' }> | NetworkFailure;

/** Options for one YNAB call. */
export interface RequestOptions {
  /**
   * Cancels the call. Once this signal is aborted, the call resolves to an `aborted` error (never
   * rejects), even if the response had already arrived, so a stale result never reaches the
   * caller. Any abort counts as a cancel, whatever its reason: pass a signal that only the user's
   * actions abort, not one that carries a timeout of its own (the client has one).
   */
  signal?: AbortSignal;
}

/**
 * The read-only YNAB operations the app uses. Every call settles within 30 seconds (given a
 * `fetch` that honours its `signal`, as the real one does) and never rejects: failures, timeouts
 * and cancels are all returned as errors.
 */
export interface YnabClient {
  /** Lists the user's plans (formerly "budgets"). */
  listPlans(options?: RequestOptions): Promise<Result<PlanSummary[], YnabError>>;
  /**
   * Lists a plan's budget categories, flattened across groups. Hidden and deleted groups, the
   * "Credit Card Payments" group, and hidden, deleted and internal categories (such as
   * "Inflow: Ready to Assign") are removed. A group's own `internal` flag is not used. A malformed
   * category is left out and named in `skipped` (see {@link CategoryList}).
   */
  listCategories(
    planId: string,
    options?: RequestOptions,
  ): Promise<Result<CategoryList, YnabError>>;
}

/**
 * Creates a YNAB client that authenticates with `token`.
 *
 * @param token - OAuth access token with read-only scope.
 * @param fetchFn - `fetch` to use; inject a fake in tests. Defaults to the global `fetch`. It
 *   must reject, and fail the body, when `init.signal` aborts; the timeout relies on that.
 */
export function createYnabClient(token: string, fetchFn: typeof fetch = fetch): YnabClient {
  async function get<TSchema extends v.GenericSchema>(
    path: string,
    schema: TSchema,
    callerSignal: AbortSignal | undefined,
  ): Promise<Result<v.InferOutput<TSchema>, YnabError>> {
    // A cancel wins over every other outcome, so it is checked first and again at the end. A
    // function, so TypeScript does not narrow `aborted` to `false` after the first check.
    const cancelled = () => callerSignal?.aborted === true;
    if (cancelled()) return { ok: false, error: { kind: 'aborted' } };
    if (!BEARER_TOKEN.test(token)) return { ok: false, error: { kind: 'unauthorized' } };

    // One controller aborts the request on a timeout or a cancel by the caller. A `setTimeout`
    // is used rather than `AbortSignal.timeout`, which Vitest's fake timers do not control; with
    // it, `AbortSignal.any` is not needed either (ADR 0005).
    const controller = new AbortController();
    const abort = () => {
      controller.abort();
    };
    // An object, so TypeScript does not narrow `fired` to `false` across the `await`.
    const timeout = { fired: false };
    callerSignal?.addEventListener('abort', abort);
    const timer = setTimeout(() => {
      timeout.fired = true;
      abort();
    }, REQUEST_TIMEOUT_MS);
    try {
      const result = await send(path, schema, controller.signal);
      // The caller may have cancelled after the response arrived (no rejection then), or `send`
      // may have reported the cancel as a failure: either way the caller has moved on, and a
      // cancel is not logged.
      if (cancelled()) return { ok: false, error: { kind: 'aborted' } };
      if (result.ok) return result;
      const error = result.error;
      if (error.kind !== 'network') return { ok: false, error };
      // The result says only `network`; the log keeps the stage, the error's class name and
      // whether the timeout fired. Never its message, which can echo the request URL.
      log('warn', 'ynab.request_failed', {
        stage: error.stage,
        errorName: errorName(error.thrown),
        timedOut: timeout.fired,
      });
      return { ok: false, error: { kind: 'network' } };
    } finally {
      clearTimeout(timer);
      callerSignal?.removeEventListener('abort', abort);
    }
  }

  /** Sends one request; `get` must check the token first and handle a cancel by the caller. */
  async function send<TSchema extends v.GenericSchema>(
    path: string,
    schema: TSchema,
    signal: AbortSignal,
  ): Promise<Result<v.InferOutput<TSchema>, SendError>> {
    let response: Response;
    try {
      response = await fetchFn(`${BASE_URL}${path}`, {
        method: 'GET',
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
        signal,
      });
    } catch (thrown) {
      // `get` checked the token before calling `send`, so the request is well formed and a
      // rejection means it did not complete (offline, timed out or cancelled). `get` logs only
      // the error's class name: its message could echo the request.
      return { ok: false, error: { kind: 'network', stage: 'request', thrown } };
    }

    if (response.status === 401) return { ok: false, error: { kind: 'unauthorized' } };
    if (response.status === 429) return { ok: false, error: { kind: 'rate_limited' } };
    if (!response.ok) return { ok: false, error: { kind: 'http', status: response.status } };

    let body: unknown;
    try {
      body = await response.json();
    } catch (error) {
      if (error instanceof SyntaxError) {
        return { ok: false, error: { kind: 'invalid_response', detail: 'body is not JSON' } };
      }
      // Not a parse error, so the body stream itself failed (the connection dropped, or the
      // request timed out or was cancelled).
      return { ok: false, error: { kind: 'network', stage: 'body', thrown: error } };
    }

    const parsed = v.safeParse(schema, body);
    if (!parsed.success) {
      return {
        ok: false,
        error: { kind: 'invalid_response', detail: describeIssue(parsed.issues[0]) },
      };
    }
    return { ok: true, value: parsed.output };
  }

  return {
    async listPlans(options) {
      const result = await get('/plans', PlansResponseSchema, options?.signal);
      return result.ok ? { ok: true, value: result.value.data.plans } : result;
    },

    async listCategories(planId, options) {
      const result = await get(
        `/plans/${encodeURIComponent(planId)}/categories`,
        CategoriesResponseSchema,
        options?.signal,
      );
      return result.ok
        ? { ok: true, value: budgetCategories(result.value.data.category_groups) }
        : result;
    },
  };
}

/**
 * Keeps the categories a user budgets for, flattened across groups, and the skipped ones.
 *
 * A group's `internal` flag is not read (the schema drops it): YNAB sets it on ordinary, visible
 * groups it created, such as "Bills", and on "Credit Card Payments", so dropping those groups lost
 * whole groups of goals (issue #60). The categories' own flags do mark what is not budgeted: the
 * categories of the "Internal Master Category", such as "Inflow: Ready to Assign", are `internal`.
 * The category filter here must match `SkippedCategory.ignorable` in `schemas.ts`.
 */
function budgetCategories(groups: YnabCategoryGroup[]): CategoryList {
  const kept = groups.filter(
    (group) => !group.hidden && !group.deleted && group.name !== CREDIT_CARD_PAYMENTS_GROUP,
  );
  return {
    categories: kept
      .flatMap((group) => group.categories)
      .filter((category) => !category.hidden && !category.deleted && !category.internal),
    skipped: kept
      .flatMap((group) => group.skipped)
      .filter((category) => !category.ignorable)
      .map(({ id, name, field }) => ({ id, name, field })),
  };
}

/**
 * Says where a response failed validation, without the failing value (it may be an amount).
 * Only the first issue is described, as its dot path (for example `data.plans`); with no path at
 * all (the body is not an object) it says `response body`. Issues inside a category never reach
 * here: the schema skips that category instead.
 */
function describeIssue(issue: v.BaseIssue<unknown> | undefined): string {
  const path = issue?.path ?? [];
  return path.length === 0 ? 'response body' : path.map((item) => String(item.key)).join('.');
}
