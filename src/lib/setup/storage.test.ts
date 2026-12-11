import { describe, expect, it } from 'vitest';
import { defaultSetup, MAX_MILLI } from './setup-schema';
import { emptyPreview, loadPreview, loadSetup, savePreview, saveSetup } from './storage';
import { fullSetup } from './test-fixtures';
import { milli } from '../money';
import { uncheckedMilli } from '../test-money';

/** An in-memory `Storage`, so tests never touch the real `localStorage`. */
class FakeStorage implements Storage {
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
class FullStorage extends FakeStorage {
  override setItem(): void {
    throw new DOMException('full', 'QuotaExceededError');
  }
}

describe('setup storage', () => {
  it('round-trips a setup under bb:setup:<planId>', () => {
    const storage = new FakeStorage();
    saveSetup(storage, fullSetup('plan-1'));
    expect([...storage.items.keys()]).toEqual(['bb:setup:plan-1']);
    expect(loadSetup(storage, 'plan-1')).toEqual({ value: fullSetup('plan-1'), problem: null });
  });

  it('keeps each plan separate', () => {
    const storage = new FakeStorage();
    saveSetup(storage, fullSetup('a'));
    expect(loadSetup(storage, 'b')).toEqual({ value: defaultSetup('b'), problem: null });
  });

  it('gives the default setup and no problem when nothing is saved', () => {
    expect(loadSetup(new FakeStorage(), 'p')).toEqual({ value: defaultSetup('p'), problem: null });
  });

  it.each([
    ['not JSON', '{oops', 'corrupt'],
    ['an invalid setup', JSON.stringify({ ...fullSetup('p'), shares: { need: 1 } }), 'invalid'],
    ['a newer version', JSON.stringify({ ...fullSetup('p'), version: 2 }), 'unsupported_version'],
    ['a setup for another plan', JSON.stringify(fullSetup('other')), 'other_plan'],
  ])(
    'gives the default setup and says why when the entry is %s, and leaves the entry alone',
    (_, raw, problem) => {
      const storage = new FakeStorage();
      storage.setItem('bb:setup:p', raw);
      expect(loadSetup(storage, 'p')).toEqual({ value: defaultSetup('p'), problem });
      expect(storage.getItem('bb:setup:p')).toBe(raw);
    },
  );

  it('refuses to save an invalid setup, and writes nothing', () => {
    const storage = new FakeStorage();
    const s = { ...fullSetup('p'), shares: { need: 50, want: 30, savings: 19 } };
    expect(() => {
      saveSetup(storage, s);
    }).toThrow(new RangeError('setup is not valid at shares'));
    expect(storage.length).toBe(0);
  });

  it('saves only the fields of a setup', () => {
    const storage = new FakeStorage();
    saveSetup(storage, { ...fullSetup('p'), token: 'secret' } as never);
    expect(storage.getItem('bb:setup:p')).not.toContain('secret');
  });

  it('passes on a storage failure', () => {
    expect(() => {
      saveSetup(new FullStorage(), fullSetup('p'));
    }).toThrow('full');
  });
});

describe('preview storage', () => {
  const weekly50 = { kind: 'repeating', amount: milli(50_000), unit: 'week', every: 1 } as const;
  const weekly60 = { ...weekly50, amount: milli(60_000) };
  const laptop = { kind: 'dated', target: milli(1_000_000), targetDate: '2027-06-30' } as const;
  const preview = {
    proposed: { groceries: weekly50, laptop },
    from: { groceries: weekly60, laptop: { ...laptop, target: milli(1_200_000) } },
    handEdited: ['laptop'],
    done: ['groceries'],
  };

  it('round-trips a preview under bb:preview:<planId>', () => {
    const storage = new FakeStorage();
    savePreview(storage, 'plan-1', preview);
    expect([...storage.items.keys()]).toEqual(['bb:preview:plan-1']);
    expect(loadPreview(storage, 'plan-1')).toEqual({ value: preview, problem: null });
  });

  it('gives an empty preview and no problem when nothing is saved', () => {
    expect(loadPreview(new FakeStorage(), 'p')).toEqual({ value: emptyPreview(), problem: null });
    expect(emptyPreview()).toEqual({ proposed: {}, from: {}, handEdited: [], done: [] });
  });

  const withProposed = (proposal: unknown) =>
    JSON.stringify({ ...preview, proposed: { groceries: proposal } });

  it.each([
    ['not JSON', 'nope', 'corrupt'],
    ['a negative amount', withProposed({ ...weekly50, amount: -1 }), 'invalid'],
    ['a fractional amount', withProposed({ ...weekly50, amount: 1.5 }), 'invalid'],
    ['an amount past the limit', withProposed({ ...weekly50, amount: MAX_MILLI + 1 }), 'invalid'],
    ['an unknown period', withProposed({ ...weekly50, unit: 'day' }), 'invalid'],
    ['a repeat of 0', withProposed({ ...weekly50, every: 0 }), 'invalid'],
    ['a date that is not a date', withProposed({ ...laptop, targetDate: 'June' }), 'invalid'],
    ['an unknown kind', withProposed({ kind: 'balance', target: 1 }), 'invalid'],
    ['a non-string id', JSON.stringify({ ...preview, done: [3] }), 'invalid'],
    ['missing lists', JSON.stringify({ proposed: {}, from: {} }), 'invalid'],
    [
      'the monthly amounts of an earlier build',
      JSON.stringify({ amounts: { rent: 1 }, handEdited: [], done: [] }),
      'invalid',
    ],
  ])(
    'gives an empty preview and says why when the entry is %s, and leaves the entry alone',
    (_, raw, problem) => {
      const storage = new FakeStorage();
      storage.setItem('bb:preview:p', raw);
      expect(loadPreview(storage, 'p')).toEqual({ value: emptyPreview(), problem });
      expect(storage.getItem('bb:preview:p')).toBe(raw);
    },
  );

  it('refuses to save an invalid preview, and writes nothing', () => {
    const storage = new FakeStorage();
    expect(() => {
      savePreview(storage, 'p', {
        ...preview,
        proposed: { groceries: { ...weekly50, amount: uncheckedMilli(0.5) } },
      });
    }).toThrow(RangeError);
    expect(storage.length).toBe(0);
  });
});
