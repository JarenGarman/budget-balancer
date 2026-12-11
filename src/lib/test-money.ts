import type { Milli } from './domain/types';

/**
 * Test helper. Types a number as milliunits without the check in `milli`, so a test can pass a
 * bad amount (NaN, an infinite value or a fraction) and check that the function's own guard
 * rejects it, as data that skipped the schemas would reach it. Never use it outside tests.
 */
export function uncheckedMilli(value: number): Milli {
  return value as Milli;
}
