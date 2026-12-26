import { describe, expect, it } from 'vitest';
import { MemoryStorage } from './memory-storage';

describe('MemoryStorage', () => {
  it('keeps, replaces and removes entries', () => {
    const storage = new MemoryStorage();
    expect(storage.getItem('a')).toBeNull();
    storage.setItem('a', '1');
    storage.setItem('b', '2');
    storage.setItem('a', '3');
    expect(storage.getItem('a')).toBe('3');
    expect(storage.length).toBe(2);
    storage.removeItem('a');
    storage.removeItem('not there');
    expect(storage.getItem('a')).toBeNull();
    expect(storage.length).toBe(1);
  });

  it('gives the key at each index, and null past the end', () => {
    const storage = new MemoryStorage();
    storage.setItem('a', '1');
    storage.setItem('b', '2');
    expect([storage.key(0), storage.key(1), storage.key(2)]).toEqual(['a', 'b', null]);
  });

  it('removes all entries', () => {
    const storage = new MemoryStorage();
    storage.setItem('a', '1');
    storage.clear();
    expect(storage.length).toBe(0);
  });

  it('shares nothing with another one', () => {
    const one = new MemoryStorage();
    one.setItem('a', '1');
    expect(new MemoryStorage().getItem('a')).toBeNull();
  });
});
