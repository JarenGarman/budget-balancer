/** Wording for the errors the user sees. Nothing here is logged. */
import type { AuthError } from '../auth/oauth';
import type { ShareError } from '../setup/share';
import type { LoadProblem } from '../setup/storage';
import type { UnreadCategory } from '../ynab/client';
import type {
  AppError,
  Leave,
  LoadProblems,
  PendingImport,
  ShownYnabError,
  Unsaved,
} from './app.svelte';

/** Why a sign-in was refused, for the Connect screen. */
export function authErrorMessage(reason: AuthError): string {
  switch (reason) {
    case 'access_denied':
      return 'YNAB access was not granted. Connect again when you are ready.';
    case 'state_mismatch':
      return 'That sign-in could not be verified. Please connect again.';
    case 'malformed':
      return 'YNAB sent an unexpected sign-in reply. Please connect again.';
  }
}

/**
 * Why a YNAB request failed. An `invalid_response` detail is a path in the response,
 * `response body` or `body is not JSON`: never a value from it.
 */
export function ynabErrorMessage(error: ShownYnabError): string {
  switch (error.kind) {
    case 'network':
      return 'Could not reach YNAB. Check your connection and try again.';
    case 'rate_limited':
      // No exact wait is known; see `rate_limited` in `YnabError`.
      return 'YNAB allows 200 requests an hour and that limit is reached. Try again later; it can take up to an hour.';
    case 'http':
      return `YNAB returned an error (status ${String(error.status)}). Try again later.`;
    case 'invalid_response':
      return `YNAB sent data this app cannot read (${error.detail}).`;
  }
}

/** Why there is no split: YNAB bounds each amount, but not their total. */
export const SPLIT_TOO_LARGE =
  'These goals are too large to add up, so the split cannot be shown. Check the goal amounts in YNAB.';

/** Why a saved setup or preview of the open plan was not used. */
export function loadProblemMessage(what: keyof LoadProblems, problem: LoadProblem): string {
  const why = {
    corrupt: 'it is damaged',
    invalid: 'it is not valid',
    unsupported_version: 'a newer version of the app saved it',
    other_plan: 'it belongs to another plan',
  }[problem];
  return `The saved ${what} for this plan could not be read: ${why}.`;
}

/** What went wrong, for any {@link AppError}. */
export function appErrorMessage(error: AppError): string {
  switch (error.source) {
    case 'auth':
      return authErrorMessage(error.reason);
    case 'ynab':
      return ynabErrorMessage(error.error);
    case 'storage':
      return 'This browser would not let Budget Balancer use storage for this site. Allow site data (and free up space if it is full), then reload the page.';
    case 'forget':
      return 'Some of your data could not be deleted from this device. Try again, or clear this site’s data in your browser settings.';
    case 'unexpected':
      return 'Something went wrong. Reload the page to try again.';
  }
}

/** The names of the entries that are set. */
function entryNames(entries: Unsaved): string[] {
  return (['setup', 'preview'] as const).filter((entry) => entries[entry]);
}

/** Which changes are only in memory because their save failed; `null` when all are saved. */
export function unsavedMessage(unsaved: Unsaved): string | null {
  const what = entryNames(unsaved);
  if (what.length === 0) return null;
  const changes = what.length === 1 ? 'change' : 'changes';
  return `Your latest ${what.join(' and ')} ${changes} could not be saved on this device.`;
}

/**
 * The texts of the message that stays in view while changes are not saved: one for the saves that
 * failed, and one for the saves that wait for "Replace saved data" (`paused`). Empty when all changes
 * are saved. An entry can have both texts: the app does not try its save again until the user chooses
 * "Replace saved data".
 */
export function notSavedMessages(unsaved: Unsaved, paused: Unsaved): string[] {
  const failed = unsavedMessage(unsaved);
  const waiting = entryNames(paused);
  return [
    ...(failed === null
      ? []
      : [`${failed} It stays on screen, but reloading the page will lose it.`]),
    ...(waiting.length === 0
      ? []
      : [
          `Your ${waiting.join(' and ')} changes are not saved. To keep them, choose “Replace saved data” at the top of the page.`,
        ]),
  ];
}

/** The texts of the question that the app asks before the user loses changes. */
export interface LeaveQuestionText {
  title: string;
  text: string;
  /** The button that drops the changes. */
  confirm: string;
}

/** What the app asks before `leave` drops the changes in `unsaved` and `paused`. */
export function leaveQuestion(leave: Leave, unsaved: Unsaved, paused: Unsaved): LeaveQuestionText {
  const what = entryNames({
    setup: unsaved.setup || paused.setup,
    preview: unsaved.preview || paused.preview,
  });
  const { title, action, confirm } = {
    'switch-plan': {
      title: 'Switch plan and lose your changes?',
      action: 'switch plan',
      confirm: 'Switch and lose changes',
    },
    reconnect: {
      title: 'Reconnect and lose your changes?',
      action: 'reconnect',
      confirm: 'Reconnect and lose changes',
    },
  }[leave];
  return {
    title,
    text: `Your ${what.join(' and ')} changes are not saved on this device. If you ${action}, you lose them.`,
    confirm,
  };
}

/**
 * Which categories YNAB sent malformed and the app left out, with the field that failed; `null`
 * when none were. Names are the user's own text (fine to show); categories with no readable name
 * are counted.
 */
export function skippedCategoriesMessage(skipped: readonly UnreadCategory[]): string | null {
  if (skipped.length === 0) return null;
  const named = skipped.flatMap(({ name, field }) =>
    name === null ? [] : [field === null ? name : `${name} (${field})`],
  );
  const unnamed = skipped.length - named.length;
  const listed = unnamed === 0 ? named : [...named, `${String(unnamed)} with no name`];
  const count = skipped.length === 1 ? '1 category' : `${String(skipped.length)} categories`;
  const verb = skipped.length === 1 ? 'is' : 'are';
  return `${count} from YNAB could not be read and ${verb} left out of the totals: ${listed.join(', ')}.`;
}

/** Why a setup link or file could not be imported. */
export function shareErrorMessage(error: ShareError, source: PendingImport['source']): string {
  switch (error) {
    case 'corrupt':
      return `This setup ${source} is damaged and could not be read.`;
    case 'unsupported_version': {
      const again = source === 'link' ? 'open the link again' : 'import the file again';
      return `A newer version of Budget Balancer made this setup. Reload the page to update the app, then ${again}.`;
    }
    case 'invalid':
      return `This setup ${source} does not hold a valid setup, so nothing was imported.`;
  }
}
