/**
 * The app's store: connection, plan choice, the plan's categories, and the setup and preview
 * that belong to that plan. Components only read its state and call its methods. The app has one,
 * and the sample plan has another while it is open (ADR 0025).
 *
 * At most one YNAB request is in flight: each gets its own `AbortController` and aborts the one
 * before it, so a stale result (say, for the plan the user just left) never lands. The token lives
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
import { errorName, log } from '../log';
import type { Result } from '../result';
import { SetupSchema, validOrThrow } from '../setup/setup-schema';
import {
  decodeShareFragment,
  isShareLink,
  reconcile,
  setupFromFileText,
  type ShareError,
} from '../setup/share';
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
import type { UnreadCategory, YnabClient, YnabError } from '../ynab/client';
import { forgetAppData } from './forget';
import type { PlanSummary, YnabCategory } from '../ynab/schemas';

/** `localStorage` key of the last plan the user opened (spec §5.1, §5.11). */
export const LAST_PLAN_KEY = 'bb:last-plan';

/**
 * `sessionStorage` key of a share link waiting for a plan to open (spec §5.9, §5.11). Signing in
 * leaves the page, so the link is kept here rather than in memory until the user decides.
 */
export const PENDING_SHARE_KEY = 'bb:pending-share';

/**
 * A setup waiting for the user to replace this device's setup with it, or to cancel (spec §5.9).
 *
 * When readable, `setup` is already prepared for the open plan (`reconcile`): its plan ID is the
 * open plan's and settings of categories the plan does not have are dropped and counted in
 * `dropped`. `otherPlan` says the setup was made on a different plan.
 */
export type PendingImport =
  | { source: ImportSource; ok: true; setup: Setup; dropped: number; otherPlan: boolean }
  | { source: ImportSource; ok: false; error: ShareError };

/** Where an import came from. */
export type ImportSource = 'link' | 'file';

/**
 * Where the app is.
 *
 * - `signed-out`: no usable token; show Connect.
 * - `choosing-plan`: plans are listed; the user picks one.
 * - `loading`: a YNAB request is in flight.
 * - `ready`: the plan's categories are loaded.
 * - `expired`: the token expired or YNAB answered 401; show Reconnect. Categories, setup and
 *   preview stay as they were.
 * - `error`: a YNAB request failed in another way ({@link AppStore.retry} tries it again), or
 *   browser storage failed.
 */
export type Phase = 'signed-out' | 'choosing-plan' | 'loading' | 'ready' | 'expired' | 'error';

/** A YNAB failure the user is shown: not `aborted` (dropped) or `unauthorized` (`expired`). */
export type ShownYnabError = Exclude<YnabError, { kind: 'aborted' } | { kind: 'unauthorized' }>;

/**
 * Why the app is in `signed-out` with a message, or in `error`.
 *
 * - `auth`: the OAuth redirect was rejected.
 * - `ynab`: a YNAB request failed.
 * - `storage`: the browser refused to read or write site storage (blocked, or full).
 * - `forget`: some of this app's data could not be deleted ({@link AppStore.forgetDevice}): the
 *   browser refused, or a bug, which is rethrown as for `unexpected`.
 * - `unexpected`: a bug; the error itself is rethrown so it reaches the console.
 */
export type AppError =
  | { source: 'auth'; reason: AuthError }
  | { source: 'ynab'; error: ShownYnabError }
  | { source: 'storage' }
  | { source: 'forget' }
  | { source: 'unexpected' };

/** What the saved setup and preview of the open plan could not be loaded for. */
export interface LoadProblems {
  setup: LoadProblem | null;
  preview: LoadProblem | null;
}

/** Which entries of the open plan hold a change that is not saved. */
export interface Unsaved {
  setup: boolean;
  preview: boolean;
}

/** What the user chose to do that drops the changes that are not saved. */
export type Leave = 'switch-plan' | 'reconnect';

/** What the store needs from the browser; tests pass fakes. */
export interface AppDeps {
  /** Where setup, preview and the last plan are kept: `localStorage` in the app. */
  storage: Storage;
  /** Where the token and login state are kept: `sessionStorage` in the app. */
  session: Storage;
  /** Makes a YNAB client for a token. */
  client: (token: string) => YnabClient;
  /** The current time in epoch milliseconds. */
  now: () => number;
  /** Sends the browser to YNAB's login (`beginLogin`); `null` when the build has no client ID. */
  beginLogin: (() => void) | null;
  /**
   * Tells the app's other open tabs that the user asked to delete this device's data, so they
   * delete theirs too and stop writing (`BroadcastChannel` in the app). `finished` says whether
   * this tab's deletion did. Optional: tests and browsers without a channel leave it out.
   */
  announceForget?: (finished: boolean) => void;
}

/**
 * Where a deletion came from: this tab's control, or another tab's announcement. With
 * `other-tab-unfinished`, the other tab's own deletion did not finish (`announceForget`).
 */
export type ForgetOrigin = 'here' | 'other-tab' | 'other-tab-unfinished';

const NO_PROBLEMS: LoadProblems = { setup: null, preview: null };
const ALL_SAVED: Unsaved = { setup: false, preview: false };

/**
 * The app's state and the only way to change it. Components read the fields and call the
 * methods; they do not assign to the fields.
 */
export class AppStore {
  /** Where the app is; see {@link Phase}. */
  phase = $state<Phase>('signed-out');
  /** The user's plans, as last listed. */
  plans = $state.raw<PlanSummary[]>([]);
  /** The open plan's ID; `null` until a plan is chosen. */
  planId = $state<string | null>(null);
  /** The open plan's categories, as last loaded; empty while a plan first loads. */
  categories = $state.raw<readonly YnabCategory[]>([]);
  /**
   * The open plan's categories that YNAB sent malformed, so they are not in {@link categories}.
   * Their settings are kept, including on import. Names are the user's own text: never log them.
   */
  skippedCategories = $state.raw<readonly UnreadCategory[]>([]);
  /** The open plan's setup; `null` until a plan is chosen. */
  setup = $state.raw<Setup | null>(null);
  /** The open plan's preview. */
  preview = $state.raw<Preview>(emptyPreview());
  /** Why the app is signed out with a message, or in `error`; `null` otherwise. */
  error = $state.raw<AppError | null>(null);
  /**
   * Saved entries of the open plan that could not be used. While one is set, changes to it stay
   * in memory and are not saved, so the saved entry is not lost until the user calls
   * {@link replaceSavedData}.
   */
  loadProblems = $state.raw<LoadProblems>(NO_PROBLEMS);
  /**
   * Entries whose last save failed (for example, storage is full). The change is in memory only;
   * each flag clears when its own entry is next saved.
   */
  unsaved = $state.raw<Unsaved>(ALL_SAVED);
  /**
   * Entries with a change that the app did not try to save, because the saved entry could not be
   * loaded ({@link loadProblems}). The change is in memory only; each flag clears when its own entry
   * is next saved.
   */
  paused = $state.raw<Unsaved>(ALL_SAVED);
  /**
   * What the app asks the user to confirm, because it drops the changes in {@link unsaved} and
   * {@link paused}; `null` when it does not ask. The user answers with {@link confirmLeave} or
   * {@link stay}. It also clears when all changes are saved, or the plan closes.
   */
  leaving = $state<Leave | null>(null);
  /** A setup from a link or file, waiting for {@link confirmImport} or {@link dismissImport}. */
  pendingImport = $state.raw<PendingImport | null>(null);
  /** Whether the open plan's categories have loaded, so an import can be checked against them. */
  categoriesLoaded = $state(false);
  #forgotten = $state(false);
  /** Whether a share link is held in `sessionStorage`, where it survives connecting. */
  #linkHeld = $state(false);

  /** The open plan's summary, if it is in the plan list. */
  plan = $derived(this.plans.find((p) => p.id === this.planId));

  readonly #deps: AppDeps;
  #inFlight: AbortController | null = null;
  /** The latest share link held, also kept here in case `sessionStorage` refuses it; this page only. */
  #heldInMemory = $state.raw<string | null>(null);

  constructor(deps: AppDeps) {
    this.#deps = deps;
  }

  /**
   * This device's data was just deleted ({@link forgetDevice}) and the app is signed out; cleared
   * on the next connect. Not set if another tab said that its deletion did not finish: that tab may
   * still hold data.
   */
  get forgotten(): boolean {
    return this.#forgotten && this.phase === 'signed-out';
  }

  /**
   * Whether a share link is waiting for a plan to open and the user to answer it (spec §5.9), and
   * will still be there after connecting to YNAB. A link that `sessionStorage` refused is held for
   * this page only, so it is not counted: connecting leaves the page.
   */
  get linkWaiting(): boolean {
    return this.#linkHeld;
  }

  /**
   * Whether a shared setup waits for the user's answer now: its prompt shows, or a share link is
   * held. The prompt of a held link shows when a plan's categories load, or after the answer to the
   * file whose prompt shows. A link that is held for this page only counts too, unlike for
   * {@link linkWaiting}.
   */
  get setupWaiting(): boolean {
    return this.pendingImport !== null || this.#linkHeld || this.#heldInMemory !== null;
  }

  /**
   * Whether the open plan has a change that is in memory only, so that it is lost if the page closes.
   * Not in the plan picker: the user agreed to lose the changes there ({@link confirmLeave}).
   */
  get hasUnsavedChanges(): boolean {
    if (this.phase === 'choosing-plan') return false;
    return [this.unsaved, this.paused].some(({ setup, preview }) => setup || preview);
  }

  /** Whether a setup file can be imported now: a plan is open and its categories have loaded. */
  get canImport(): boolean {
    return this.planId !== null && this.categoriesLoaded && this.pendingImport === null;
  }

  /** Whether this build can start a YNAB login (it has a client ID). */
  get canConnect(): boolean {
    return this.#deps.beginLogin !== null;
  }

  /**
   * Starts the YNAB login, which leaves the page. Does nothing when {@link canConnect} is false.
   * If a change is not saved, the app asks first ({@link leaving}). If the login state cannot be
   * saved, the app shows a storage error instead.
   */
  connect(): void {
    if (this.canConnect) this.#leave('reconnect');
  }

  #connect(): void {
    const begin = this.#deps.beginLogin;
    if (begin === null) return;
    this.#forgotten = false;
    try {
      begin();
    } catch (error) {
      this.#fail(error);
    }
  }

  /**
   * Runs once on page load with `location.hash`. An OAuth redirect is handled as a callback; a
   * share link is held until a plan's categories load (ADR 0007); otherwise a token saved earlier
   * in this tab is used if it is still valid. `boot` removes either fragment from the URL before
   * calling this.
   *
   * Like every async method here, it resolves once the app has settled. A storage failure becomes
   * a `storage` error; any other error becomes `unexpected` and is rethrown.
   */
  async start(hash: string): Promise<void> {
    await this.#guard(async () => {
      this.#linkHeld = this.#storedLink() !== null;
      if (isShareLink(hash)) this.#holdLink(hash);
      if (isOAuthResponse(hash)) {
        await this.#handleCallback(hash);
        return;
      }
      if (loadToken(this.#deps.session, this.#deps.now()) === null) {
        this.phase = 'signed-out';
        return;
      }
      await this.#loadPlans();
    });
  }

  /**
   * Takes a share link that arrives after the page has loaded (the fragment changed). It is held
   * like one opened at load, in place of any earlier link, and offered at once if the open plan's
   * categories have loaded. It replaces an earlier link's prompt that is still showing, since that
   * link is no longer held; a file's prompt stays until it is answered.
   */
  async openShareLink(hash: string): Promise<void> {
    await this.#guard(async () => {
      if (!isShareLink(hash)) return;
      this.#holdLink(hash);
      if (this.pendingImport?.source === 'link') this.pendingImport = null;
      if (this.categoriesLoaded) await this.#offerHeldLink();
    });
  }

  /**
   * Reads a setup file's text and offers it for import. Does nothing unless {@link canImport}.
   */
  importFileText(text: string): void {
    if (!this.canImport) return;
    const planId = this.planId;
    if (planId === null) return;
    this.pendingImport = this.#prepareImport('file', setupFromFileText(text), planId);
  }

  /**
   * Replaces the open plan's setup with the pending import and saves it, over a saved setup that
   * could not be loaded too: the user has chosen to replace it, so that load problem clears once
   * the save succeeds. The preview is left as it is. Does nothing, and forgets nothing, unless a
   * readable import for the open plan is pending.
   *
   * The import is then answered, as with {@link dismissImport}. The setup is replaced first, so a
   * link that cannot be forgotten or read does not undo it.
   */
  async confirmImport(): Promise<void> {
    await this.#guard(async () => {
      const pending = this.pendingImport;
      if (pending?.ok !== true || this.planId === null || pending.setup.planId !== this.planId) {
        return;
      }
      const { storage } = this.#deps;
      const saved = this.#saveEntry('setup', () => {
        saveSetup(storage, pending.setup);
      });
      if (saved) this.loadProblems = { ...this.loadProblems, setup: null };
      this.setup = pending.setup;
      this.#closeImport();
      await this.#offerHeldLink();
    });
  }

  /**
   * Forgets the pending import without changing the setup. When it came from a link, the held
   * link is forgotten too. When it came from a file, a link held behind it is offered next.
   */
  async dismissImport(): Promise<void> {
    await this.#guard(async () => {
      this.#closeImport();
      await this.#offerHeldLink();
    });
  }

  /** Closes the question about the pending import, and forgets the held link if it was about that. */
  #closeImport(): void {
    const source = this.pendingImport?.source;
    this.pendingImport = null;
    if (source === 'link') this.#forgetLink();
  }

  /** Reads YNAB's OAuth redirect fragment, saves the token and lists the plans. */
  async handleCallback(hash: string): Promise<void> {
    await this.#guard(() => this.#handleCallback(hash));
  }

  /** Opens a plan: loads its saved setup and preview, remembers it, and loads its categories. */
  async choosePlan(id: string): Promise<void> {
    await this.#guard(() => this.#choosePlan(id));
  }

  /**
   * Deletes this app's data from the browser (token, login state, setup, preview, last plan, held
   * share link) and signs out, as the privacy policy promises. The view is cleared and any request
   * in flight cancelled (its result dropped) before the deletion is tried. The token's storage is
   * cleared first, and every storage is tried. If any storage fails, the app shows a `forget`
   * error, which says the deletion did not finish and offers it again; the held link may remain.
   * Each browser refusal is logged. After a deletion made here, the other tabs are told, and told
   * whether it finished (`announceForget`).
   *
   * @throws the first error that is not a browser refusal (a bug), after the steps above.
   */
  forgetDevice(origin: ForgetOrigin = 'here'): void {
    this.#cancel();
    this.#closePlan();
    this.plans = [];
    this.#heldInMemory = null;
    this.#forgotten = false;
    let finished = false;
    try {
      forgetAppData([this.#deps.session, this.#deps.storage]);
      finished = true;
      // Only once the deletion has worked: if it did not finish, the held link may remain.
      this.#linkHeld = false;
      this.error = null;
      this.phase = 'signed-out';
      this.#forgotten = origin !== 'other-tab-unfinished';
    } catch (error) {
      this.error = { source: 'forget' };
      this.phase = 'error';
      // `forgetAppData` has logged each refusal. A bug must still reach the console.
      if (!(error instanceof DOMException)) throw error;
    } finally {
      // Also when the deletion did not finish: a tab that is not told stays signed in, and its next
      // edit writes the data back.
      if (origin === 'here') this.#deps.announceForget?.(finished);
    }
  }

  /**
   * Goes back to the plan picker, keeping the plan list already loaded. If a change is not saved, the
   * app asks first ({@link leaving}): the plan that opens next, also the same one, drops the change.
   */
  switchPlan(): void {
    this.#leave('switch-plan');
  }

  #switchPlan(): void {
    this.#cancel();
    this.error = null;
    this.phase = 'choosing-plan';
  }

  /** Does what {@link leaving} asks about. Does nothing when the app does not ask. */
  confirmLeave(): void {
    const { leaving } = this;
    if (leaving !== null) this.#leaveNow(leaving);
  }

  /** Answers {@link leaving} with no: the plan and its changes stay. */
  stay(): void {
    this.leaving = null;
  }

  #leave(leave: Leave): void {
    if (this.hasUnsavedChanges) this.leaving = leave;
    else this.#leaveNow(leave);
  }

  #leaveNow(leave: Leave): void {
    this.leaving = null;
    switch (leave) {
      case 'switch-plan':
        this.#switchPlan();
        return;
      case 'reconnect':
        this.#connect();
    }
  }

  /** Loads the open plan's categories again. */
  async reload(): Promise<void> {
    await this.#guard(() => this.#reload());
  }

  /** Tries the failed request again: the open plan's categories, or else the plan list. */
  async retry(): Promise<void> {
    await this.#guard(() => (this.planId === null ? this.#loadPlans() : this.#reload()));
  }

  /**
   * Changes the open plan's setup and saves it. Does nothing before a plan is open. The change
   * stays in memory only while the saved setup could not be loaded ({@link paused}), or when the
   * save fails ({@link unsaved}).
   *
   * @throws RangeError if `fn` returns an invalid setup or one for another plan; nothing is
   * saved or changed.
   */
  updateSetup(fn: (s: Setup) => Setup): void {
    const planId = this.planId;
    if (this.setup === null || planId === null) return;
    const next = validOrThrow(SetupSchema, fn(this.setup), 'setup');
    if (next.planId !== planId) throw new RangeError('setup is for another plan');
    if (this.loadProblems.setup === null) {
      const { storage } = this.#deps;
      this.#saveEntry('setup', () => {
        saveSetup(storage, next);
      });
    } else {
      this.paused = { ...this.paused, setup: true };
    }
    this.setup = next;
  }

  /**
   * Changes the open plan's preview and saves it. Does nothing before a plan is open. As with
   * {@link updateSetup}, the change may stay in memory only.
   *
   * @throws RangeError if `fn` returns an invalid preview; nothing is saved or changed.
   */
  updatePreview(fn: (p: Preview) => Preview): void {
    const planId = this.planId;
    if (planId === null) return;
    const next = validOrThrow(PreviewSchema, fn(this.preview), 'preview');
    if (this.loadProblems.preview === null) {
      const { storage } = this.#deps;
      this.#saveEntry('preview', () => {
        savePreview(storage, planId, next);
      });
    } else {
      this.paused = { ...this.paused, preview: true };
    }
    this.preview = next;
  }

  /**
   * Saves the current setup and preview over saved entries that could not be loaded. Each entry
   * is saved on its own; a problem clears only when its entry's save succeeds.
   */
  replaceSavedData(): void {
    const planId = this.planId;
    const setup = this.setup;
    if (planId === null || setup === null) return;
    const { storage } = this.#deps;
    const preview = this.preview;
    const savedSetup =
      this.loadProblems.setup !== null &&
      this.#saveEntry('setup', () => {
        saveSetup(storage, setup);
      });
    const savedPreview =
      this.loadProblems.preview !== null &&
      this.#saveEntry('preview', () => {
        savePreview(storage, planId, preview);
      });
    this.loadProblems = {
      setup: savedSetup ? null : this.loadProblems.setup,
      preview: savedPreview ? null : this.loadProblems.preview,
    };
  }

  async #handleCallback(hash: string): Promise<void> {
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

  async #choosePlan(id: string): Promise<void> {
    const { storage } = this.#deps;
    const setup = loadSetup(storage, id);
    const preview = loadPreview(storage, id);
    this.#closePlan();
    this.planId = id;
    this.setup = setup.value;
    this.preview = preview.value;
    this.loadProblems = { setup: setup.problem, preview: preview.problem };
    try {
      storage.setItem(LAST_PLAN_KEY, id);
    } catch (error) {
      // Remembering the plan is a convenience, not the user's data: if it fails, the picker
      // shows on the next connect. Anything but a storage failure is a bug.
      if (!(error instanceof DOMException)) throw error;
      log('warn', 'storage.last_plan_not_saved', { errorName: errorName(error) });
    }
    await this.#reload();
  }

  async #reload(): Promise<void> {
    const planId = this.planId;
    if (planId === null) return;
    await this.#request(
      (client, signal) => client.listCategories(planId, { signal }),
      async ({ categories, skipped }) => {
        this.categories = categories;
        this.skippedCategories = skipped;
        this.categoriesLoaded = true;
        this.phase = 'ready';
        await this.#offerHeldLink();
      },
    );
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
          this.#closePlan();
          this.phase = 'choosing-plan';
        } else {
          await this.#choosePlan(open.id);
        }
      },
    );
  }

  /**
   * Holds a share link in `sessionStorage` so it survives signing in. If storage refuses it, the
   * link is kept in memory instead: it still works unless the page is left, and holding a link
   * never fails the app. An earlier link left in storage is then dropped, so it does not come back
   * in place of this one.
   */
  #holdLink(hash: string): void {
    this.#heldInMemory = hash;
    try {
      this.#deps.session.setItem(PENDING_SHARE_KEY, hash);
      this.#linkHeld = true;
    } catch (error) {
      if (!(error instanceof DOMException)) throw error;
      log('warn', 'share.link_not_held', { errorName: errorName(error) });
      this.#linkHeld = false;
      try {
        this.#deps.session.removeItem(PENDING_SHARE_KEY);
      } catch (removeError) {
        if (!(removeError instanceof DOMException)) throw removeError;
        log('warn', 'share.link_not_dropped', { errorName: errorName(removeError) });
      }
    }
  }

  /**
   * Whether an import is waiting for the user's answer. A method rather than an inline check, so
   * TypeScript does not carry a narrowing of the field across an `await`.
   */
  #importWaiting(): boolean {
    return this.pendingImport !== null;
  }

  /** The share link held in `sessionStorage`, if any. */
  #storedLink(): string | null {
    const stored = this.#deps.session.getItem(PENDING_SHARE_KEY);
    return stored !== null && isShareLink(stored) ? stored : null;
  }

  /** The held share link, if any. */
  #heldLink(): string | null {
    return this.#storedLink() ?? this.#heldInMemory;
  }

  #forgetLink(): void {
    this.#heldInMemory = null;
    this.#linkHeld = false;
    this.#deps.session.removeItem(PENDING_SHARE_KEY);
  }

  /**
   * Decodes a held share link, if there is one, and offers it for import, unless another import
   * is already waiting for an answer.
   */
  async #offerHeldLink(): Promise<void> {
    const hash = this.#heldLink();
    const planId = this.planId;
    if (hash === null || planId === null || this.#importWaiting()) return;
    let read: Result<Setup, ShareError>;
    try {
      read = await decodeShareFragment(hash);
    } catch (error) {
      // Decoding returns a Result for any bad link, so a throw is a bug (or a browser without
      // DecompressionStream). Forget the link so every later plan load is not stuck on it, but
      // only if it is still the held link: a later link opened meanwhile is the one to offer.
      if (this.#heldLink() === hash) this.#forgetLink();
      throw error;
    }
    // While the link was read: another plan opened (the link is offered once that plan's
    // categories load), the plan's categories are loading again (likewise), another import
    // started waiting (the link is offered after it), or a later link replaced this one (the
    // later one is offered instead).
    if (
      this.planId !== planId ||
      !this.categoriesLoaded ||
      this.#importWaiting() ||
      this.#heldLink() !== hash
    ) {
      return;
    }
    this.pendingImport = this.#prepareImport('link', read, planId);
  }

  /** Prepares a read setup for the plan `planId`; see {@link PendingImport}. */
  #prepareImport(
    source: ImportSource,
    read: Result<Setup, ShareError>,
    planId: string,
  ): PendingImport {
    if (!read.ok) return { source, ok: false, error: read.error };
    const { setup, dropped } = reconcile(
      read.value,
      planId,
      // A skipped category still exists in YNAB: keep its settings for when it reads again.
      [...this.categories, ...this.skippedCategories].flatMap((c) => (c.id === null ? [] : [c.id])),
    );
    return { source, ok: true, setup, dropped, otherPlan: read.value.planId !== planId };
  }

  /** Forgets the open plan and everything loaded for it. */
  #closePlan(): void {
    this.planId = null;
    this.setup = null;
    this.preview = emptyPreview();
    this.categories = [];
    this.skippedCategories = [];
    this.categoriesLoaded = false;
    this.pendingImport = null;
    this.loadProblems = NO_PROBLEMS;
    this.unsaved = ALL_SAVED;
    this.paused = ALL_SAVED;
    this.leaving = null;
  }

  /**
   * Runs an async step so it always settles the app: a storage `DOMException` becomes a
   * `storage` error, and anything else an `unexpected` error that is rethrown (a bug, which the
   * browser then reports in the console). `#fail` logs a storage error by its class name alone:
   * an error's message may carry user data.
   */
  async #guard(step: () => Promise<void>): Promise<void> {
    try {
      await step();
    } catch (error) {
      this.#fail(error);
    }
  }

  /**
   * Moves to `error` for a thrown error. A storage failure (`DOMException`) is logged as
   * `storage.failed` by its class name; any other error is rethrown and not logged.
   */
  #fail(error: unknown): void {
    this.#cancel();
    const storage = error instanceof DOMException;
    this.error = { source: storage ? 'storage' : 'unexpected' };
    this.phase = 'error';
    if (!storage) throw error;
    // The user sees a general storage error; the log keeps which one (blocked, full, …).
    log('warn', 'storage.failed', { errorName: errorName(error) });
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
    this.#cancel();
    clearToken(this.#deps.session);
    this.error = null;
    this.phase = 'expired';
  }

  /**
   * Runs the save of one entry and records in {@link unsaved} whether that worked. A save that worked
   * also clears the entry in {@link paused}. When all changes are saved, the app does not ask about
   * them any more ({@link leaving}). Only a `DOMException` (quota, or storage blocked) is a
   * storage failure; anything else is a bug and propagates.
   *
   * @returns whether the save succeeded.
   */
  #saveEntry(entry: keyof Unsaved, write: () => void): boolean {
    let saved: boolean;
    try {
      write();
      saved = true;
    } catch (error) {
      if (!(error instanceof DOMException)) throw error;
      log('warn', 'storage.entry_not_saved', { entry, errorName: errorName(error) });
      saved = false;
    }
    this.unsaved = { ...this.unsaved, [entry]: !saved };
    if (saved) this.paused = { ...this.paused, [entry]: false };
    if (!this.hasUnsavedChanges) this.leaving = null;
    return saved;
  }
}

/** Creates the app store. */
export function createAppStore(deps: AppDeps): AppStore {
  return new AppStore(deps);
}
