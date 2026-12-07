import { describe, expect, it } from 'vitest';
import { defaultSetup } from './setup-schema';
import { emptyPreview, loadPreview, loadSetup, savePreview, saveSetup } from './storage';
import { fullSetup } from './test-fixtures';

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
  const preview = {
    amounts: { rent: 1_500_000, dining: 250_000 },
    handEdited: ['dining'],
    done: ['rent'],
    listed: { rent: '$1,400/month', dining: '$300/month' },
  };

  it('round-trips a preview under bb:preview:<planId>', () => {
    const storage = new FakeStorage();
    savePreview(storage, 'plan-1', preview);
    expect([...storage.items.keys()]).toEqual(['bb:preview:plan-1']);
    expect(loadPreview(storage, 'plan-1')).toEqual({ value: preview, problem: null });
  });

  it('gives an empty preview and no problem when nothing is saved', () => {
    expect(loadPreview(new FakeStorage(), 'p')).toEqual({ value: emptyPreview(), problem: null });
    expect(emptyPreview()).toEqual({ amounts: {}, handEdited: [], done: [], listed: {} });
  });

  it('loads a preview saved before change items were listed, with none listed', () => {
    const storage = new FakeStorage();
    const older = { amounts: preview.amounts, handEdited: preview.handEdited, done: preview.done };
    storage.setItem('bb:preview:p', JSON.stringify(older));
    expect(loadPreview(storage, 'p')).toEqual({ value: { ...older, listed: {} }, problem: null });
  });

  it.each([
    ['not JSON', 'nope', 'corrupt'],
    ['a negative amount', JSON.stringify({ ...preview, amounts: { rent: -1 } }), 'invalid'],
    ['a fractional amount', JSON.stringify({ ...preview, amounts: { rent: 1.5 } }), 'invalid'],
    ['a non-string id', JSON.stringify({ ...preview, done: [3] }), 'invalid'],
    ['missing lists', JSON.stringify({ amounts: {} }), 'invalid'],
    [
      'a listed goal that is not text',
      JSON.stringify({ ...preview, listed: { rent: 5 } }),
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
      savePreview(storage, 'p', { ...preview, amounts: { rent: 0.5 } });
    }).toThrow(RangeError);
    expect(storage.length).toBe(0);
  });
});
