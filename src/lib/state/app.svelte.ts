/**
 * The app's one store: connection, plan choice, the plan's categories, and the setup and preview
 * that belong to that plan. Components only read its state and call its methods.
 *
 * Every YNAB call goes through one `AbortController`, so starting a request cancels the one in
 * flight and a stale result (say, for the plan the user just left) never lands. The token lives
 * only in `session` (spec §5.1); setup, preview and the last used plan ID live in `storage`.
 */
import {
  clearToken,
  consumeLoginState,
  isOAuthResponse,
  loadToken,
  parseAuthCallback,
  saveToken,
  type AuthError,
} from '../auth/oauth';
import type { Setup } from '../domain/types';
import type { Result } from '../result';
import { SetupSchema, validOrThrow } from '../setup/setup-schema';
import {
  emptyPreview,
  PreviewSchema,
  loadPreview,
  loadSetup,
  savePreview,
  saveSetup,
  type LoadProblem,
  type Preview,
} from '../setup/storage';
import type { YnabClient, YnabError } from '../ynab/client';
import type { PlanSummary, YnabCategory } from '../ynab/schemas';

/** `localStorage` key of the last plan the user opened (spec §5.1, §5.11). */
export const LAST_PLAN_KEY = 'bb:last-plan';

/**
 * Where the app is.
 *
 * - `signed-out`: no usable token; show Connect.
 * - `choosing-plan`: plans are listed; the user picks one.
 * - `loading`: a YNAB request is in flight.
 * - `ready`: the plan's categories are loaded.
 * - `expired`: the token expired or YNAB answered 401; show Reconnect. Categories, setup and
 *   preview stay as they were.
 * - `error`: a YNAB request failed in another way; {@link AppStore.retry} tries it again.
 */
export type Phase = 'signed-out' | 'choosing-plan' | 'loading' | 'ready' | 'expired' | 'error';

/** A YNAB failure the user is shown: not `aborted` (dropped) or `unauthorized` (`expired`). */
export type ShownYnabError = Exclude<YnabError, { kind: 'aborted' } | { kind: 'unauthorized' }>;

/** Why the app is in `signed-out` with a message, or in `error`. */
export type AppError =
  { source: 'auth'; reason: AuthError } | { source: 'ynab'; error: ShownYnabError };

/** What the saved setup and preview of the open plan could not be loaded for. */
export interface LoadProblems {
  setup: LoadProblem | null;
  preview: LoadProblem | null;
}

export interface AppDeps {
  /** Where setup, preview and the last plan are kept: `localStorage` in the app. */
  storage: Storage;
  /** Where the token and login state are kept: `sessionStorage` in the app. */
  session: Storage;
  /** Makes a YNAB client for a token. */
  client: (token: string) => YnabClient;
  /** The current time in epoch milliseconds. */
  now: () => number;
}

const NO_PROBLEMS: LoadProblems = { setup: null, preview: null };

export class AppStore {
  phase = $state<Phase>('signed-out');
  plans = $state.raw<PlanSummary[]>([]);
  planId = $state<string | null>(null);
  categories = $state.raw<YnabCategory[]>([]);
  /** The open plan's setup; `null` until a plan is chosen. */
  setup = $state.raw<Setup | null>(null);
  preview = $state.raw<Preview>(emptyPreview());
  error = $state.raw<AppError | null>(null);
  /**
   * Saved entries of the open plan that could not be used. While one is set, changes to it stay
   * in memory and are not saved, so the saved entry is not lost until the user calls
   * {@link replaceSavedData}.
   */
  loadProblems = $state.raw<LoadProblems>(NO_PROBLEMS);
  /** The last save to `storage` failed (for example, storage is full); the change is in memory. */
  saveFailed = $state(false);

  /** The open plan's summary, if it is in the plan list. */
  plan = $derived(this.plans.find((p) => p.id === this.planId));

  readonly #deps: AppDeps;
  #inFlight: AbortController | null = null;

  constructor(deps: AppDeps) {
    this.#deps = deps;
  }

  /**
   * Runs once on page load with `location.hash`. An OAuth redirect is handled as a callback; any
   * other fragment is left alone, and a token saved earlier in this tab is used if it is still
   * valid. The caller removes an OAuth fragment from the URL (see `isOAuthResponse`).
   */
  async start(hash: string): Promise<void> {
    if (isOAuthResponse(hash)) {
      await this.handleCallback(hash);
      return;
    }
    if (loadToken(this.#deps.session, this.#deps.now()) === null) {
      this.phase = 'signed-out';
      return;
    }
    await this.#loadPlans();
  }

  /** Reads YNAB's OAuth redirect fragment, saves the token and lists the plans. */
  async handleCallback(hash: string): Promise<void> {
    const { session, now } = this.#deps;
    const parsed = parseAuthCallback(hash, consumeLoginState(session), now());
    if (!parsed.ok) {
      this.error = { source: 'auth', reason: parsed.error };
      this.phase = 'signed-out';
      return;
    }
    saveToken(session, parsed.value);
    this.error = null;
    await this.#loadPlans();
  }

  /** Opens a plan: loads its saved setup and preview, remembers it, and loads its categories. */
  async choosePlan(id: string): Promise<void> {
    const { storage } = this.#deps;
    const setup = loadSetup(storage, id);
    const preview = loadPreview(storage, id);
    this.planId = id;
    this.setup = setup.value;
    this.preview = preview.value;
    this.loadProblems = { setup: setup.problem, preview: preview.problem };
    this.categories = [];
    this.#save(() => {
      storage.setItem(LAST_PLAN_KEY, id);
    });
    await this.reload();
  }

  /** Goes back to the plan picker, keeping the plan list already loaded. */
  switchPlan(): void {
    this.#cancel();
    this.phase = 'choosing-plan';
  }

  /** Loads the open plan's categories again. */
  async reload(): Promise<void> {
    const planId = this.planId;
    if (planId === null) return;
    await this.#request(
      (client, signal) => client.listCategories(planId, { signal }),
      (categories) => {
        this.categories = categories;
        this.phase = 'ready';
      },
    );
  }

  /** Tries the failed request again: the open plan's categories, or else the plan list. */
  async retry(): Promise<void> {
    await (this.planId === null ? this.#loadPlans() : this.reload());
  }

  /**
   * Changes the open plan's setup and saves it. Does nothing before a plan is open.
   *
   * @throws RangeError if `fn` returns an invalid setup; nothing is saved or changed.
   */
  updateSetup(fn: (s: Setup) => Setup): void {
    if (this.setup === null) return;
    const next = validOrThrow(SetupSchema, fn(this.setup), 'setup');
    if (this.loadProblems.setup === null) {
      const { storage } = this.#deps;
      this.#save(() => {
        saveSetup(storage, next);
      });
    }
    this.setup = next;
  }

  /**
   * Changes the open plan's preview and saves it. Does nothing before a plan is open.
   *
   * @throws RangeError if `fn` returns an invalid preview; nothing is saved or changed.
   */
  updatePreview(fn: (p: Preview) => Preview): void {
    const planId = this.planId;
    if (planId === null) return;
    const next = validOrThrow(PreviewSchema, fn(this.preview), 'preview');
    if (this.loadProblems.preview === null) {
      const { storage } = this.#deps;
      this.#save(() => {
        savePreview(storage, planId, next);
      });
    }
    this.preview = next;
  }

  /** Saves the current setup and preview over saved entries that could not be loaded. */
  replaceSavedData(): void {
    const planId = this.planId;
    const setup = this.setup;
    if (planId === null || setup === null) return;
    const { storage } = this.#deps;
    const preview = this.preview;
    this.#save(() => {
      saveSetup(storage, setup);
      savePreview(storage, planId, preview);
    });
    if (!this.saveFailed) this.loadProblems = NO_PROBLEMS;
  }

  async #loadPlans(): Promise<void> {
    await this.#request(
      (client, signal) => client.listPlans({ signal }),
      async (plans) => {
        this.plans = plans;
        const last = this.#deps.storage.getItem(LAST_PLAN_KEY);
        const only = plans.length === 1 ? plans[0] : undefined;
        const open = plans.find((p) => p.id === last) ?? only;
        if (open === undefined) {
          this.planId = null;
          this.phase = 'choosing-plan';
        } else {
          await this.choosePlan(open.id);
        }
      },
    );
  }

  /**
   * Sends one YNAB request with a valid token, cancelling any request in flight. A cancelled
   * request's result is dropped; 401 or an expired token moves to `expired`; other failures to
   * `error`.
   */
  async #request<T>(
    send: (client: YnabClient, signal: AbortSignal) => Promise<Result<T, YnabError>>,
    onSuccess: (value: T) => void | Promise<void>,
  ): Promise<void> {
    const { session, now, client } = this.#deps;
    const token = loadToken(session, now());
    if (token === null) {
      this.#expire();
      return;
    }
    this.#cancel();
    const controller = new AbortController();
    this.#inFlight = controller;
    this.phase = 'loading';

    const result = await send(client(token.token), controller.signal);
    if (controller.signal.aborted) return;
    this.#inFlight = null;

    if (result.ok) {
      this.error = null;
      await onSuccess(result.value);
      return;
    }
    const { error } = result;
    switch (error.kind) {
      case 'aborted':
        return;
      case 'unauthorized':
        this.#expire();
        return;
      default:
        this.error = { source: 'ynab', error };
        this.phase = 'error';
    }
  }

  #cancel(): void {
    this.#inFlight?.abort();
    this.#inFlight = null;
  }

  #expire(): void {
    clearToken(this.#deps.session);
    this.phase = 'expired';
  }

  /**
   * Runs a write to `storage`, recording whether it failed. Only a `DOMException` (quota, or
   * storage blocked) is a storage failure; anything else, such as the `RangeError` an invalid
   * setup throws, is a bug and propagates.
   */
  #save(write: () => void): void {
    try {
      write();
      this.saveFailed = false;
    } catch (error) {
      if (!(error instanceof DOMException)) throw error;
      this.saveFailed = true;
    }
  }
}

/** Creates the app store. */
export function createAppStore(deps: AppDeps): AppStore {
  return new AppStore(deps);
}
