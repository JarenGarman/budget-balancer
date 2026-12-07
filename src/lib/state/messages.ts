/** Wording for the errors the user sees. Nothing here is logged. */
import type { AuthError } from '../auth/oauth';
import type { LoadProblem } from '../setup/storage';
import type { ShownYnabError } from './app.svelte';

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
 * Why a YNAB request failed. An `invalid_response` detail can name a category, which is the
 * user's own text: fine to show, never to log.
 */
export function ynabErrorMessage(error: ShownYnabError): string {
  switch (error.kind) {
    case 'network':
      return 'Could not reach YNAB. Check your connection and try again.';
    case 'rate_limited':
      return 'YNAB allows 200 requests an hour and that limit is reached. Try again later.';
    case 'http':
      return `YNAB returned an error (status ${String(error.status)}). Try again later.`;
    case 'invalid_response':
      return `YNAB sent data this app cannot read (${error.detail}).`;
  }
}

/** Why a saved setup or preview of the open plan was not used. */
export function loadProblemMessage(what: 'setup' | 'preview', problem: LoadProblem): string {
  const why = {
    corrupt: 'it is damaged',
    invalid: 'it is not valid',
    unsupported_version: 'a newer version of the app saved it',
    other_plan: 'it belongs to another plan',
  }[problem];
  return `The saved ${what} for this plan could not be read: ${why}.`;
}
