import { describe, expect, it } from 'vitest';
import {
  appErrorMessage,
  authErrorMessage,
  leaveQuestion,
  loadProblemMessage,
  shareErrorMessage,
  skippedCategoriesMessage,
  notSavedMessages,
  unsavedMessage,
  ynabErrorMessage,
} from './messages';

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
      'YNAB allows 200 requests an hour and that limit is reached. Try again later; it can take up to an hour.',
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

describe('appErrorMessage', () => {
  it('explains a storage failure and what to do', () => {
    expect(appErrorMessage({ source: 'storage' })).toBe(
      'This browser would not let Budget Balancer use storage for this site. Allow site data (and free up space if it is full), then reload the page.',
    );
  });

  it('explains an unexpected failure', () => {
    expect(appErrorMessage({ source: 'unexpected' })).toBe(
      'Something went wrong. Reload the page to try again.',
    );
  });

  it('uses the YNAB and sign-in wording for those errors', () => {
    expect(appErrorMessage({ source: 'ynab', error: { kind: 'network' } })).toBe(
      ynabErrorMessage({ kind: 'network' }),
    );
    expect(appErrorMessage({ source: 'auth', reason: 'malformed' })).toBe(
      authErrorMessage('malformed'),
    );
  });
});

describe('unsavedMessage', () => {
  it.each([
    [
      { setup: true, preview: false },
      'Your latest setup change could not be saved on this device.',
    ],
    [
      { setup: false, preview: true },
      'Your latest preview change could not be saved on this device.',
    ],
    [
      { setup: true, preview: true },
      'Your latest setup and preview changes could not be saved on this device.',
    ],
    [{ setup: false, preview: false }, null],
  ])('describes %o', (unsaved, text) => {
    expect(unsavedMessage(unsaved)).toBe(text);
  });
});

describe('notSavedMessages', () => {
  const none = { setup: false, preview: false };
  const setup = { setup: true, preview: false };
  const preview = { setup: false, preview: true };
  const both = { setup: true, preview: true };
  const failed = (what: string): string =>
    `Your latest ${what} could not be saved on this device. It stays on screen, but reloading the page will lose it.`;
  const paused = (what: string): string =>
    `Your ${what} changes are not saved. To keep them, choose “Replace saved data” at the top of the page.`;

  it.each([
    ['nothing', none, none, []],
    ['a failed save', setup, none, [failed('setup change')]],
    ['a paused save', none, setup, [paused('setup')]],
    ['two paused saves', none, both, [paused('setup and preview')]],
    ['one of each', setup, preview, [failed('setup change'), paused('preview')]],
    // The next change does not try the save again: only "Replace saved data" does.
    ['a failed save of a paused entry', setup, setup, [failed('setup change'), paused('setup')]],
  ])('describes %s', (_, unsaved, waiting, texts) => {
    expect(notSavedMessages(unsaved, waiting)).toEqual(texts);
  });
});

describe('leaveQuestion', () => {
  const none = { setup: false, preview: false };
  const setup = { setup: true, preview: false };
  const preview = { setup: false, preview: true };

  it.each([
    ['a failed save', setup, none, 'setup'],
    ['a save that waits', none, preview, 'preview'],
    ['one of each', preview, setup, 'setup and preview'],
    ['a failed save of an entry that waits', setup, setup, 'setup'],
  ])('names the changes of %s', (_, unsaved, waiting, what) => {
    expect(leaveQuestion('switch-plan', unsaved, waiting)).toEqual({
      title: 'Switch plan and lose your changes?',
      text: `Your ${what} changes are not saved on this device. If you switch plan, you lose them.`,
      confirm: 'Switch and lose changes',
    });
  });

  it('asks about the reconnect', () => {
    expect(leaveQuestion('reconnect', setup, none)).toEqual({
      title: 'Reconnect and lose your changes?',
      text: 'Your setup changes are not saved on this device. If you reconnect, you lose them.',
      confirm: 'Reconnect and lose changes',
    });
  });
});

describe('shareErrorMessage', () => {
  it.each([
    ['corrupt', 'link', 'This setup link is damaged and could not be read.'],
    ['corrupt', 'file', 'This setup file is damaged and could not be read.'],
    [
      'unsupported_version',
      'link',
      'A newer version of Budget Balancer made this setup. Reload the page to update the app, then open the link again.',
    ],
    [
      'unsupported_version',
      'file',
      'A newer version of Budget Balancer made this setup. Reload the page to update the app, then import the file again.',
    ],
    ['invalid', 'file', 'This setup file does not hold a valid setup, so nothing was imported.'],
  ] as const)('explains %s from a %s', (error, source, text) => {
    expect(shareErrorMessage(error, source)).toBe(text);
  });
});

describe('skippedCategoriesMessage', () => {
  const unread = (name: string | null, field: string | null = 'goal_type') => ({
    id: 'x',
    name,
    field,
  });

  it('says nothing when no category was skipped', () => {
    expect(skippedCategoriesMessage([])).toBeNull();
  });

  it.each([
    [
      [unread('Groceries')],
      '1 category from YNAB could not be read and is left out of the totals: Groceries (goal_type).',
    ],
    [
      [unread('Groceries'), unread('Rent', 'budgeted')],
      '2 categories from YNAB could not be read and are left out of the totals: Groceries (goal_type), Rent (budgeted).',
    ],
    [
      [unread('Groceries', null)],
      '1 category from YNAB could not be read and is left out of the totals: Groceries.',
    ],
    [
      [unread(null)],
      '1 category from YNAB could not be read and is left out of the totals: 1 with no name.',
    ],
    [
      [unread('Groceries'), unread(null), unread(null)],
      '3 categories from YNAB could not be read and are left out of the totals: Groceries (goal_type), 2 with no name.',
    ],
  ])('describes %o', (skipped, text) => {
    expect(skippedCategoriesMessage(skipped)).toBe(text);
  });
});
