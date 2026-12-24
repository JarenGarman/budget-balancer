import { describe, expect, it } from 'vitest';
import { milli } from '../money';
import { DEFAULT_CATEGORY_SETUP, type CategoryRow, type Place } from './categorize';
import {
  answerItem,
  boardPosition,
  deferItem,
  needsAmount,
  nextStep,
  opensByItself,
  showsBoard,
  sortPosition,
  sortProgress,
  startRun,
  type Step,
} from './flow';
import type { CategorySetup, Group } from './types';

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

/** An item with a balance goal, which suggestions cannot change. */
function balance(id: string, place: Place, planningMonthly?: number): CategoryRow {
  const item = row(id, place);
  return {
    ...item,
    goal: { kind: 'balance', reason: 'no-date', target: milli(90_000), snoozed: false },
    setup: {
      ...item.setup,
      ...(planningMonthly === undefined ? {} : { planningMonthly: milli(planningMonthly) }),
    },
  };
}

/** `item` with other settings, for example `{ unranked: true }`. */
function set(item: CategoryRow, patch: Partial<CategorySetup>): CategoryRow {
  return { ...item, setup: { ...item.setup, ...patch } };
}

const unranked = (id: string, group: Group) => set(row(id, group), { unranked: true });

const rows = [row('a'), row('b'), row('c')];
const card = (at: number): Step => ({ kind: 'sort', at });
const rank = (group: Group): Step => ({ kind: 'rank', group });
const income: Step = { kind: 'income' };
const result: Step = { kind: 'result' };
const NONE = milli(0);
const SOME = milli(4_000_000);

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
    expect(nextStep(run, null, rows, NONE)).toEqual(card(0));
    expect(nextStep(run, card(0), rows, NONE)).toEqual(card(1));
  });

  it('skips an item that YNAB no longer sends', () => {
    expect(nextStep(run, card(0), [row('a'), row('c')], NONE)).toEqual(card(2));
    expect(nextStep(run, null, [row('c')], NONE)).toEqual(card(2));
  });

  it('opens an item that is sorted by now, so that a step back can change its answer', () => {
    expect(nextStep(run, null, [row('a', 'need'), row('b'), row('c')], NONE)).toEqual(card(0));
  });

  it('goes from the last card to the first group with an unranked item', () => {
    const sorted = [row('a', 'need'), unranked('b', 'want'), unranked('c', 'savings')];
    expect(nextStep(run, card(2), sorted, NONE)).toEqual(rank('want'));
    expect(nextStep(run, rank('want'), sorted, NONE)).toEqual(rank('savings'));
  });

  it('never goes back to a card or to an earlier group after a board', () => {
    const sorted = [unranked('a', 'need'), unranked('b', 'want'), row('c')];
    expect(nextStep(run, rank('need'), sorted, NONE)).toEqual(rank('want'));
    expect(nextStep(run, rank('want'), sorted, NONE)).toEqual(income);
  });

  it('asks for income only when it is 0, then shows the result', () => {
    const sorted = [row('a', 'need'), row('b', 'need'), row('c', 'excluded')];
    expect(nextStep(run, card(2), sorted, NONE)).toEqual(income);
    expect(nextStep(run, income, sorted, NONE)).toEqual(result);
    expect(nextStep(run, income, sorted, SOME)).toEqual(result);
    expect(nextStep(run, card(2), sorted, SOME)).toEqual(result);
    expect(nextStep(run, rank('savings'), sorted, SOME)).toEqual(result);
  });

  it('ends after the result', () => {
    expect(nextStep(run, result, rows, NONE)).toBeNull();
    expect(nextStep(run, result, [unranked('a', 'need')], NONE)).toBeNull();
  });

  it('in a review, shows the board of a group whose items are all ranked', () => {
    const sorted = [row('a', 'need'), row('b', 'savings'), row('c', 'excluded')];
    const review = startRun(sorted, 'review');
    expect(nextStep(review, card(2), sorted, SOME)).toEqual(rank('need'));
    expect(nextStep(review, rank('need'), sorted, SOME)).toEqual(rank('savings'));
    expect(nextStep(review, rank('savings'), sorted, SOME)).toEqual(result);
  });
});

describe('showsBoard', () => {
  it('shows a board while the group has an unranked item', () => {
    expect(showsBoard([row('a', 'need'), unranked('b', 'need')], 'need', false)).toBe(true);
    expect(showsBoard([row('a', 'need')], 'need', false)).toBe(false);
  });

  it('does not count a locked item as unranked', () => {
    const locked = set(unranked('a', 'need'), { locked: true });
    expect(showsBoard([locked], 'need', false)).toBe(false);
    expect(showsBoard([locked], 'need', true)).toBe(true);
  });

  it('shows a board for a balance goal until it has a planning amount', () => {
    expect(showsBoard([balance('a', 'savings')], 'savings', false)).toBe(true);
    expect(showsBoard([balance('a', 'savings', 50_000)], 'savings', false)).toBe(false);
    // An amount of $0 is an answer too.
    expect(showsBoard([balance('a', 'savings', 0)], 'savings', false)).toBe(false);
    expect(showsBoard([balance('a', 'savings', 50_000)], 'savings', true)).toBe(true);
  });

  it('does not count a balance goal as unranked, because it has no tier', () => {
    const moved = set(balance('a', 'savings', 50_000), { unranked: true });
    expect(showsBoard([moved], 'savings', false)).toBe(false);
  });

  it('shows no board for a group with no item', () => {
    const others = [unranked('a', 'need'), row('b'), row('c', 'excluded')];
    expect(showsBoard(others, 'want', false)).toBe(false);
    expect(showsBoard(others, 'want', true)).toBe(false);
  });

  it('never shows a board for an item with no goal', () => {
    const none = set(row('a', 'want', false), { unranked: true });
    expect(showsBoard([none], 'want', false)).toBe(false);
    expect(showsBoard([none], 'want', true)).toBe(false);
  });
});

describe('needsAmount', () => {
  it.each([
    ['a balance goal with no planning amount', balance('a', 'savings'), true],
    ['a balance goal with a planning amount', balance('a', 'savings', 50_000), false],
    ['a balance goal with an amount of $0', balance('a', 'savings', 0), false],
    ['another goal', row('a', 'savings'), false],
    ['no goal', row('a', 'savings', false), false],
  ])('of %s', (_, item, expected) => {
    expect(needsAmount(item)).toBe(expected);
  });
});

describe('boardPosition', () => {
  const sorted = [row('a', 'need'), balance('b', 'savings'), row('c', 'want', false), row('d')];

  it('counts the groups that have an item with a goal', () => {
    expect(boardPosition(sorted, 'need')).toBe('Needs, board 1 of 2');
    expect(boardPosition(sorted, 'savings')).toBe('Savings, board 2 of 2');
  });

  it('counts the open group too, after its last item moved away', () => {
    expect(boardPosition(sorted, 'want')).toBe('Wants, board 2 of 3');
  });
});

describe('opensByItself', () => {
  const ready = { categoriesLoaded: true, setupReadable: true, setupWaiting: false };

  it('opens by itself only when nothing is sorted', () => {
    expect(opensByItself([row('a'), row('b', 'untagged', false)], ready)).toBe(true);
    expect(opensByItself([row('a'), row('b', 'need')], ready)).toBe(false);
    expect(opensByItself([row('a'), row('b', 'excluded')], ready)).toBe(false);
    expect(opensByItself([row('a'), row('b', 'want', false)], ready)).toBe(false);
  });

  it('stays closed with no item to sort', () => {
    expect(opensByItself([], ready)).toBe(false);
    expect(opensByItself([row('a', 'untagged', false)], ready)).toBe(false);
  });

  it.each([
    ['the categories have not loaded', { categoriesLoaded: false }],
    ['the saved setup could not be read', { setupReadable: false }],
    ['a shared setup waits for an answer', { setupWaiting: true }],
  ])('stays closed while %s', (_, change) => {
    expect(opensByItself([row('a')], { ...ready, ...change })).toBe(false);
  });
});
