/**
 * Read-only client for the YNAB API.
 *
 * It sends only `GET` requests and has no method that writes, so no code path here can modify
 * YNAB data (spec §2). Every successful response is validated against the schemas in `./schemas`; a response
 * that fails validation fails the whole call, so no goal drops silently out of the math.
 */
import * as v from 'valibot';
import type { Result } from '../result';
import {
  CategoriesResponseSchema,
  PlansResponseSchema,
  type PlanSummary,
  type YnabCategory,
  type YnabCategoryGroup,
} from './schemas';

const BASE_URL = 'https://api.ynab.com/v1';

/**
 * The group YNAB creates for credit card payment categories; these are not spending goals.
 * YNAB sends this group with `internal: false`, so it can only be matched by name. If YNAB renames
 * or localizes it, its categories would enter the split; the client test pins the current name.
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
 * - `rate_limited`: 429; YNAB allows 200 requests per hour per token.
 * - `network`: `fetch` rejected, the body could not be read (offline, DNS, CORS, connection
 *   dropped), or the request took longer than 30 seconds.
 * - `aborted`: the caller cancelled the request through its `signal`. This is not a failure to
 *   show the user: they moved on (for example to another plan), so drop the result.
 * - `invalid_response`: the body was not JSON or did not match the schema. `detail` says where,
 *   for example `Category "Groceries": goal_type`. It never holds the failing value or the token,
 *   but it can hold a category name, which is the user's own text: do not log it.
 * - `http`: any other non-2xx status (never 401 or 429, which have their own kinds).
 */
export type YnabError =
  | { kind: 'unauthorized' }
  | { kind: 'rate_limited' }
  | { kind: 'network' }
  | { kind: 'aborted' }
  | { kind: 'invalid_response'; detail: string }
  | { kind: 'http'; status: number };

/** Options for one YNAB call. */
export interface RequestOptions {
  /** Cancels the call; it then resolves to an `aborted` error, never rejects. */
  signal?: AbortSignal;
}

/**
 * The read-only YNAB operations the app uses. Every call settles within 30 seconds and never
 * rejects: failures, timeouts and cancels are all returned as errors.
 */
export interface YnabClient {
  /** Lists the user's plans (formerly "budgets"). */
  listPlans(options?: RequestOptions): Promise<Result<PlanSummary[], YnabError>>;
  /**
   * Lists a plan's budget categories, flattened across groups. Hidden, deleted and internal
   * groups, the "Credit Card Payments" group, and hidden, deleted and internal categories
   * (such as "Inflow: Ready to Assign") are removed.
   */
  listCategories(
    planId: string,
    options?: RequestOptions,
  ): Promise<Result<YnabCategory[], YnabError>>;
}

/**
 * Creates a YNAB client that authenticates with `token`.
 *
 * @param token - OAuth access token with read-only scope.
 * @param fetchFn - `fetch` to use; inject a fake in tests. Defaults to the global `fetch`.
 */
export function createYnabClient(token: string, fetchFn: typeof fetch = fetch): YnabClient {
  async function get<TSchema extends v.GenericSchema>(
    path: string,
    schema: TSchema,
    callerSignal: AbortSignal | undefined,
  ): Promise<Result<v.InferOutput<TSchema>, YnabError>> {
    if (!BEARER_TOKEN.test(token)) return { ok: false, error: { kind: 'unauthorized' } };
    if (callerSignal?.aborted === true) return { ok: false, error: { kind: 'aborted' } };

    // One controller aborts the request on a timeout or a cancel by the caller. It is combined by
    // hand rather than with `AbortSignal.any`/`AbortSignal.timeout` so fake timers control it in
    // tests and older WebKit needs no support for those (ADR 0005).
    const controller = new AbortController();
    const abort = () => {
      controller.abort();
    };
    callerSignal?.addEventListener('abort', abort);
    const timer = setTimeout(abort, REQUEST_TIMEOUT_MS);
    try {
      return await send(path, schema, controller.signal, callerSignal);
    } finally {
      clearTimeout(timer);
      callerSignal?.removeEventListener('abort', abort);
    }
  }

  async function send<TSchema extends v.GenericSchema>(
    path: string,
    schema: TSchema,
    signal: AbortSignal,
    callerSignal: AbortSignal | undefined,
  ): Promise<Result<v.InferOutput<TSchema>, YnabError>> {
    // A rejection after the caller cancelled is that cancel, whatever error `fetch` reports.
    const failed = (): Result<never, YnabError> =>
      callerSignal?.aborted === true
        ? { ok: false, error: { kind: 'aborted' } }
        : { ok: false, error: { kind: 'network' } };

    let response: Response;
    try {
      response = await fetchFn(`${BASE_URL}${path}`, {
        method: 'GET',
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
        signal,
      });
    } catch {
      // The token was checked above, so the request is well formed and a rejection means it did
      // not complete (or was aborted). The error is dropped, not logged: its message could echo
      // the request.
      return failed();
    }

    if (response.status === 401) return { ok: false, error: { kind: 'unauthorized' } };
    if (response.status === 429) return { ok: false, error: { kind: 'rate_limited' } };
    if (!response.ok) return { ok: false, error: { kind: 'http', status: response.status } };

    let body: unknown;
    try {
      body = await response.json();
    } catch (error) {
      if (callerSignal?.aborted !== true && error instanceof SyntaxError) {
        return { ok: false, error: { kind: 'invalid_response', detail: 'body is not JSON' } };
      }
      // Not a parse error, so the body stream itself failed (the connection dropped, the request
      // timed out, or the caller cancelled it).
      return failed();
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

/** Keeps the categories a user budgets for, flattened across groups. */
function budgetCategories(groups: YnabCategoryGroup[]): YnabCategory[] {
  return groups
    .filter(
      (group) =>
        !group.hidden &&
        !group.deleted &&
        !group.internal &&
        group.name !== CREDIT_CARD_PAYMENTS_GROUP,
    )
    .flatMap((group) => group.categories)
    .filter((category) => !category.hidden && !category.deleted && !category.internal);
}

/**
 * Says where a response failed validation, without the failing value (it may be an amount).
 * Only the first issue is described. Inside a category it names the category and the field, for
 * example `Category "Groceries": goal_type`. If that category has no usable name, or the issue is
 * outside a category, it gives the dot path, for example `data.plans`; with no path at all (the
 * body is not an object) it says `response body`.
 */
function describeIssue(issue: v.BaseIssue<unknown> | undefined): string {
  const path = issue?.path ?? [];
  // Valibot records an array element as a path item of type `array` whose `value` is the element,
  // so the item after the `categories` key holds the raw category.
  const index = path.findIndex(
    (item, i) => item.type === 'array' && path[i - 1]?.key === 'categories',
  );
  const category = path[index]?.value;
  if (index !== -1 && isNamed(category)) {
    const field = path
      .slice(index + 1)
      .map((item) => String(item.key))
      .join('.');
    return `Category "${category.name}": ${field}`;
  }
  return path.length === 0 ? 'response body' : path.map((item) => String(item.key)).join('.');
}

function isNamed(value: unknown): value is { name: string } {
  return (
    typeof value === 'object' && value !== null && 'name' in value && typeof value.name === 'string'
  );
}
