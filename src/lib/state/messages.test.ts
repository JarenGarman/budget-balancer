import { describe, expect, it } from 'vitest';
import { authErrorMessage, loadProblemMessage, ynabErrorMessage } from './messages';

describe('authErrorMessage', () => {
  it.each([
    ['access_denied', 'YNAB access was not granted. Connect again when you are ready.'],
    ['state_mismatch', 'That sign-in could not be verified. Please connect again.'],
    ['malformed', 'YNAB sent an unexpected sign-in reply. Please connect again.'],
  ] as const)('explains %s', (reason, text) => {
    expect(authErrorMessage(reason)).toBe(text);
  });
});

describe('ynabErrorMessage', () => {
  it('explains a network failure', () => {
    expect(ynabErrorMessage({ kind: 'network' })).toBe(
      'Could not reach YNAB. Check your connection and try again.',
    );
  });

  it('explains the rate limit', () => {
    expect(ynabErrorMessage({ kind: 'rate_limited' })).toBe(
      'YNAB allows 200 requests an hour and that limit is reached. Try again later.',
    );
  });

  it('gives the status of another HTTP error', () => {
    expect(ynabErrorMessage({ kind: 'http', status: 503 })).toBe(
      'YNAB returned an error (status 503). Try again later.',
    );
  });

  it('says where a response could not be read', () => {
    expect(
      ynabErrorMessage({ kind: 'invalid_response', detail: 'Category "Rent": goal_type' }),
    ).toBe('YNAB sent data this app cannot read (Category "Rent": goal_type).');
  });
});

describe('loadProblemMessage', () => {
  it.each([
    ['corrupt', 'setup', 'The saved setup for this plan could not be read: it is damaged.'],
    ['invalid', 'preview', 'The saved preview for this plan could not be read: it is not valid.'],
    [
      'unsupported_version',
      'setup',
      'The saved setup for this plan could not be read: a newer version of the app saved it.',
    ],
    [
      'other_plan',
      'setup',
      'The saved setup for this plan could not be read: it belongs to another plan.',
    ],
  ] as const)('explains %s', (problem, what, text) => {
    expect(loadProblemMessage(what, problem)).toBe(text);
  });
});
