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

describe('setup storage', () => {
  it('round-trips a setup under bb:setup:<planId>', () => {
    const storage = new FakeStorage();
    saveSetup(storage, fullSetup('plan-1'));
    expect([...storage.items.keys()]).toEqual(['bb:setup:plan-1']);
    expect(loadSetup(storage, 'plan-1')).toEqual(fullSetup('plan-1'));
  });

  it('keeps each plan separate', () => {
    const storage = new FakeStorage();
    saveSetup(storage, fullSetup('a'));
    expect(loadSetup(storage, 'b')).toEqual(defaultSetup('b'));
  });

  it('gives the default setup when nothing is saved', () => {
    expect(loadSetup(new FakeStorage(), 'p')).toEqual(defaultSetup('p'));
  });

  it.each([
    ['not JSON', '{oops'],
    ['an invalid setup', JSON.stringify({ ...fullSetup('p'), shares: { need: 1 } })],
    ['another version', JSON.stringify({ ...fullSetup('p'), version: 2 })],
    ['a setup for another plan', JSON.stringify(fullSetup('other'))],
  ])('gives the default setup when the entry is %s, and leaves the entry alone', (_, raw) => {
    const storage = new FakeStorage();
    storage.setItem('bb:setup:p', raw);
    expect(loadSetup(storage, 'p')).toEqual(defaultSetup('p'));
    expect(storage.getItem('bb:setup:p')).toBe(raw);
  });
});

describe('preview storage', () => {
  const preview = {
    amounts: { rent: 1_500_000, dining: 250_000 },
    handEdited: ['dining'],
    done: ['rent'],
  };

  it('round-trips a preview under bb:preview:<planId>', () => {
    const storage = new FakeStorage();
    savePreview(storage, 'plan-1', preview);
    expect([...storage.items.keys()]).toEqual(['bb:preview:plan-1']);
    expect(loadPreview(storage, 'plan-1')).toEqual(preview);
  });

  it('gives an empty preview when nothing is saved', () => {
    expect(loadPreview(new FakeStorage(), 'p')).toEqual(emptyPreview());
    expect(emptyPreview()).toEqual({ amounts: {}, handEdited: [], done: [] });
  });

  it.each([
    ['not JSON', 'nope'],
    ['a negative amount', JSON.stringify({ ...preview, amounts: { rent: -1 } })],
    ['a fractional amount', JSON.stringify({ ...preview, amounts: { rent: 1.5 } })],
    ['a non-string id', JSON.stringify({ ...preview, done: [3] })],
    ['missing lists', JSON.stringify({ amounts: {} })],
  ])('gives an empty preview when the entry is %s', (_, raw) => {
    const storage = new FakeStorage();
    storage.setItem('bb:preview:p', raw);
    expect(loadPreview(storage, 'p')).toEqual(emptyPreview());
  });
});
