import { describe, expect, it } from 'vitest';
import { checkShares } from './settings';

describe('checkShares', () => {
  it('accepts whole percentages that total 100', () => {
    expect(checkShares({ need: '55', want: ' 25 ', savings: '20' })).toEqual({
      ok: true,
      value: { need: 55, want: 25, savings: 20 },
    });
  });

  it('accepts a group at 0 or 100', () => {
    expect(checkShares({ need: '100', want: '0', savings: '0' }).ok).toBe(true);
  });

  it('says what the shares add up to when they do not total 100', () => {
    expect(checkShares({ need: '50', want: '30', savings: '30' })).toEqual({
      ok: false,
      error: 'The shares add up to 110%. They must total 100%.',
    });
  });

  it.each(['', 'ten', '-5', '50.5', '101', '1e2'])('rejects %j as a share', (text) => {
    expect(checkShares({ need: text, want: '30', savings: '20' })).toEqual({
      ok: false,
      error: 'Enter a whole number from 0 to 100 for each group.',
    });
  });
});
