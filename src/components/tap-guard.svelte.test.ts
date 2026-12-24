import { flushSync } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createTapGuard } from './tap-guard.svelte';

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('createTapGuard', () => {
  it('is ready until it starts', () => {
    expect(createTapGuard().ready).toBe(true);
  });

  it('is not ready for 200 ms after start', () => {
    const guard = createTapGuard();
    guard.start();
    expect(guard.ready).toBe(false);
    vi.advanceTimersByTime(199);
    expect(guard.ready).toBe(false);
    vi.advanceTimersByTime(1);
    expect(guard.ready).toBe(true);
  });

  it('counts from the last start', () => {
    const guard = createTapGuard(100);
    guard.start();
    vi.advanceTimersByTime(60);
    guard.start();
    vi.advanceTimersByTime(60);
    expect(guard.ready).toBe(false);
    vi.advanceTimersByTime(40);
    expect(guard.ready).toBe(true);
  });

  it('tells its readers each change', () => {
    const guard = createTapGuard();
    const seen: boolean[] = [];
    const stop = $effect.root(() => {
      $effect(() => {
        seen.push(guard.ready);
      });
    });
    flushSync();
    guard.start();
    flushSync();
    vi.advanceTimersByTime(200);
    flushSync();
    stop();
    expect(seen).toEqual([true, false, true]);
  });
});
