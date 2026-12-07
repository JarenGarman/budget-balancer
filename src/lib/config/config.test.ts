import { describe, expect, it } from 'vitest';
import { readClientId } from './config';

describe('readClientId', () => {
  it('returns the configured client ID, trimmed', () => {
    expect(readClientId({ VITE_YNAB_CLIENT_ID: ' abc-123 ' })).toBe('abc-123');
  });

  it.each([
    ['missing', {}],
    ['empty', { VITE_YNAB_CLIENT_ID: '  ' }],
    ['the .env.example placeholder', { VITE_YNAB_CLIENT_ID: 'your-ynab-oauth-client-id' }],
    ['not a string', { VITE_YNAB_CLIENT_ID: true }],
  ])('returns null when it is %s', (_, env) => {
    expect(readClientId(env)).toBeNull();
  });
});
