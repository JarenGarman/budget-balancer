/**
 * Test helper. Types a number as milliunits without the check in `milli`, so a test can pass a
 * bad amount (NaN, a fraction, a value past the safe integer range) and check that the function's
 * own guard rejects it, as data that skipped the schemas would reach it. Never use it outside tests.
 */
import type { Milli } from './domain/types';

export function uncheckedMilli(value: number): Milli {
  return value as Milli;
}
