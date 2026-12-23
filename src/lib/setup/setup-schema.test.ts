import * as v from 'valibot';
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_ROUNDING_UNIT,
  DEFAULT_SHARES,
  DEFAULT_WEIGHTS,
  ROUNDING_UNITS,
  type Setup,
} from '../domain/types';
import { planningIncome } from '../domain/income';
import { suggestForGroup } from '../domain/suggest';
import {
  MAX_MILLI,
  MAX_PAYCHECKS_PER_YEAR,
  MAX_WEIGHT,
  SetupSchema,
  defaultSetup,
  parseSetup,
} from './setup-schema';
import { fullIncomeSource, fullSetup } from './test-fixtures';
import { milli } from '../money';

/** `s` with its one income source changed by `patch`. */
function withSource(s: Setup, patch: Record<string, unknown>): unknown {
  return { ...s, incomeSources: [{ ...fullIncomeSource(), ...patch }] };
}

describe('defaultSetup', () => {
  it('is an empty setup for the plan with the 50/30/20 defaults', () => {
    expect(defaultSetup('p')).toEqual({
      version: 1,
      planId: 'p',
      categories: {},
      incomeSources: [],
      weights: DEFAULT_WEIGHTS,
      shares: DEFAULT_SHARES,
      roundingUnit: DEFAULT_ROUNDING_UNIT,
    });
  });

  it('returns fresh objects the caller can change without touching the defaults', () => {
    const s = defaultSetup('p');
    s.weights.S = 99;
    s.shares.need = 1;
    expect(DEFAULT_WEIGHTS.S).toBe(1);
    expect(defaultSetup('p').shares.need).toBe(50);
  });

  it('passes its own schema', () => {
    expect(v.is(SetupSchema, defaultSetup('p'))).toBe(true);
  });
});

describe('parseSetup', () => {
  it('accepts a full setup unchanged', () => {
    expect(parseSetup(fullSetup())).toEqual({ ok: true, value: fullSetup() });
  });

  it('drops keys the schema does not know', () => {
    const result = parseSetup({ ...fullSetup(), token: 'secret' });
    expect(result.ok && 'token' in result.value).toBe(false);
  });

  it.each([0, -1, 1.5, '1', '2', null, undefined])('rejects version %j as invalid', (version) => {
    expect(parseSetup({ ...fullSetup(), version })).toEqual({ ok: false, error: 'invalid' });
  });

  it.each([2, 99])('rejects version %j as unsupported', (version) => {
    expect(parseSetup({ ...fullSetup(), version })).toEqual({
      ok: false,
      error: 'unsupported_version',
    });
  });

  it.each([null, 'text', 42, []])('rejects %j as invalid', (input) => {
    expect(parseSetup(input)).toEqual({ ok: false, error: 'invalid' });
  });

  it('rejects an object with no version as invalid', () => {
    const rest: Partial<Setup> = fullSetup();
    delete rest.version;
    expect(parseSetup(rest)).toEqual({ ok: false, error: 'invalid' });
  });

  const broken: [string, (s: Setup) => unknown][] = [
    ['negative paychecks', (s) => withSource(s, { paychecksPerYear: -26 })],
    ['fractional paychecks', (s) => withSource(s, { paychecksPerYear: 26.5 })],
    ['negative net pay', (s) => withSource(s, { netPerPaycheck: -1 })],
    ['fractional milliunits', (s) => withSource(s, { retirementPerPaycheck: 0.5 })],
    ['unsafe milliunits', (s) => withSource(s, { netPerPaycheck: 2 ** 53 })],
    [
      'a set-aside larger than net pay',
      (s) => withSource(s, { smoothingSetAsidePerPaycheck: 2_100_001 }),
    ],
    ['an empty plan id', (s) => ({ ...s, planId: '' })],
    [
      'an unknown tier',
      (s) => ({ ...s, categories: { x: { tier: 'E', locked: false, minimumPerPeriod: 0 } } }),
    ],
    [
      'an unknown tag',
      (s) => ({
        ...s,
        categories: { x: { tag: 'fun', tier: 'B', locked: false, minimumPerPeriod: 0 } },
      }),
    ],
    [
      'a negative minimum',
      (s) => ({ ...s, categories: { x: { tier: 'B', locked: false, minimumPerPeriod: -1 } } }),
    ],
    [
      'a negative planning amount',
      (s) => ({
        ...s,
        categories: { x: { tier: 'B', locked: false, minimumPerPeriod: 0, planningMonthly: -5 } },
      }),
    ],
    [
      'an unranked mark that is not true',
      (s) => ({
        ...s,
        categories: { x: { tier: 'B', locked: false, minimumPerPeriod: 0, unranked: false } },
      }),
    ],
    ['a negative weight', (s) => ({ ...s, weights: { ...s.weights, D: -1 } })],
    ['a fractional weight', (s) => ({ ...s, weights: { ...s.weights, D: 1.5 } })],
    ['a missing weight', (s) => ({ ...s, weights: { S: 1, A: 2, B: 4, C: 8 } })],
    [
      'shares that do not total 100',
      (s) => ({ ...s, shares: { need: 50, want: 30, savings: 30 } }),
    ],
    // Totals 100, so only the non-negative rule rejects it.
    ['a negative share', (s) => ({ ...s, shares: { need: 60, want: -10, savings: 50 } })],
    ['too many paychecks', (s) => withSource(s, { paychecksPerYear: MAX_PAYCHECKS_PER_YEAR + 1 })],
    ['net pay above the limit', (s) => withSource(s, { netPerPaycheck: MAX_MILLI + 1 })],
    ['a weight above the limit', (s) => ({ ...s, weights: { ...s.weights, D: MAX_WEIGHT + 1 } })],
    [
      'a minimum above the limit',
      (s) => ({
        ...s,
        categories: { x: { tier: 'B', locked: false, minimumPerPeriod: MAX_MILLI + 1 } },
      }),
    ],
    [
      'a planning amount above the limit',
      (s) => ({
        ...s,
        categories: {
          x: { tier: 'B', locked: false, minimumPerPeriod: 0, planningMonthly: MAX_MILLI + 1 },
        },
      }),
    ],
    ['an empty income source id', (s) => withSource(s, { id: '' })],
    [
      'two income sources with the same id',
      (s) => ({ ...s, incomeSources: [fullIncomeSource(), fullIncomeSource()] }),
    ],
    [
      'income that totals past the safe integer range',
      (s) => ({
        ...s,
        incomeSources: Array.from({ length: 300 }, (_, i) => ({
          ...fullIncomeSource(),
          id: `s${String(i)}`,
          netPerPaycheck: MAX_MILLI,
          smoothingSetAsidePerPaycheck: 0,
          paychecksPerYear: MAX_PAYCHECKS_PER_YEAR,
        })),
      }),
    ],
    ['a fractional share', (s) => ({ ...s, shares: { need: 49.5, want: 30.5, savings: 20 } })],
    ['a rounding unit of 0', (s) => ({ ...s, roundingUnit: 0 })],
    ['a negative rounding unit', (s) => ({ ...s, roundingUnit: -1000 })],
    ['a rounding unit not offered', (s) => ({ ...s, roundingUnit: 3000 })],
    ['a rounding unit as text', (s) => ({ ...s, roundingUnit: '1000' })],
  ];

  it.each(broken)('rejects %s as invalid', (_, breakIt) => {
    expect(parseSetup(breakIt(fullSetup()))).toEqual({ ok: false, error: 'invalid' });
  });

  it('gives a setup with no rounding unit (saved before it was a setting) whole dollars', () => {
    const rest: Partial<Setup> = fullSetup();
    delete rest.roundingUnit;
    expect(parseSetup(rest)).toEqual({
      ok: true,
      value: { ...fullSetup(), roundingUnit: DEFAULT_ROUNDING_UNIT },
    });
    expect(DEFAULT_ROUNDING_UNIT).toBe(1000);
  });

  it('keeps the unranked mark of a category', () => {
    const s = fullSetup();
    s.categories.dining = {
      tag: 'want',
      tier: 'B',
      locked: false,
      minimumPerPeriod: milli(0),
      unranked: true,
    };
    const result = parseSetup(s);
    expect(result.ok && result.value.categories.dining).toEqual(s.categories.dining);
  });

  it('reads a category with no unranked mark as it was, without adding the key', () => {
    const result = parseSetup(fullSetup());
    expect(result.ok && result.value.categories.rent).toBeDefined();
    expect(result.ok && result.value.categories.rent).not.toHaveProperty('unranked');
  });

  it.each(ROUNDING_UNITS)('accepts the offered rounding unit %j', (roundingUnit) => {
    expect(parseSetup({ ...fullSetup(), roundingUnit }).ok).toBe(true);
  });

  it('accepts a set-aside equal to net pay', () => {
    const s = withSource(fullSetup(), { smoothingSetAsidePerPaycheck: 2_100_000 });
    expect(parseSetup(s).ok).toBe(true);
  });

  it('accepts every value at its upper bound, and the domain functions then do not throw', () => {
    const source = {
      ...fullIncomeSource(),
      netPerPaycheck: MAX_MILLI,
      smoothingSetAsidePerPaycheck: 0,
      retirementPerPaycheck: MAX_MILLI,
      paychecksPerYear: MAX_PAYCHECKS_PER_YEAR,
    };
    const weights = { S: MAX_WEIGHT, A: MAX_WEIGHT, B: MAX_WEIGHT, C: MAX_WEIGHT, D: MAX_WEIGHT };
    const result = parseSetup({ ...fullSetup(), incomeSources: [source], weights });
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(() => planningIncome(result.value.incomeSources)).not.toThrow();
    const items = Array.from({ length: 1000 }, (_, i) => ({
      id: `g${String(i)}`,
      monthly: MAX_MILLI,
      tier: 'D' as const,
      locked: false,
      minimumMonthly: milli(0),
    }));
    expect(() => suggestForGroup(items, milli(0), result.value.weights)).not.toThrow();
  });

  it.each(['__proto__', 'constructor', 'prototype'])(
    'drops a %j category id, so it cannot reach the prototype',
    (id) => {
      const json = `{"version":1,"planId":"p","categories":{"${id}":{"tier":"B","locked":true,"minimumPerPeriod":0}},"incomeSources":[],"weights":{"S":1,"A":2,"B":4,"C":8,"D":16},"shares":{"need":50,"want":30,"savings":20}}`;
      const result = parseSetup(JSON.parse(json));
      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(Object.getPrototypeOf(result.value.categories)).toBe(Object.prototype);
      expect(Object.keys(result.value.categories)).toEqual([]);
    },
  );
});
