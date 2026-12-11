/** Test doubles for the app store. Not imported by app code. */
import type { Result } from '../result';
import type {
  CategoryList,
  RequestOptions,
  UnreadCategory,
  YnabClient,
  YnabError,
} from '../ynab/client';
import type { PlanSummary, YnabCategory } from '../ynab/schemas';
import { milli } from '../money';

/** An in-memory `Storage`, so tests never touch the real browser storage. */
export class FakeStorage implements Storage {
  readonly items = new Map<string, string>();
  get length(): number {
    return this.items.size;
  }
  clear(): void {
    this.items.clear();
  }
  getItem(key: string): string | null {
    return this.items.get(key) ?? null;
  }
  key(index: number): string | null {
    return [...this.items.keys()][index] ?? null;
  }
  removeItem(key: string): void {
    this.items.delete(key);
  }
  setItem(key: string, value: string): void {
    this.items.set(key, value);
  }
}

/** A `Storage` whose writes fail as a full `localStorage` does. */
export class FullStorage extends FakeStorage {
  override setItem(): void {
    throw new DOMException('full', 'QuotaExceededError');
  }
}

/**
 * A `Storage` that throws `error()` on a read or write of a key that `fails` matches; other keys
 * work. The default error is a full `localStorage`.
 */
export class FailingStorage extends FakeStorage {
  constructor(
    public fails: (key: string, op: 'get' | 'set', value?: string) => boolean,
    private readonly error: () => Error = () => new DOMException('full', 'QuotaExceededError'),
  ) {
    super();
  }
  override getItem(key: string): string | null {
    if (this.fails(key, 'get')) throw this.error();
    return super.getItem(key);
  }
  override setItem(key: string, value: string): void {
    if (this.fails(key, 'set', value)) throw this.error();
    super.setItem(key, value);
  }
}

type Reply<T> = Result<T, YnabError> | Promise<Result<T, YnabError>>;

/** One request the fake received. */
export interface Call {
  token: string;
  method: 'listPlans' | 'listCategories';
  planId?: string;
  signal: AbortSignal | undefined;
}

/**
 * A fake YNAB API. Replies are set per method (and per plan for categories); a reply may be a
 * promise the test resolves later, to hold a request in flight.
 */
export class FakeYnab {
  plans: Reply<PlanSummary[]> = { ok: true, value: [] };
  categories = new Map<string, Reply<YnabCategory[]>>();
  /** Categories a successful category reply lists as skipped, per plan; none when unset. */
  skipped = new Map<string, UnreadCategory[]>();
  readonly calls: Call[] = [];

  readonly client = (token: string): YnabClient => ({
    listPlans: (options?: RequestOptions) => {
      this.calls.push({ token, method: 'listPlans', signal: options?.signal });
      return Promise.resolve(this.plans);
    },
    listCategories: (planId: string, options?: RequestOptions) => {
      this.calls.push({ token, method: 'listCategories', planId, signal: options?.signal });
      const none: Result<YnabCategory[], YnabError> = { ok: true, value: [] };
      return Promise.resolve(this.categories.get(planId) ?? none).then(
        (reply): Result<CategoryList, YnabError> =>
          reply.ok
            ? {
                ok: true,
                value: { categories: reply.value, skipped: this.skipped.get(planId) ?? [] },
              }
            : reply,
      );
    },
  });
}

/** A category YNAB sent malformed, as the client reports it. */
export function unread(
  id: string | null,
  name: string | null = `Category ${String(id)}`,
): UnreadCategory {
  return { id, name, field: 'goal_type' };
}

/** A plan summary with the given ID and name. */
export function plan(id: string, name = `Plan ${id}`): PlanSummary {
  return { id, name, last_modified_on: null };
}

/** A visible category with no goal. */
export function category(id: string, name = `Category ${id}`): YnabCategory {
  return {
    id,
    category_group_id: 'group-1',
    name,
    hidden: false,
    internal: false,
    deleted: false,
    budgeted: milli(0),
    goal_type: null,
    goal_target: null,
    goal_target_date: null,
    goal_cadence: null,
    goal_cadence_frequency: null,
    goal_months_to_budget: null,
    goal_overall_funded: null,
    goal_overall_left: null,
    goal_snoozed_at: null,
  };
}

/** A promise with its resolve function, to hold a fake request in flight. */
export function deferred<T>(): { promise: Promise<T>; resolve: (value: T) => void } {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}
