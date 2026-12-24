import { describe, expect, it } from 'vitest';
import { milli } from '../money';
import { DEFAULT_CATEGORY_SETUP, type CategoryRow, type Place } from './categorize';
import {
  answerItem,
  deferItem,
  nextStep,
  sortPosition,
  sortProgress,
  startRun,
  type Step,
} from './flow';

/** An item with a $10/month goal, or with none. */
function row(id: string, place: Place = 'untagged', hasGoal = true): CategoryRow {
  return {
    id,
    name: id,
    ynabGroup: null,
    goal: hasGoal
      ? { kind: 'repeating', amount: milli(10_000), unit: 'month', every: 1, snoozed: false }
      : { kind: 'none' },
    monthly: milli(hasGoal ? 10_000 : 0),
    setup: { ...DEFAULT_CATEGORY_SETUP, ...(place === 'untagged' ? {} : { tag: place }) },
    place,
  };
}

const rows = [row('a'), row('b'), row('c')];
const card = (at: number): Step => ({ kind: 'sort', at });

describe('startRun', () => {
  const mixed = [
    row('d'),
    row('need', 'need'),
    row('none', 'untagged', false),
    row('out', 'excluded'),
    row('a'),
    row('ranked-none', 'want', false),
  ];

  it('queues untagged items with a goal in the order of YNAB', () => {
    expect(startRun(mixed, 'goals')).toEqual({ review: false, queue: ['d', 'a'], firstPass: 2 });
  });

  it('queues untagged items with no goal', () => {
    expect(startRun(mixed, 'no-goals')).toEqual({ review: false, queue: ['none'], firstPass: 1 });
  });

  it('queues every item with a goal for a review', () => {
    expect(startRun(mixed, 'review')).toEqual({
      review: true,
      queue: ['d', 'need', 'out', 'a'],
      firstPass: 4,
    });
  });
});

describe('deferItem', () => {
  it('puts a deferred item at the end one time', () => {
    const run = deferItem(startRun(rows, 'goals'), 0);
    expect(run.queue).toEqual(['a', 'b', 'c', 'a']);
    expect(run.firstPass).toBe(3);
    expect(deferItem(run, 3)).toBe(run);
    // After a step back to a.
    expect(deferItem(run, 0)).toBe(run);
  });

  it('puts the last item of the first pass at the end too', () => {
    expect(deferItem(startRun(rows, 'goals'), 2).queue).toEqual(['a', 'b', 'c', 'c']);
  });
});

describe('answerItem', () => {
  it('removes the repeat of a deferred item that is answered in the first pass', () => {
    const run = deferItem(deferItem(startRun(rows, 'goals'), 0), 1);
    const answered = answerItem(run, 0);
    expect(answered.queue).toEqual(['a', 'b', 'c', 'b']);
    expect(answered.firstPass).toBe(3);
  });

  it('changes nothing for an item with no later repeat', () => {
    const run = deferItem(startRun(rows, 'goals'), 0);
    expect(answerItem(run, 1)).toBe(run);
    expect(answerItem(run, 3)).toBe(run);
  });
});

describe('sortPosition', () => {
  it('counts the first pass, then the deferred items', () => {
    const run = deferItem(deferItem(startRun(rows, 'goals'), 0), 2);
    expect(sortPosition(run, 1)).toBe('Item 2 of 3');
    expect(sortPosition(run, 3)).toBe('Decide later: 1 of 2');
    expect(sortPosition(run, 4)).toBe('Decide later: 2 of 2');
  });

  it('has the same numbers as the progress', () => {
    const run = deferItem(startRun(rows, 'goals'), 0);
    expect(sortProgress(run, 1)).toEqual({ item: 2, total: 3 });
    expect(sortProgress(run, 3)).toEqual({ item: 1, total: 1 });
  });
});

describe('nextStep', () => {
  const run = startRun(rows, 'goals');

  it('goes through the queue from the first card', () => {
    expect(nextStep(run, null, rows)).toEqual(card(0));
    expect(nextStep(run, card(0), rows)).toEqual(card(1));
  });

  it('skips an item that YNAB no longer sends', () => {
    expect(nextStep(run, card(0), [row('a'), row('c')])).toEqual(card(2));
    expect(nextStep(run, null, [row('c')])).toEqual(card(2));
  });

  it('opens an item that is sorted by now, so that a step back can change its answer', () => {
    expect(nextStep(run, null, [row('a', 'need'), row('b'), row('c')])).toEqual(card(0));
  });

  it('ends after the last item', () => {
    expect(nextStep(run, card(2), rows)).toBeNull();
    expect(nextStep(run, card(1), [row('a'), row('b')])).toBeNull();
    expect(nextStep(run, null, [])).toBeNull();
    expect(nextStep(run, { kind: 'result' }, rows)).toBeNull();
  });
});
