import { cleanup, fireEvent, render, screen, within } from '@testing-library/svelte';
import { tick } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { categoryRows, currentSplit, withCategory } from '../lib/domain/categorize';
import type { FlowItems } from '../lib/domain/flow';
import { planningIncome } from '../lib/domain/income';
import type { IncomeSource, Setup } from '../lib/domain/types';
import { milli } from '../lib/money';
import type { AppStore } from '../lib/state/app.svelte';
import { category, type FakeStorage } from '../lib/state/test-fixtures';
import type { YnabCategory } from '../lib/ynab/schemas';
import Flow from './Flow.svelte';
import { commitText, isInert, storeRig } from './test-fixtures';

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(async () => {
  // The flow goes back over its entries in the history. The next test must not start on one of them.
  cleanup();
  try {
    await wait();
    expect(window.history.state).toBeNull();
  } finally {
    window.history.replaceState(null, '', '/');
    vi.useRealTimers();
  }
});

const withGoal = (id: string, name: string): YnabCategory => ({
  ...category(id, name),
  goal_type: 'MF',
  goal_target: milli(50_000),
  goal_cadence: 1,
});

const ITEMS = [withGoal('r', 'Rent'), withGoal('w', 'Water'), withGoal('p', 'Phone')];

/** A goal of a balance with no date, which needs a planning amount and no tier. */
const FUND: YnabCategory = {
  ...category('f', 'Emergency fund'),
  goal_type: 'TB',
  goal_target: milli(5_000_000),
};

/** Adds an income of $1,000 a month. */
const withIncome = (s: Setup): Setup => ({
  ...s,
  incomeSources: [
    {
      id: 's1',
      name: 'Job',
      netPerPaycheck: milli(1_000_000),
      paychecksPerYear: 12,
      smoothingSetAsidePerPaycheck: milli(0),
      retirementPerPaycheck: milli(0),
    },
  ],
});

interface FlowRig {
  store: AppStore;
  storage: FakeStorage;
  onclose: ReturnType<typeof vi.fn>;
  announce: ReturnType<typeof vi.fn>;
  /** Shows the flow what YNAB sends from now on. */
  resend: (categories: YnabCategory[]) => Promise<void>;
}

/** The flow over a real store, with rows that follow the store as they do in `Workspace`. */
async function open(
  what: FlowItems = 'goals',
  prepare: (store: AppStore) => void = () => undefined,
  items: YnabCategory[] = ITEMS,
): Promise<FlowRig> {
  const { store, storage, ynab } = storeRig();
  ynab.categories.set('p1', { ok: true, value: items });
  await store.start('');
  prepare(store);
  const setup = () => {
    if (store.setup === null) throw new Error('no plan is open');
    return store.setup;
  };
  const rows = () => categoryRows(store.categories, setup());
  const onclose = vi.fn();
  const announce = vi.fn();
  render(Flow, {
    store,
    what,
    pinnedEdge: () => 0,
    onclose,
    announce,
    onincome: (incomeSources: IncomeSource[]) => {
      store.updateSetup((s) => ({ ...s, incomeSources }));
    },
    get setup() {
      return setup();
    },
    get rows() {
      return rows();
    },
    get split() {
      return currentSplit(rows(), setup());
    },
    get monthlyIncome() {
      return planningIncome(setup().incomeSources).monthly;
    },
  });
  await wait();
  return {
    store,
    storage,
    onclose,
    announce,
    resend: async (categories) => {
      ynab.categories.set('p1', { ok: true, value: categories });
      await store.reload();
      await wait();
    },
  };
}

/** Lets the open card take input: a card ignores all input for a moment after it opens. */
async function wait(): Promise<void> {
  await tick();
  vi.advanceTimersByTime(200);
  await tick();
}

const button = (name: string | RegExp) => screen.getByRole('button', { name });
const back = () => screen.queryByRole('button', { name: 'Back' });
const itemName = () => screen.getByRole('heading', { level: 3 }).textContent;
/** The question of a step that is not a card, without the position for screen readers. */
const question = () => itemName().replace(/^.*: /, '').trim();
const RANK = 'Which would you protect most?';
const INCOME = 'What is your income?';
const RESULT = 'Your split';

async function press(name: string | RegExp): Promise<void> {
  await fireEvent.click(button(name));
  await wait();
  // "Back" moves in the browser's history first. The step that opens then ignores input too.
  await wait();
}

/** The browser's own Back (-1) or Forward (1). */
async function browser(delta: number): Promise<void> {
  window.history.go(delta);
  await wait();
  await wait();
}

describe('Flow', () => {
  it('saves an answer, opens the next item and moves the focus to its name', async () => {
    const { store, storage, announce } = await open();
    expect(itemName()).toBe('Rent');
    expect(screen.getByText('Item 1 of 3')).toBeTruthy();

    await press(/^Need/);
    expect(store.setup?.categories.r).toMatchObject({ tag: 'need', tier: 'B', unranked: true });
    expect(storage.getItem('bb:setup:p1')).toContain('"tag":"need"');
    expect(announce).toHaveBeenLastCalledWith('Rent moved to Needs.');
    expect(itemName()).toBe('Water');
    expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Water' }));
    expect(screen.getByText('Item 2 of 3')).toBeTruthy();
  });

  it('goes back with the earlier answer marked, and erases nothing', async () => {
    const { store } = await open();
    await press(/^Need/);
    await press(/^Want/);
    expect(itemName()).toBe('Phone');

    await press('Back');
    expect(itemName()).toBe('Water');
    expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Water' }));
    expect(button(/^Want/).getAttribute('aria-pressed')).toBe('true');
    await press('Back');
    expect(itemName()).toBe('Rent');
    expect(button(/^Need/).getAttribute('aria-pressed')).toBe('true');
    expect(store.setup?.categories).toMatchObject({ r: { tag: 'need' }, w: { tag: 'want' } });

    // A changed answer goes on to the next item, which keeps its own answer.
    await press(/^Excluded/);
    expect(store.setup?.categories.r).toMatchObject({ tag: 'excluded' });
    expect(itemName()).toBe('Water');
    expect(button(/^Want/).getAttribute('aria-pressed')).toBe('true');
  });

  it('keeps the tier and the lock when the answer is the group that the item has', async () => {
    const { store } = await open('review', (s) => {
      s.updateSetup((setup) => withCategory(setup, 'r', { tag: 'need', tier: 'S', locked: true }));
    });
    const before = store.setup?.categories.r;
    await press(/^Need/);
    expect(store.setup?.categories.r).toEqual(before);
  });

  it('hides Back on the first step', async () => {
    await open();
    expect(back()).toBeNull();
    await press(/^Need/);
    expect(back()).toBeTruthy();
    await press('Back');
    expect(back()).toBeNull();
  });

  it('puts an item off to the end one time', async () => {
    const { store, onclose } = await open();
    await press('Decide later');
    expect(itemName()).toBe('Water');
    await press(/^Need/);
    await press(/^Need/);
    expect(itemName()).toBe('Rent');
    expect(screen.getByText('Decide later: 1 of 1')).toBeTruthy();

    await press('Decide later');
    expect(question()).toBe(RANK);
    expect(onclose).not.toHaveBeenCalled();
    expect(store.setup?.categories).not.toHaveProperty('r');
  });

  it('keeps the answer that an item has when it is put off after a step back', async () => {
    const { store } = await open();
    await press(/^Need/);
    await press('Back');
    await press('Decide later');
    expect(itemName()).toBe('Water');
    expect(store.setup?.categories).toMatchObject({ r: { tag: 'need' } });
  });

  it('shows the position on a progress bar, also for the items that were put off', async () => {
    await open();
    const progress = () => {
      const bar = screen.getByRole<HTMLProgressElement>('progressbar', { hidden: true });
      return [bar.value, bar.max];
    };
    expect(progress()).toEqual([1, 3]);
    await press('Decide later');
    expect(progress()).toEqual([2, 3]);
    await press('Decide later');
    await press(/^Need/);
    expect(progress()).toEqual([1, 2]);
  });

  it('does not ask again for a deferred item that is answered after a step back', async () => {
    await open();
    await press('Decide later');
    await press('Back');
    await press(/^Need/);
    await press(/^Need/);
    await press(/^Need/);
    expect(question()).toBe(RANK);
  });

  // Review Focus 1 of the build plan.
  it('answers one item for a double tap', async () => {
    const { store } = await open();
    await fireEvent.click(button(/^Need/));
    await fireEvent.click(button(/^Need/));
    expect(itemName()).toBe('Water');
    expect(Object.keys(store.setup?.categories ?? {})).toEqual(['r']);
  });

  it('puts off one item for a double tap', async () => {
    await open();
    await fireEvent.click(button('Decide later'));
    await fireEvent.click(button('Decide later'));
    expect(itemName()).toBe('Water');
  });

  // Review Focus 2 of the build plan.
  describe('when YNAB no longer sends an item', () => {
    it('opens the item after it, and Back skips it', async () => {
      const { resend } = await open();
      await press(/^Need/);
      expect(itemName()).toBe('Water');
      await resend([ITEMS[0], ITEMS[2]].filter((c) => c !== undefined));
      expect(itemName()).toBe('Phone');
      expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Phone' }));
      await press('Back');
      expect(itemName()).toBe('Rent');
      expect(back()).toBeNull();
      await press(/^Need/);
      expect(itemName()).toBe('Phone');
    });

    it('hides Back when no earlier item is left', async () => {
      const { resend } = await open();
      await press(/^Need/);
      await resend(ITEMS.slice(1));
      expect(itemName()).toBe('Water');
      expect(back()).toBeNull();
    });

    it('opens the step after the cards when its last items are gone', async () => {
      const { resend, onclose } = await open();
      await press(/^Need/);
      await resend(ITEMS.slice(0, 1));
      expect(question()).toBe(RANK);
      // The step stays when it has its answer: only a card can go away.
      await press('Tier B for Rent');
      expect(question()).toBe(RANK);
      await press('Back');
      expect(itemName()).toBe('Rent');
      expect(onclose).not.toHaveBeenCalled();
    });

    it('closes when no item is left', async () => {
      const { resend, onclose } = await open();
      await resend([]);
      expect(onclose).toHaveBeenCalledOnce();
      expect(screen.queryByRole('heading')).toBeNull();
    });
  });

  describe('after the last card', () => {
    it('opens the board of the first group with an item to rank, with the last answer said', async () => {
      const { store, onclose, announce } = await open();
      await press(/^Want/);
      await press(/^Savings/);
      await press(/^Savings/);
      expect(store.setup?.categories.p).toMatchObject({ tag: 'savings' });
      expect(announce).toHaveBeenLastCalledWith('Phone moved to Savings.');
      expect(question()).toBe(RANK);
      expect(document.activeElement).toBe(screen.getByRole('heading', { level: 3 }));
      expect(screen.getByText('Wants, board 1 of 2')).toBeTruthy();
      expect(screen.queryByRole('progressbar', { hidden: true })).toBeNull();
      expect(onclose).not.toHaveBeenCalled();
    });

    it('goes on to each board, the income and the result, and then closes', async () => {
      const { store, onclose } = await open();
      await press(/^Need/);
      await press(/^Want/);
      await press(/^Excluded/);
      await press('Tier A for Rent');
      expect(store.setup?.categories.r).toMatchObject({ tier: 'A' });
      await press('Next: Wants');
      expect(screen.getByText('Wants, board 2 of 2')).toBeTruthy();

      // Next goes on with an item that is not ranked.
      await press('Next: Income');
      expect(question()).toBe(INCOME);
      expect(document.activeElement).toBe(screen.getByRole('heading', { name: INCOME }));
      await press('Add income source');
      await commitText(screen.getByLabelText(/^Net pay/), '1000');
      expect(store.setup?.incomeSources).toMatchObject([{ netPerPaycheck: 1_000_000 }]);

      await press('Show my split');
      expect(question()).toBe(RESULT);
      expect(screen.getByRole('listitem', { name: 'Needs' }).textContent).toContain('%');
      expect(screen.getByText('Wants: 1 to rank')).toBeTruthy();
      expect(onclose).not.toHaveBeenCalled();
      await press('Open main screen');
      expect(onclose).toHaveBeenCalledOnce();
    });

    it('does not ask for an income that the plan has', async () => {
      await open('goals', (s) => {
        s.updateSetup(withIncome);
      });
      await press(/^Need/);
      await press(/^Need/);
      await press(/^Need/);
      await press('Next: Your split');
      expect(question()).toBe(RESULT);
    });

    it('goes on to the result with Skip, which can open the income again', async () => {
      await open();
      for (let i = 0; i < 3; i += 1) await press(/^Excluded/);
      await press('Skip');
      expect(question()).toBe(RESULT);
      await press('Add income');
      expect(question()).toBe(INCOME);
      await press('Back');
      expect(question()).toBe(RESULT);
      await press('Back');
      expect(question()).toBe(INCOME);
    });

    it('takes no input on the income step for a moment, so that a double tap does not skip it', async () => {
      await open();
      for (let i = 0; i < 2; i += 1) await press(/^Excluded/);
      await fireEvent.click(button(/^Excluded/));
      expect(question()).toBe(INCOME);
      expect(isInert(button('Skip'))).toBe(true);
      expect(isInert(button('Add income source'))).toBe(true);
      await wait();
      expect(isInert(button('Skip'))).toBe(false);
    });

    it('goes back from a board to the last card, and to a board that is all ranked by now', async () => {
      await open();
      await press(/^Need/);
      await press(/^Need/);
      await press(/^Want/);
      await press('Tier S for Rent');
      await press('Tier S for Water');
      await press('Next: Wants');
      await press('Back');
      expect(screen.getByText('Needs, board 1 of 2')).toBeTruthy();
      expect(screen.getByRole('heading', { level: 4, name: 'All ranked' })).toBeTruthy();
      await press('Back');
      expect(itemName()).toBe('Phone');
      expect(button(/^Want/).getAttribute('aria-pressed')).toBe('true');
    });

    it('names the step that Next opens, also after an item moves', async () => {
      await open('goals', (s) => {
        s.updateSetup(withIncome);
      });
      for (let i = 0; i < 3; i += 1) await press(/^Need/);
      expect(button('Next: Your split')).toBeTruthy();
      await press('Move to…');
      await press('Savings');
      expect(button('Next: Savings')).toBeTruthy();
      await press('Next: Savings');
      expect(screen.getByText('Savings, board 2 of 2')).toBeTruthy();
    });

    it('keeps a board open when its last item is ranked', async () => {
      await open('no-goals', undefined, [category('n', 'Coffee'), ...ITEMS]);
      await press(/^Want/);
      expect(question()).toBe(INCOME);
      await press('Skip');
      await press('Sort 3 items');
      for (let i = 0; i < 3; i += 1) await press(/^Want/);
      for (const name of ['Rent', 'Water', 'Phone']) await press(`Tier B for ${name}`);
      expect(screen.getByRole('heading', { level: 4, name: 'All ranked' })).toBeTruthy();
      expect(screen.getByText('Wants, board 1 of 1')).toBeTruthy();
    });
  });

  describe('from the result', () => {
    /** The result of a run that sorted no item: all three were put off two times. */
    async function atResult(items = ITEMS): Promise<FlowRig> {
      const rig = await open('goals', undefined, items);
      for (let i = 0; i < 2 * ITEMS.length; i += 1) await press('Decide later');
      await press('Skip');
      expect(question()).toBe(RESULT);
      return rig;
    }

    it('starts a new run for the items not sorted, and Back returns to the result', async () => {
      await atResult();
      await press('Sort 3 items');
      expect(itemName()).toBe('Rent');
      expect(screen.getByText('Item 1 of 3')).toBeTruthy();
      await press('Back');
      expect(question()).toBe(RESULT);
      // The cards of the first run are gone, because their positions are not in the new run.
      await press('Back');
      expect(question()).toBe(INCOME);
      expect(back()).toBeNull();
    });

    it('starts a run for the items with no goal', async () => {
      await atResult([...ITEMS, category('n', 'Coffee')]);
      await press('Sort 1 item with no goal');
      expect(itemName()).toBe('Coffee');
      expect(screen.getByText('Item 1 of 1')).toBeTruthy();
    });

    it('opens the board of a group, and Back returns to the result', async () => {
      await open();
      for (let i = 0; i < 3; i += 1) await press(/^Savings/);
      await press('Next: Income');
      await press('Skip');
      await press('Rank Savings');
      expect(screen.getByText('Savings, board 1 of 1')).toBeTruthy();
      await press('Back');
      expect(question()).toBe(RESULT);
    });
  });

  describe("with the browser's Back and Forward", () => {
    it('goes back one step, as "Back" does, and says nothing about the last answer', async () => {
      const { store, announce, onclose } = await open();
      await press(/^Need/);
      await press(/^Want/);
      await press(/^Want/);
      expect(question()).toBe(RANK);

      await browser(-1);
      expect(itemName()).toBe('Phone');
      expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Phone' }));
      expect(button(/^Want/).getAttribute('aria-pressed')).toBe('true');
      expect(announce).toHaveBeenLastCalledWith('');
      await browser(-1);
      expect(itemName()).toBe('Water');
      // Both ways go through the same steps.
      await press('Back');
      expect(itemName()).toBe('Rent');
      expect(back()).toBeNull();
      expect(window.history.state).toBeNull();
      expect(Object.keys(store.setup?.categories ?? {})).toEqual(['r', 'w', 'p']);
      expect(onclose).not.toHaveBeenCalled();
    });

    it('goes forward again, but not after another answer', async () => {
      await open();
      await press(/^Need/);
      await press(/^Need/);
      await press('Back');
      await press('Back');
      await browser(1);
      expect(itemName()).toBe('Water');
      await browser(1);
      expect(itemName()).toBe('Phone');

      await browser(-2);
      expect(itemName()).toBe('Rent');
      await press(/^Want/);
      expect(itemName()).toBe('Water');
      await browser(1);
      expect(itemName()).toBe('Water');
    });

    it('goes back one step for a double tap on Back on the second step', async () => {
      await open();
      await press(/^Need/);
      const go = vi.spyOn(window.history, 'go');
      await fireEvent.click(button('Back'));
      await fireEvent.click(button('Back'));
      await wait();
      expect(itemName()).toBe('Rent');
      expect(go).toHaveBeenCalledOnce();
      go.mockRestore();
    });

    it('skips a card that YNAB no longer sends', async () => {
      const { resend } = await open();
      await press(/^Need/);
      await press(/^Need/);
      await resend([ITEMS[0], ITEMS[2]].filter((c) => c !== undefined));
      expect(itemName()).toBe('Phone');
      await browser(-1);
      expect(itemName()).toBe('Rent');
      // Forward stops before the missing card.
      const want = button(/^Want/);
      want.focus();
      await browser(1);
      expect(itemName()).toBe('Rent');
      expect(document.activeElement).toBe(want);
    });

    it('skips only the card that YNAB no longer sends', async () => {
      const items = [...ITEMS, withGoal('g', 'Gas')];
      const { resend } = await open('goals', undefined, items);
      for (let i = 0; i < 3; i += 1) await press(/^Need/);
      await resend(items.filter(({ id }) => id !== 'p'));
      expect(itemName()).toBe('Gas');
      await browser(-1);
      expect(itemName()).toBe('Water');
    });

    it('opens the card after the open one if YNAB no longer sends it after a step back', async () => {
      const { resend } = await open();
      await press(/^Need/);
      await press(/^Want/);
      await browser(-2);
      expect(itemName()).toBe('Rent');
      await resend(ITEMS.slice(1));
      expect(itemName()).toBe('Water');
      expect(back()).toBeNull();
    });

    it('keeps the step when no earlier step is left, and is then on the first step', async () => {
      const { resend } = await open();
      await press(/^Need/);
      await resend(ITEMS.slice(1));
      const want = button(/^Want/);
      want.focus();
      await browser(-1);
      expect(itemName()).toBe('Water');
      expect(document.activeElement).toBe(want);
      expect(window.history.state).toBeNull();
      await press(/^Need/);
      await press('Back');
      expect(itemName()).toBe('Water');
      expect(back()).toBeNull();
    });

    it('goes back over the cards of a run that is over', async () => {
      await open();
      for (let i = 0; i < 2 * ITEMS.length; i += 1) await press('Decide later');
      await press('Skip');
      await press('Sort 3 items');
      await press(/^Need/);
      expect(itemName()).toBe('Water');
      await browser(-1);
      expect(itemName()).toBe('Rent');
      await browser(-1);
      expect(question()).toBe(RESULT);
      await browser(-1);
      expect(question()).toBe(INCOME);
      await browser(-1);
      expect(question()).toBe(INCOME);
      expect(window.history.state).toBeNull();
    });

    // The history menu of a browser can go over many entries at one time.
    it('opens the first step that is left after a jump to the first entry', async () => {
      await open();
      for (let i = 0; i < 2 * ITEMS.length; i += 1) await press('Decide later');
      await press('Skip');
      await press('Sort 3 items');
      await press(/^Need/);
      expect(window.history.state).toEqual({ flow: 9 });
      await browser(-9);
      expect(question()).toBe(INCOME);
      expect(back()).toBeNull();
      await browser(1);
      expect(question()).toBe(RESULT);
      await browser(1);
      expect(itemName()).toBe('Rent');
      await press('Back');
      await press('Back');
      expect(question()).toBe(INCOME);
      expect(window.history.state).toBeNull();
    });

    // The browser keeps the entries of the flow that is closed, until the new one adds its own.
    it('keeps the step when Forward opens an entry of an earlier flow', async () => {
      await open();
      await press(/^Need/);
      await press(/^Need/);
      cleanup();
      await wait();
      await open();
      await browser(2);
      expect(itemName()).toBe('Rent');
      expect(window.history.state).toBeNull();
    });

    it('goes back over its entries when it goes away', async () => {
      await open();
      await press(/^Need/);
      await press(/^Need/);
      expect(window.history.state).toEqual({ flow: 2 });
      cleanup();
      await wait();
      expect(window.history.state).toBeNull();
    });

    // The browser's Back does not take the focus from the field, so the flow does it. jsdom does not
    // send `change` then: a browser does (tests/e2e/flow.spec.ts).
    it('shows a refused amount first, and drops it the next time', async () => {
      await open('goals', undefined, [FUND]);
      await press(/^Savings/);
      const field = screen.getByLabelText(/^Planning amount/);
      field.focus();
      await fireEvent.input(field, { target: { value: 'x' } });
      field.addEventListener('blur', () => void fireEvent.change(field), { once: true });
      await browser(-1);
      expect(question()).toBe(RANK);
      expect(document.activeElement).toBe(field);
      expect(screen.getByText('Enter an amount like 40 or 40.50.')).toBeTruthy();
      expect(window.history.state).toEqual({ flow: 1 });
      await browser(-1);
      expect(itemName()).toBe('Emergency fund');
    });

    it('goes back at once if the refused amount was on the screen before', async () => {
      await open('goals', undefined, [FUND]);
      await press(/^Savings/);
      await commitText(screen.getByLabelText(/^Planning amount/), 'x');
      expect(screen.getByText('Enter an amount like 40 or 40.50.')).toBeTruthy();
      await browser(-1);
      expect(itemName()).toBe('Emergency fund');
    });
  });

  it('shows a refused amount before the step goes away, and goes on with the next press', async () => {
    const { store, onclose } = await open('goals', undefined, [FUND]);
    await press(/^Savings/);
    for (const name of ['Next: Income', 'Back', 'Finish later']) {
      await fireEvent.pointerDown(button(name));
      const field = screen.getByLabelText(/^Planning amount/);
      await commitText(field, 'x');
      await press(name);
      expect(document.activeElement).toBe(field);
      expect(screen.getByText('Enter an amount like 40 or 40.50.')).toBeTruthy();
    }
    expect(onclose).not.toHaveBeenCalled();
    await press('Next: Income');
    expect(question()).toBe(INCOME);
    expect(store.setup?.categories.f).not.toHaveProperty('planningMonthly');
  });

  it('shows a refused amount of the income step before the step goes away', async () => {
    const { store } = await open('goals', undefined, [FUND]);
    await press(/^Excluded/);
    await press('Add income source');
    await fireEvent.pointerDown(button('Show my split'));
    const pay = screen.getByRole('textbox', { name: /^Net pay/ });
    await commitText(pay, 'x');
    await press('Show my split');
    expect(question()).toBe(INCOME);
    expect(document.activeElement).toBe(pay);
    await press('Show my split');
    expect(question()).toBe(RESULT);
    expect(store.setup?.incomeSources).toMatchObject([{ netPerPaycheck: 0 }]);
  });

  it('uses the weights and the target shares of the setup', async () => {
    await open('goals', (store) => {
      store.updateSetup((s) => ({
        ...withIncome(s),
        weights: { ...s.weights, B: 0 },
        shares: { need: 60, want: 20, savings: 20 },
      }));
    });
    for (let at = 0; at < 3; at += 1) await press(/^Need/);
    // A weight of 0 means that suggestions cannot change the item.
    expect(screen.getByText('0 of 3 can change.')).toBeTruthy();
    await press('Next: Your split');
    expect(screen.getByRole('listitem', { name: 'Needs' }).textContent).toContain('target 60%');
  });

  it('closes with Finish later and keeps the answers', async () => {
    const { store, onclose } = await open();
    await press(/^Need/);
    await press('Finish later');
    expect(onclose).toHaveBeenCalledOnce();
    expect(store.setup?.categories).toMatchObject({ r: { tag: 'need' } });
  });

  it.each([
    ['Sort items', 'Item 1 of 1', 0],
    ['Rank items', 'Needs, board 1 of 1', 1],
    ['Income', 'Income', 2],
    ['Result', 'Result', 3],
  ])('is a region "%s" with the position "%s" in it', async (name, position, steps) => {
    await open('goals', undefined, ITEMS.slice(0, 1));
    for (const next of [/^Need/, /^Next/, 'Skip'].slice(0, steps)) await press(next);
    expect(within(screen.getByRole('region', { name })).getByText(position)).toBeTruthy();
  });
});
