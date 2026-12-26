import { cleanup, fireEvent, render, screen, within } from '@testing-library/svelte';
import { tick } from 'svelte';
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import {
  category,
  deferred,
  FailingStorage,
  FakeStorage,
  unread,
} from '../lib/state/test-fixtures';
import type { Result } from '../lib/result';
import type { YnabError } from '../lib/ynab/client';
import type { YnabCategory } from '../lib/ynab/schemas';
import { commitText, isInert, storeRig, stubViewport, type StoreRig } from './test-fixtures';
import Workspace from './Workspace.svelte';
import { createAppStore } from '../lib/state/app.svelte';
import { clearFlowHistory } from '../lib/state/flow-history';
import { loadPreview } from '../lib/setup/storage';
import { milli } from '../lib/money';
import { DEFAULT_CATEGORY_SETUP, withCategory } from '../lib/domain/categorize';
import type { CategorySetup } from '../lib/domain/types';

afterEach(async () => {
  cleanup();
  vi.unstubAllGlobals();
  try {
    await onFirstEntry();
  } finally {
    window.history.replaceState(null, '', '/');
  }
});

/** Waits until the browser went back over the entries of the flow. */
async function onFirstEntry(): Promise<void> {
  await vi.waitFor(() => {
    expect(window.history.state ?? null).toBeNull();
  });
}

async function ready(planNames?: string[], storage?: FakeStorage): Promise<StoreRig> {
  const rig = storeRig(planNames, storage);
  rig.ynab.categories.set('p1', { ok: true, value: [category('c1'), category('c2')] });
  await rig.store.start('');
  if (rig.store.planId === null) await rig.store.choosePlan('p1');
  return rig;
}

function panel(name: string): HTMLElement {
  return screen.getByRole('region', { name });
}

/** The button of an item on a board or in the Excluded row. */
function item(name: string | RegExp): HTMLElement {
  return screen.getByRole('button', { name });
}

/** The item's name in the item panel, which takes the focus when the panel opens. */
function itemName(name: string): HTMLElement {
  return within(panel(name)).getByRole('heading', { name });
}

/** Waits until the question takes presses: it ignores its buttons for a moment after it opens. */
async function questionReady(name: string): Promise<void> {
  const question = await screen.findByRole('group', { name });
  await vi.waitFor(() => {
    expect(within(question).getByRole('button', { name: 'Stay' }).ariaDisabled).toBe('false');
  });
}

/** A storage that does not save the setup. It hides the warnings that the app logs. */
function fullStorage(): FailingStorage {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  onTestFinished(() => {
    warn.mockRestore();
  });
  return new FailingStorage((key, op) => op === 'set' && key.startsWith('bb:setup:'));
}

/** Waits until the open card takes input: it ignores all input for a moment after it opens. */
async function cardReady(): Promise<void> {
  await vi.waitFor(() => {
    expect(item('Decide later').getAttribute('aria-disabled')).toBe('false');
  });
}

/** Opens the sort cards with one of the "Sort" buttons. */
async function openCards(name: string | RegExp): Promise<void> {
  await fireEvent.click(item(name));
  await cardReady();
}

/** Leaves the flow, for example the one that opens by itself while no item is sorted. */
async function finishLater(): Promise<void> {
  await fireEvent.click(item('Finish later'));
}

/** Chooses an answer on the open card, for example `Need`. */
async function answer(name: string): Promise<void> {
  await fireEvent.click(screen.getByRole('button', { name: new RegExp(`^${name} `) }));
}

describe('Workspace', () => {
  it('names the open plan and how many categories it has', async () => {
    stubViewport(true);
    const { store } = await ready();
    render(Workspace, { store });
    expect(screen.getByRole('heading', { level: 2, name: 'Household' })).toBeTruthy();
    expect(screen.getByText('2 categories loaded')).toBeTruthy();
  });

  it('names the categories YNAB sent malformed', async () => {
    stubViewport(true);
    const rig = storeRig();
    rig.ynab.categories.set('p1', { ok: true, value: [category('c1')] });
    rig.ynab.skipped.set('p1', [unread('g', 'Groceries')]);
    await rig.store.start('');
    if (rig.store.planId === null) await rig.store.choosePlan('p1');
    render(Workspace, { store: rig.store });

    const text =
      '1 category from YNAB could not be read and is left out of the totals: Groceries (goal_type).';
    const matches = screen.getAllByText(text);
    const shown = matches.find((element) => element.classList.contains('banner'));
    const announced = matches.find((element) => element.getAttribute('role') === 'status');
    expect(matches).toHaveLength(2);
    expect(shown?.getAttribute('aria-hidden')).toBe('true');
    expect(announced).toBeDefined();
  });

  it('announces skipped categories in a status region that was already on the page', async () => {
    stubViewport(true);
    const { store, ynab } = await ready();
    render(Workspace, { store });
    const regions = new Set(document.querySelectorAll('[role="status"]'));

    ynab.skipped.set('p1', [unread('g', 'Groceries')]);
    await store.reload();
    const notice = (await screen.findAllByText(/Groceries \(goal_type\)/)).find(
      (element) => element.getAttribute('role') === 'status',
    );
    const region = notice?.closest('[role="status"]') ?? null;
    if (region === null) throw new Error('the notice is not in a status region');
    expect(regions.has(region)).toBe(true);
  });

  it('shows no skipped-category notice when every category was read', async () => {
    stubViewport(true);
    const { store } = await ready();
    render(Workspace, { store });
    expect(screen.queryByText(/could not be read and (is|are) left out/)).toBeNull();
  });

  describe('on a phone', () => {
    it('shows one group at a time behind Needs, Wants and Savings tabs', async () => {
      stubViewport(false);
      const { store } = await ready();
      render(Workspace, { store });

      const tabs = within(screen.getByRole('tablist', { name: 'Groups' })).getAllByRole('tab');
      expect(tabs.map((t) => t.textContent.trim())).toEqual(['Needs', 'Wants', 'Savings']);
      expect(tabs.map((t) => t.getAttribute('aria-selected'))).toEqual(['true', 'false', 'false']);
      expect(screen.getByRole('tabpanel').getAttribute('aria-labelledby')).toBe(tabs[0]?.id);
      expect(screen.getAllByRole('tabpanel', { hidden: true })).toHaveLength(3);
    });

    it('moves between tabs with the arrow, Home and End keys', async () => {
      stubViewport(false);
      const { store } = await ready();
      render(Workspace, { store });
      const tab = (name: string) => screen.getByRole('tab', { name });

      await fireEvent.keyDown(tab('Needs'), { key: 'ArrowRight' });
      expect(tab('Wants').getAttribute('aria-selected')).toBe('true');
      expect(document.activeElement).toBe(tab('Wants'));
      await fireEvent.keyDown(tab('Wants'), { key: 'End' });
      expect(document.activeElement).toBe(tab('Savings'));
      await fireEvent.keyDown(tab('Savings'), { key: 'ArrowRight' });
      expect(document.activeElement).toBe(tab('Needs'));
      await fireEvent.keyDown(tab('Needs'), { key: 'ArrowLeft' });
      expect(document.activeElement).toBe(tab('Savings'));
      await fireEvent.keyDown(tab('Savings'), { key: 'Home' });
      expect(document.activeElement).toBe(tab('Needs'));
      expect(tab('Needs').tabIndex).toBe(0);
      expect(tab('Savings').tabIndex).toBe(-1);
    });

    it('selects a tab on click', async () => {
      stubViewport(false);
      const { store } = await ready();
      render(Workspace, { store });
      await fireEvent.click(screen.getByRole('tab', { name: 'Savings' }));
      expect(screen.getByRole('tabpanel').getAttribute('aria-labelledby')).toBe(
        screen.getByRole('tab', { name: 'Savings' }).id,
      );
    });
  });

  it('shows all three groups and the changes panel side by side on a wide screen', async () => {
    stubViewport(true);
    const { store } = await ready();
    render(Workspace, { store });
    expect(screen.queryByRole('tablist')).toBeNull();
    for (const name of ['Needs', 'Wants', 'Savings', 'Changes', 'Summary']) {
      expect(panel(name)).toBeTruthy();
    }
  });

  it('offers to switch plans only when there is more than one', async () => {
    stubViewport(true);
    const one = await ready();
    const { unmount } = render(Workspace, { store: one.store });
    expect(screen.queryByRole('button', { name: 'Switch plan' })).toBeNull();
    unmount();

    const two = await ready(['Household', 'Side job']);
    render(Workspace, { store: two.store });
    await fireEvent.click(screen.getByRole('button', { name: 'Switch plan' }));
    expect(two.store.phase).toBe('choosing-plan');
  });

  it('keeps the plan on screen and offers to reconnect when the connection expired', async () => {
    stubViewport(true);
    const { store, ynab, beginLogin } = await ready();
    ynab.categories.set('p1', { ok: false, error: { kind: 'unauthorized' } });
    await store.reload();
    render(Workspace, { store });

    expect(screen.getByRole('heading', { name: 'Household' })).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toContain('connection to YNAB has expired');
    await fireEvent.click(screen.getByRole('button', { name: 'Reconnect YNAB' }));
    expect(beginLogin).toHaveBeenCalledOnce();
  });

  it('says it is loading while the categories load', async () => {
    stubViewport(true);
    const { store } = await ready();
    const reloading = store.reload();
    render(Workspace, { store });
    expect(within(panel('Summary')).getByRole('status').textContent).toContain(
      'Loading categories',
    );
    await reloading;
  });

  it('warns before replacing saved data it could not read', async () => {
    stubViewport(true);
    const rig = storeRig();
    rig.storage.setItem('bb:setup:p1', '{not json');
    await rig.store.start('');
    render(Workspace, { store: rig.store });

    expect(screen.getByRole('alert').textContent).toContain('could not be read');
    await fireEvent.click(screen.getByRole('button', { name: 'Replace saved data' }));
    expect(rig.store.loadProblems).toEqual({ setup: null, preview: null });
    expect(screen.queryByRole('button', { name: 'Replace saved data' })).toBeNull();
  });

  it('says when a change is not saved because the saved data could not be read', async () => {
    stubViewport(true);
    const rig = storeRig();
    rig.storage.setItem('bb:setup:p1', '{not json');
    await rig.store.start('');
    render(Workspace, { store: rig.store });
    const text =
      'Your setup changes are not saved. To keep them, choose “Replace saved data” at the top of the page.';
    // Nothing to lose yet: the message about the saved data shows alone.
    expect(screen.queryByText(text)).toBeNull();

    rig.store.updateSetup((s) => ({ ...s, roundingUnit: 10_000 }));
    await tick();
    expect(screen.getByText(text).closest('[role="alert"]')).not.toBeNull();

    await fireEvent.click(item('Replace saved data'));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('says when a change could not be saved on this device', async () => {
    stubViewport(true);
    const full = new FailingStorage((key, op) => op === 'set' && key.startsWith('bb:preview:'));
    const { store } = await ready(undefined, full);
    render(Workspace, { store });
    expect(screen.queryByRole('alert')).toBeNull();
    store.updatePreview((p) => ({ ...p, amounts: { c1: 1 } }));
    await vi.waitFor(() => {
      expect(screen.getByRole('alert').textContent).toContain(
        'Your latest preview change could not be saved on this device.',
      );
    });
  });

  it('keeps the plan on screen with Try again and Switch plan when loading it fails', async () => {
    stubViewport(true);
    const { store, ynab } = await ready(['Household', 'Side job']);
    ynab.categories.set('p1', { ok: false, error: { kind: 'http', status: 500 } });
    await store.reload();
    render(Workspace, { store });

    expect(screen.getByRole('alert').textContent).toContain('status 500');
    expect(screen.getByRole('button', { name: 'Switch plan' })).toBeTruthy();
    ynab.categories.set('p1', { ok: true, value: [category('c9')] });
    await fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await vi.waitFor(() => {
      expect(screen.getByText('1 categories loaded')).toBeTruthy();
    });
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('shows a storage error without Try again', async () => {
    stubViewport(true);
    const { store, beginLogin } = await ready();
    beginLogin.mockImplementation(() => {
      throw new DOMException('blocked', 'SecurityError');
    });
    store.connect();
    render(Workspace, { store });
    expect(screen.getByRole('alert').textContent).toContain('would not let Budget Balancer');
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
  });

  it('disables Reconnect when the build has no client ID', async () => {
    stubViewport(true);
    const rig = storeRig();
    const store = createAppStore({
      storage: rig.storage,
      session: rig.session,
      client: rig.ynab.client,
      now: () => Date.now(),
      beginLogin: null,
    });
    rig.ynab.categories.set('p1', { ok: false, error: { kind: 'unauthorized' } });
    await store.start('');
    render(Workspace, { store });
    expect(screen.getByRole('button', { name: 'Reconnect YNAB' })).toHaveProperty('disabled', true);
  });

  describe('leaving with changes that are not saved', () => {
    /** Two plans, with a change to the open one that the browser did not save. */
    async function withChange(expired = false): Promise<StoreRig> {
      stubViewport(true);
      const full = fullStorage();
      const rig = await ready(['Household', 'Side job'], full);
      if (expired) {
        rig.ynab.categories.set('p1', { ok: false, error: { kind: 'unauthorized' } });
        await rig.store.reload();
      }
      render(Workspace, { store: rig.store });
      rig.store.updateSetup((s) => ({ ...s, roundingUnit: 10_000 }));
      await tick();
      return rig;
    }

    it('asks before it switches the plan, and stays with the change', async () => {
      const { store } = await withChange();
      await fireEvent.click(item('Switch plan'));
      await questionReady('Switch plan and lose your changes?');
      expect(store.phase).toBe('ready');
      expect(document.activeElement).toBe(item('Stay'));

      await fireEvent.click(item('Stay'));
      await tick();
      expect(item('Switch plan')).toBe(document.activeElement);
      expect(screen.queryByRole('button', { name: 'Stay' })).toBeNull();
      expect(store.phase).toBe('ready');
      expect(store.setup?.roundingUnit).toBe(10_000);
    });

    it('switches the plan after the user confirms', async () => {
      const { store } = await withChange();
      await fireEvent.click(item('Switch plan'));
      await questionReady('Switch plan and lose your changes?');
      await fireEvent.click(item('Switch and lose changes'));
      expect(store.phase).toBe('choosing-plan');
    });

    it('puts the focus on "Stay" again when the user presses "Switch plan" again', async () => {
      await withChange();
      await fireEvent.click(item('Switch plan'));
      await questionReady('Switch plan and lose your changes?');
      item('Switch plan').focus();
      await fireEvent.click(item('Switch plan'));
      await tick();
      expect(document.activeElement).toBe(item('Stay'));
      // The page can scroll again, so the question ignores its buttons again.
      expect(item('Stay').ariaDisabled).toBe('true');
    });

    it('says what is lost: a change that was refused and a change that waits', async () => {
      stubViewport(true);
      const full = fullStorage();
      full.items.set('bb:preview:p1', '{not json');
      const { store } = await ready(['Household', 'Side job'], full);
      render(Workspace, { store });
      store.updateSetup((s) => ({ ...s, roundingUnit: 10_000 }));
      store.updatePreview((p) => ({ ...p, done: ['c1'] }));
      await tick();
      await fireEvent.click(item('Switch plan'));
      await questionReady('Switch plan and lose your changes?');
      expect(screen.getByText(/^Your setup and preview changes are not saved/)).toBeTruthy();
    });

    it('asks before it reconnects, and stays with the change', async () => {
      const { store, beginLogin } = await withChange(true);
      await fireEvent.click(item('Reconnect YNAB'));
      await questionReady('Reconnect and lose your changes?');
      expect(document.activeElement).toBe(item('Stay'));

      await fireEvent.click(item('Stay'));
      await tick();
      expect(document.activeElement).toBe(item('Reconnect YNAB'));
      expect(beginLogin).not.toHaveBeenCalled();
      expect(store.setup?.roundingUnit).toBe(10_000);
    });

    it('reconnects after the user confirms', async () => {
      const { beginLogin } = await withChange(true);
      await fireEvent.click(item('Reconnect YNAB'));
      await questionReady('Reconnect and lose your changes?');
      await fireEvent.click(item('Reconnect and lose changes'));
      expect(beginLogin).toHaveBeenCalledOnce();
    });

    it('does not move "Reconnect YNAB" when it asks', async () => {
      // The question would come under the finger, where a second tap could confirm it.
      await withChange(true);
      await fireEvent.click(item('Reconnect YNAB'));
      await questionReady('Reconnect and lose your changes?');
      const order = item('Reconnect YNAB').compareDocumentPosition(item('Stay'));
      expect(order & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(0);
    });
  });

  describe('categorizing', () => {
    /**
     * A plan with a $500/month Rent goal, a Coffee category with no goal, and $1,000 income. Items
     * are untagged unless `categories` gives them settings, which are added to the defaults.
     */
    async function categorized(
      categories: Record<string, Partial<CategorySetup>> = {},
    ): Promise<StoreRig> {
      const rig = storeRig();
      rig.ynab.categories.set('p1', {
        ok: true,
        value: [
          {
            ...category('rent', 'Rent'),
            goal_type: 'MF',
            goal_target: milli(500_000),
            goal_cadence: 1,
          },
          category('coffee', 'Coffee'),
        ],
      });
      await rig.store.start('');
      rig.store.updateSetup((s) => ({
        ...s,
        categories: Object.fromEntries(
          Object.entries(categories).map(([id, saved]) => [
            id,
            { ...DEFAULT_CATEGORY_SETUP, ...saved },
          ]),
        ),
        incomeSources: [
          {
            id: 's1',
            name: 'Pay',
            netPerPaycheck: milli(1_000_000),
            paychecksPerYear: 12,
            smoothingSetAsidePerPaycheck: milli(0),
            retirementPerPaycheck: milli(0),
          },
        ],
      }));
      return rig;
    }

    /** Sorts Rent, the only item with a goal, on its card, and leaves the flow at the next step. */
    async function sortRent(name: string): Promise<void> {
      await cardReady();
      await answer(name);
      await finishLater();
    }

    it('moves a sorted item to its board and updates the summary', async () => {
      stubViewport(true);
      const { store, storage } = await categorized();
      render(Workspace, { store });
      await finishLater();

      expect(item('Sort 1 item')).toBeTruthy();
      expect(panel('Summary').textContent).toContain('Untagged: $500.00/month');

      await openCards('Sort 1 item');
      await sortRent('Need');

      const tray = within(panel('Needs')).getByRole('list', { name: 'To rank (1)' });
      expect(within(tray).getByRole('button', { name: 'Rent' })).toBeTruthy();
      expect(screen.queryByRole('button', { name: 'Sort 1 item' })).toBeNull();
      const needs = within(panel('Summary')).getByRole('listitem', { name: 'Needs' });
      expect(needs.textContent).toContain('50.0%');
      expect(screen.getByText('Rent moved to Needs.').getAttribute('aria-live')).toBe('polite');
      expect(storage.getItem('bb:setup:p1')).toContain('"tag":"need"');
    });

    it('opens the main screen from the result, with the focus on the plan name', async () => {
      stubViewport(false);
      const { store } = await categorized();
      render(Workspace, { store });
      await cardReady();
      await answer('Excluded');
      // The split of the main screen, with its income.
      const needs = within(panel('Result')).getByRole('listitem', { name: 'Needs' });
      expect(needs.textContent).toContain('target 50% ($500.00)');
      await fireEvent.click(item('Open main screen'));
      await vi.waitFor(() => {
        expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Household' }));
      });
      expect(screen.queryByRole('region', { name: 'Result' })).toBeNull();
      expect(panel('Summary')).toBeTruthy();
    });

    it('counts the items that can change with the saved tier weights', async () => {
      stubViewport(true);
      const { store } = await categorized({ rent: { tag: 'need', tier: 'A' } });
      render(Workspace, { store });
      expect(within(panel('Needs')).getByText('1 of 1 can change.')).toBeTruthy();
      store.updateSetup((s) => ({ ...s, weights: { ...s.weights, A: 0 } }));
      await tick();
      expect(within(panel('Needs')).getByText('0 of 1 can change.')).toBeTruthy();
    });

    it('lists excluded items as buttons that open the panel', async () => {
      stubViewport(true);
      const { store } = await categorized();
      render(Workspace, { store });
      await sortRent('Excluded');
      expect(panel('Summary').textContent).toContain('Excluded: $500.00/month');
      expect(screen.getByText('Rent moved to Excluded.')).toBeTruthy();
      expect(panel('Excluded').contains(item('Rent'))).toBe(true);

      await fireEvent.click(item('Rent'));
      expect(within(panel('Rent')).getByRole('button', { name: 'Move to…' })).toBeTruthy();
      expect(item('Rent').getAttribute('aria-current')).toBe('true');
    });

    it('opens the item panel with the focus on the item name, and Close moves it back to the item', async () => {
      stubViewport(true);
      const { store } = await categorized({ rent: { tag: 'need' } });
      render(Workspace, { store });
      await fireEvent.click(item('Rent'));
      await vi.waitFor(() => {
        expect(document.activeElement).toBe(itemName('Rent'));
      });

      // The same item again: the panel is open already, and the focus still goes to it.
      item('Rent').focus();
      await fireEvent.click(item('Rent'));
      await vi.waitFor(() => {
        expect(document.activeElement).toBe(itemName('Rent'));
      });

      await fireEvent.click(screen.getByRole('button', { name: 'Close' }));
      await vi.waitFor(() => {
        expect(document.activeElement).toBe(item('Rent'));
      });
      expect(screen.queryByRole('region', { name: 'Rent' })).toBeNull();
      expect(item('Rent').getAttribute('aria-current')).toBeNull();
    });

    it('on a phone, Close opens the tab of the item again when another tab is open', async () => {
      stubViewport(false);
      const { store } = await categorized({ rent: { tag: 'need' } });
      render(Workspace, { store });
      await fireEvent.click(item('Rent'));
      await fireEvent.click(screen.getByRole('tab', { name: 'Wants' }));
      await fireEvent.click(screen.getByRole('button', { name: 'Close' }));
      await vi.waitFor(() => {
        expect(document.activeElement).toBe(item('Rent'));
      });
      expect(screen.getByRole('tab', { name: 'Needs' }).getAttribute('aria-selected')).toBe('true');
    });

    it('closes "Move to…" when another item is selected', async () => {
      stubViewport(true);
      const { store } = await categorized({ rent: { tag: 'need' }, coffee: { tag: 'need' } });
      render(Workspace, { store });
      await fireEvent.click(item('Rent'));
      await fireEvent.click(screen.getByRole('button', { name: 'Move to…' }));
      await fireEvent.click(item('Coffee'));
      expect(within(panel('Coffee')).getByRole('button', { name: 'Move to…' })).toBeTruthy();
      expect(screen.queryByRole('group', { name: /^Move/ })).toBeNull();
    });

    it('moves an item to another group: opens that tab on a phone, keeps the panel and says so', async () => {
      stubViewport(false);
      const { store } = await categorized({ rent: { tag: 'need', tier: 'S' } });
      render(Workspace, { store });
      await fireEvent.click(item('Rent'));
      await fireEvent.click(screen.getByRole('button', { name: 'Move to…' }));
      await fireEvent.click(
        within(screen.getByRole('group', { name: 'Move Rent to' })).getByRole('button', {
          name: 'Wants',
        }),
      );

      expect(screen.getByText('Rent moved to Wants.').getAttribute('aria-live')).toBe('polite');
      expect(screen.getByRole('tab', { name: 'Wants' }).getAttribute('aria-selected')).toBe('true');
      const tray = screen.getByRole('list', { name: 'To rank (1)' });
      expect(tray.contains(item('Rent'))).toBe(true);
      expect(document.activeElement).toBe(itemName('Rent'));
      expect(store.setup?.categories.rent).toEqual({
        tag: 'want',
        tier: 'B',
        unranked: true,
        locked: false,
        minimumPerPeriod: 0,
      });
    });

    it('says when an item is placed or locked, and saves tier, lock and minimum', async () => {
      stubViewport(false);
      const { store } = await categorized({ rent: { tag: 'need', unranked: true } });
      render(Workspace, { store });
      await fireEvent.click(item('Rent'));

      await fireEvent.click(screen.getByRole('button', { name: 'Tier A for Rent' }));
      expect(screen.getByText('Rent placed in A.').getAttribute('aria-live')).toBe('polite');
      const lane = (name: string) => screen.getByRole('list', { name });
      expect(lane('Tier A').contains(item('Rent'))).toBe(true);

      await fireEvent.click(screen.getByRole('button', { name: 'Lock Rent' }));
      expect(screen.getByText('Rent locked.')).toBeTruthy();
      expect(lane('Locked').contains(item('Rent'))).toBe(true);

      await commitText(
        screen.getByRole('textbox', { name: 'Minimum for Rent (dollars per month)' }),
        '400',
      );
      expect(store.setup?.categories.rent).toEqual({
        tag: 'need',
        tier: 'A',
        locked: true,
        minimumPerPeriod: 400_000,
      });
    });

    it('closes the panel when a reload no longer has the item, and keeps it closed', async () => {
      stubViewport(true);
      const { store, ynab } = await categorized({ rent: { tag: 'need' } });
      render(Workspace, { store });
      await fireEvent.click(item('Rent'));
      expect(panel('Rent')).toBeTruthy();

      const all = store.categories;
      ynab.categories.set('p1', { ok: true, value: all.filter((c) => c.id !== 'rent') });
      await store.reload();
      await tick();
      expect(screen.queryByRole('region', { name: 'Rent' })).toBeNull();

      ynab.categories.set('p1', { ok: true, value: [...all] });
      await store.reload();
      await tick();
      expect(item('Rent')).toBeTruthy();
      expect(screen.queryByRole('region', { name: 'Rent' })).toBeNull();
    });

    it('closes the panel when an imported setup no longer has the item sorted', async () => {
      stubViewport(true);
      const { store } = await categorized({ rent: { tag: 'need' } });
      render(Workspace, { store });
      await fireEvent.click(item('Rent'));
      store.updateSetup((s) => ({ ...s, categories: {} }));
      await tick();
      expect(screen.queryByRole('region', { name: 'Rent' })).toBeNull();
    });

    it('counts a planning amount entered for a goal with no monthly rate', async () => {
      stubViewport(true);
      const rig = storeRig();
      rig.ynab.categories.set('p1', {
        ok: true,
        value: [{ ...category('fund', 'Fund'), goal_type: 'TB', goal_target: milli(9_000_000) }],
      });
      await rig.store.start('');
      rig.store.updateSetup((s) => withCategory(s, 'fund', { tag: 'savings' }));
      render(Workspace, { store: rig.store });
      await commitText(
        within(panel('Savings')).getByRole('textbox', {
          name: 'Planning amount for Fund (dollars per month)',
        }),
        '120',
      );
      expect(rig.store.setup?.categories.fund?.planningMonthly).toBe(120_000);
      const savings = within(panel('Summary')).getByRole('listitem', { name: 'Savings' });
      expect(savings.textContent).toContain('$120.00/month');
    });

    it('shows a notice instead of failing when goal totals are too large to add up', async () => {
      stubViewport(true);
      const rig = storeRig();
      rig.ynab.categories.set('p1', {
        ok: true,
        value: [
          {
            ...category('huge', 'Huge'),
            goal_type: 'NEED',
            goal_target: milli(Number.MAX_SAFE_INTEGER - 1),
            goal_cadence: 2,
          },
        ],
      });
      await rig.store.start('');
      render(Workspace, { store: rig.store });
      await finishLater();
      expect(panel('Summary').textContent).toContain('too large to add up');
      await openCards('Sort 1 item');
      expect(screen.getByRole('heading', { name: 'Huge' })).toBeTruthy();
      expect(screen.getByText('too large per month')).toBeTruthy();
    });

    it('asks for income while there is none (Review Focus 2)', async () => {
      stubViewport(true);
      const { store } = await ready();
      render(Workspace, { store });
      expect(panel('Summary').textContent).toContain('Enter your income');
    });
  });

  describe('sorting', () => {
    const withGoal = (id: string, name: string): YnabCategory => ({
      ...category(id, name),
      goal_type: 'MF',
      goal_target: milli(50_000),
      goal_cadence: 1,
    });
    const ITEMS = [withGoal('r', 'Rent'), category('c', 'Coffee'), withGoal('w', 'Water')];

    /** A plan with two items with a goal and one with none, open and not on screen yet. */
    async function unsorted(storage?: FakeStorage): Promise<StoreRig> {
      const rig = storeRig(['Household', 'Side job'], storage);
      rig.ynab.categories.set('p1', { ok: true, value: ITEMS });
      await rig.store.start('');
      await rig.store.choosePlan('p1');
      return rig;
    }

    /** The main screen of that plan. */
    async function sortable(storage?: FakeStorage): Promise<StoreRig> {
      const rig = await unsorted(storage);
      render(Workspace, { store: rig.store });
      await finishLater();
      return rig;
    }

    const cards = () => screen.queryByRole('region', { name: 'Sort items' });
    const itemOnCard = () => within(panel('Sort items')).getByRole('heading').textContent;

    /** Whether `first` comes before the open card in the page. */
    function isAboveCard(first: HTMLElement): boolean {
      const position = first.compareDocumentPosition(panel('Sort items'));
      return (position & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
    }

    it('offers "Sort 2 items" and "Sort 1 item with no goal" once the categories have loaded', async () => {
      stubViewport(true);
      const rig = storeRig();
      const reply = deferred<Result<YnabCategory[], YnabError>>();
      rig.ynab.categories.set('p1', reply.promise);
      const starting = rig.store.start('');
      await vi.waitFor(() => {
        expect(rig.store.phase).toBe('loading');
      });
      render(Workspace, { store: rig.store });
      expect(screen.queryByRole('button', { name: /^Sort/ })).toBeNull();
      reply.resolve({ ok: true, value: ITEMS });
      await starting;
      // The flow opens by itself, as soon as there is an item to sort.
      await vi.waitFor(finishLater);
      expect(item('Sort 2 items').classList.contains('primary')).toBe(true);
      expect(item('Sort 1 item with no goal').classList.contains('primary')).toBe(false);
    });

    it('shows neither button when every item is sorted', async () => {
      stubViewport(true);
      const { store } = await sortable();
      for (const { id } of ITEMS) {
        store.updateSetup((s) => withCategory(s, id, { tag: 'excluded' }));
      }
      await tick();
      expect(screen.queryByRole('button', { name: /^Sort/ })).toBeNull();
    });

    it('goes through the items with a goal, or the items with none', async () => {
      stubViewport(true);
      await sortable();
      await openCards('Sort 2 items');
      expect(itemOnCard()).toBe('Rent');
      expect(screen.getByText('Item 1 of 2')).toBeTruthy();
      await fireEvent.click(item('Finish later'));

      await openCards('Sort 1 item with no goal');
      expect(itemOnCard()).toBe('Coffee');
      expect(screen.getByText('Item 1 of 1')).toBeTruthy();
    });

    it('shows a card in place of the main screen, below the plan name', async () => {
      stubViewport(false);
      await sortable();
      await openCards('Sort 2 items');
      for (const name of ['Summary', 'Income', 'Setup', 'Changes']) {
        expect(screen.queryByRole('region', { name })).toBeNull();
      }
      expect(screen.queryByRole('tablist')).toBeNull();
      expect(isAboveCard(screen.getByRole('heading', { name: 'Household' }))).toBe(true);
      expect(item('Switch plan')).toBeTruthy();
      // The padding for the pinned summary, which is not on screen now.
      expect(document.documentElement.style.scrollPaddingTop).toBe('');
    });

    it('opens the main screen with Finish later, and says the last answer there', async () => {
      stubViewport(true);
      const { store } = await sortable();
      await openCards('Sort 2 items');
      await answer('Need');
      const said = screen.getByText('Rent moved to Needs.');
      expect(said.getAttribute('aria-live')).toBe('polite');
      await fireEvent.click(item('Finish later'));

      expect(cards()).toBeNull();
      await vi.waitFor(() => {
        expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Household' }));
      });
      expect(said.isConnected).toBe(true);
      expect(store.setup?.categories.r).toMatchObject({ tag: 'need' });
      expect(item('Sort 1 item')).toBeTruthy();
    });

    it('keeps the reconnect message above the step', async () => {
      stubViewport(true);
      const { store, ynab } = await sortable();
      await openCards('Sort 2 items');
      ynab.categories.set('p1', { ok: false, error: { kind: 'unauthorized' } });
      await store.reload();
      await tick();
      expect(isAboveCard(item('Reconnect YNAB'))).toBe(true);
      await answer('Need');
      expect(itemOnCard()).toBe('Water');
      expect(store.setup?.categories.r).toMatchObject({ tag: 'need' });
    });

    // Review Focus 3 of the build plan.
    it('shows an answer that could not be saved, with the message above the step', async () => {
      stubViewport(true);
      const full = new FailingStorage((key, op) => op === 'set' && key.startsWith('bb:setup:'));
      await sortable(full);
      await openCards('Sort 2 items');
      await answer('Need');
      expect(isAboveCard(screen.getByRole('alert'))).toBe(true);
      expect(screen.getByRole('alert').textContent).toContain(
        'Your latest setup change could not be saved on this device.',
      );
      expect(itemOnCard()).toBe('Water');

      await fireEvent.click(item('Back'));
      await vi.waitFor(() => {
        expect(itemOnCard()).toBe('Rent');
      });
      expect(screen.getByRole('button', { pressed: true }).textContent).toContain('Your answer');
    });

    it('closes the item panel, but not while the panel has a refused amount to show', async () => {
      stubViewport(true);
      const { store } = await sortable();
      store.updateSetup((s) => withCategory(s, 'r', { tag: 'need' }));
      await tick();
      await fireEvent.click(item('Rent'));
      const minimum = screen.getByRole('textbox', { name: /^Minimum for Rent/ });
      await commitText(minimum, 'abc');

      await fireEvent.click(item('Sort 1 item'));
      expect(cards()).toBeNull();
      expect(document.activeElement).toBe(minimum);

      await openCards('Sort 1 item');
      await fireEvent.click(item('Finish later'));
      expect(item('Rent')).toBeTruthy();
      expect(screen.queryByRole('region', { name: 'Rent' })).toBeNull();
    });

    it('shows a refused amount before "Switch plan" drops it', async () => {
      stubViewport(true);
      const { store } = await sortable();
      store.updateSetup((s) => withCategory(s, 'r', { tag: 'need' }));
      await tick();
      await fireEvent.click(item('Rent'));
      const minimum = screen.getByRole('textbox', { name: /^Minimum for Rent/ });
      await commitText(minimum, 'abc');
      await fireEvent.click(item('Switch plan'));
      expect(document.activeElement).toBe(minimum);
      expect(store.phase).toBe('ready');
      await fireEvent.click(item('Switch plan'));
      expect(store.phase).toBe('choosing-plan');
    });

    it('shows a refused amount before "Switch and lose changes" drops it', async () => {
      stubViewport(true);
      const { store } = await sortable(fullStorage());
      store.updateSetup((s) => withCategory(s, 'r', { tag: 'need' }));
      await tick();
      await fireEvent.click(item('Rent'));
      await fireEvent.click(item('Switch plan'));
      await questionReady('Switch plan and lose your changes?');
      const minimum = screen.getByRole('textbox', { name: /^Minimum for Rent/ });
      await commitText(minimum, 'abc');

      await fireEvent.click(item('Switch and lose changes'));
      expect(document.activeElement).toBe(minimum);
      expect(store.phase).toBe('ready');
      await fireEvent.click(item('Switch and lose changes'));
      expect(store.phase).toBe('choosing-plan');
    });

    it('shows a refused amount in the flow before "Switch plan" drops it', async () => {
      stubViewport(true);
      const { store } = await sortable();
      for (const id of ['r', 'w']) {
        store.updateSetup((s) => withCategory(s, id, { tag: 'excluded' }));
      }
      await tick();
      await openCards(/with no goal$/);
      while (cards() !== null) {
        await cardReady();
        await answer('Excluded');
      }
      await fireEvent.click(item('Add income source'));
      const pay = within(panel('Income')).getByRole('textbox', { name: /^Net pay/ });
      await commitText(pay, 'abc');
      await fireEvent.click(item('Switch plan'));
      expect(document.activeElement).toBe(pay);
      expect(store.phase).toBe('ready');
      await fireEvent.click(item('Switch plan'));
      expect(store.phase).toBe('choosing-plan');
    });

    describe('with a set-aside that Income refused', () => {
      const setAside = (within_: HTMLElement) =>
        within(within_).getByRole('textbox', { name: /^Summer set-aside/, hidden: true });

      /** Opens the income step of the flow, and gives it. */
      async function incomeStep(): Promise<{ store: StoreRig['store']; income: HTMLElement }> {
        stubViewport(true);
        const { store } = await sortable();
        await fireEvent.click(item('Add income source'));
        const income = panel('Income');
        await commitText(setAside(income), '500');
        expect(setAside(income).getAttribute('aria-invalid')).toBe('true');
        for (const id of ['r', 'w']) {
          store.updateSetup((s) => withCategory(s, id, { tag: 'excluded' }));
        }
        await tick();
        await openCards(/with no goal$/);
        while (cards() !== null) {
          await cardReady();
          await answer('Excluded');
        }
        return { store, income };
      }

      it('does not save it when the flow changes the net pay', async () => {
        const { store, income } = await incomeStep();
        await commitText(
          within(panel('Income')).getByRole('textbox', { name: /^Net pay/ }),
          '1000',
        );
        expect(store.setup?.incomeSources).toMatchObject([
          { netPerPaycheck: 1_000_000, smoothingSetAsidePerPaycheck: 0 },
        ]);
        expect(setAside(income)).toHaveProperty('value', '0');
      });

      it('keeps it on the main screen when the user skips the income', async () => {
        const { income } = await incomeStep();
        await fireEvent.click(item('Skip'));
        await fireEvent.click(item('Open main screen'));
        expect(setAside(income)).toHaveProperty('value', '500');
        expect(setAside(income).getAttribute('aria-invalid')).toBe('true');
      });
    });

    it('keeps text that was not saved, and its error, in Income and Setup', async () => {
      stubViewport(true);
      const { store } = await sortable();
      await fireEvent.click(item('Add income source'));
      const pay = () => screen.getByRole<HTMLInputElement>('textbox', { name: /^Net pay/ });
      await commitText(pay(), '2,5x0');
      const error = 'Enter an amount like 40 or 40.50.';
      expect(panel('Income').textContent).toContain(error);
      await fireEvent.click(within(panel('Setup')).getByRole('button', { name: /^Setup/ }));
      const share = () => screen.getByRole<HTMLInputElement>('textbox', { name: /^Needs share/ });
      await fireEvent.input(share(), { target: { value: '60' } });

      await openCards('Sort 2 items');
      expect(screen.queryByRole('textbox')).toBeNull();
      await answer('Need');
      await fireEvent.click(item('Finish later'));
      expect(pay().value).toBe('2,5x0');
      expect(panel('Income').textContent).toContain(error);
      expect(share().value).toBe('60');
      expect(store.setup?.categories.r).toMatchObject({ tag: 'need' });
    });

    it('ignores input on the main screen for a moment after the flow closes', async () => {
      stubViewport(true);
      await sortable();
      expect(isInert(item('Sort 2 items'))).toBe(true);
      await vi.waitFor(() => {
        expect(isInert(item('Sort 2 items'))).toBe(false);
      });
    });

    it('says an answer again when it is given again after a step back', async () => {
      stubViewport(true);
      await sortable();
      await openCards('Sort 2 items');
      await answer('Need');
      const region = screen.getByText('Rent moved to Needs.');
      await fireEvent.click(item('Back'));
      // A live region says only a change to its text.
      await vi.waitFor(() => {
        expect(region.textContent).toBe('');
      });
      await cardReady();
      await answer('Need');
      expect(region.textContent).toBe('Rent moved to Needs.');
    });

    describe("in the browser's history", () => {
      /** The flow on its second card. */
      async function onSecondCard(): Promise<void> {
        stubViewport(true);
        await sortable();
        await openCards('Sort 2 items');
        await answer('Need');
        expect(window.history.state).toEqual({ flow: 1 });
      }

      it('goes back one step, and no more, while the flow is open', async () => {
        await onSecondCard();
        await cardReady();
        await answer('Need');
        expect(window.history.state).toEqual({ flow: 2 });
        window.history.back();
        await vi.waitFor(() => {
          expect(itemOnCard()).toBe('Water');
        });
        // The card takes input again after 200 ms: enough time for another move.
        await cardReady();
        expect(window.history.state).toEqual({ flow: 1 });
        expect(itemOnCard()).toBe('Water');
      });

      it('goes back over the steps when the flow closes', async () => {
        await onSecondCard();
        await finishLater();
        await onFirstEntry();
        expect(cards()).toBeNull();
      });

      it('goes back again when Forward opens a step of a flow that is closed', async () => {
        await onSecondCard();
        await finishLater();
        await onFirstEntry();
        const states: unknown[] = [];
        // The same call as in `main.ts`, which listens for as long as the page is open.
        const listener = () => {
          states.push(window.history.state);
          clearFlowHistory(window.history);
        };
        window.addEventListener('popstate', listener);
        window.history.forward();
        await vi.waitFor(() => {
          expect(states).toEqual([{ flow: 1 }, null]);
        });
        window.removeEventListener('popstate', listener);
        expect(cards()).toBeNull();
      });

      it('goes back over the entry of a share link that arrived during the flow too', async () => {
        await onSecondCard();
        window.location.hash = '#setup=x';
        // The entry of the link has the same step.
        await vi.waitFor(() => {
          expect(window.history.state).toEqual({ flow: 2 });
        });
        expect(itemOnCard()).toBe('Water');
        await finishLater();
        await onFirstEntry();
        expect(window.location.hash).toBe('');
      });
    });

    it('opens the main screen, and says why, when YNAB sends no more items to sort', async () => {
      stubViewport(true);
      const { store, ynab } = await sortable();
      await openCards('Sort 2 items');
      ynab.categories.set('p1', { ok: true, value: [category('c', 'Coffee')] });
      await store.reload();
      await vi.waitFor(() => {
        expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Household' }));
      });
      expect(cards()).toBeNull();
      expect(screen.getByText('YNAB no longer has the items to sort.')).toBeTruthy();
      expect(item('Sort 1 item with no goal')).toBeTruthy();
    });

    // The cards go through the items of the setup that the import replaces.
    it('closes the cards when the user accepts a shared setup, and not when they cancel', async () => {
      stubViewport(true);
      const { store } = await sortable();
      if (store.setup === null) throw new Error('no setup');
      const shared = JSON.stringify(withCategory(store.setup, 'r', { tag: 'want', tier: 'S' }));
      await openCards('Sort 2 items');
      store.importFileText(shared);
      await tick();
      await fireEvent.click(item('Cancel'));
      expect(itemOnCard()).toBe('Rent');

      store.importFileText(shared);
      await tick();
      await fireEvent.click(item('Replace setup'));
      expect(cards()).toBeNull();
      await vi.waitFor(() => {
        expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Household' }));
      });
      expect(store.setup.categories.r).toMatchObject({ tag: 'want', tier: 'S' });
      expect(item('Sort 1 item')).toBeTruthy();
    });

    // Design, section 5.5.
    describe('when the flow opens', () => {
      it('opens the flow for a plan with nothing sorted, and not again after Finish later', async () => {
        stubViewport(true);
        const { store } = await unsorted();
        render(Workspace, { store });
        await tick();
        expect(itemOnCard()).toBe('Rent');
        expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Rent' }));
        await finishLater();
        await store.reload();
        await tick();
        expect(cards()).toBeNull();
      });

      it('does not open the flow while an item is sorted, or when that item goes back', async () => {
        stubViewport(true);
        const { store } = await unsorted();
        store.updateSetup((s) => withCategory(s, 'w', { tag: 'need' }));
        render(Workspace, { store });
        await tick();
        expect(cards()).toBeNull();
        store.updateSetup((s) => ({ ...s, categories: {} }));
        await tick();
        expect(cards()).toBeNull();
      });

      it('does not open the flow for items with no goal', async () => {
        stubViewport(true);
        const { store } = await ready();
        render(Workspace, { store });
        await tick();
        expect(cards()).toBeNull();
        expect(item('Sort 2 items with no goal')).toBeTruthy();
      });

      it('stays closed while a share link is held, also before the question shows', async () => {
        stubViewport(true);
        const { store } = await unsorted();
        // The question about the file holds back the question about the link.
        store.importFileText(JSON.stringify(store.setup));
        await store.openShareLink('#setup=v1.abc');
        const answered = store.dismissImport();
        // The app still reads the link, so no question shows yet.
        render(Workspace, { store });
        expect(store.pendingImport).toBeNull();
        expect(cards()).toBeNull();
        await answered;
        await tick();
        expect(panel('Setup from a link')).toBeTruthy();
        expect(cards()).toBeNull();
      });

      it('asks about a shared setup first, and opens the flow only after Cancel', async () => {
        stubViewport(true);
        const { store } = await unsorted();
        store.importFileText(JSON.stringify(store.setup));
        render(Workspace, { store });
        await tick();
        expect(panel('Setup from a file')).toBeTruthy();
        expect(cards()).toBeNull();
        await fireEvent.click(item('Cancel'));
        await tick();
        expect(itemOnCard()).toBe('Rent');
        expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Rent' }));
      });

      it.each<[string, Partial<CategorySetup>, boolean]>([
        ['does not open the flow after a shared setup with an item sorted', { tag: 'want' }, false],
        ['opens the flow after a shared setup with no item sorted', {}, true],
      ])('%s', async (_, rent, opens) => {
        stubViewport(true);
        const { store } = await unsorted();
        if (store.setup === null) throw new Error('no setup');
        store.importFileText(JSON.stringify(withCategory(store.setup, 'r', rent)));
        render(Workspace, { store });
        await tick();
        await fireEvent.click(item('Replace setup'));
        await tick();
        expect(cards() !== null).toBe(opens);
      });

      it('does not open the flow when the saved setup could not be read', async () => {
        stubViewport(true);
        const storage = new FakeStorage();
        storage.setItem('bb:setup:p1', '{not json');
        const { store } = await unsorted(storage);
        render(Workspace, { store });
        await tick();
        expect(cards()).toBeNull();
        expect(item('Sort 2 items')).toBeTruthy();

        // The app can save new answers from now on.
        await fireEvent.click(item('Replace saved data'));
        await tick();
        expect(itemOnCard()).toBe('Rent');
      });

      it('reviews all items from Setup', async () => {
        stubViewport(true);
        const { store } = await unsorted();
        store.updateSetup((s) => withCategory(s, 'r', { tag: 'need', tier: 'A' }));
        store.updateSetup((s) => withCategory(s, 'w', { tag: 'need', tier: 'C' }));
        render(Workspace, { store });
        await fireEvent.click(within(panel('Setup')).getByRole('button', { name: /^Setup/ }));
        await openCards('Review all items');
        expect(itemOnCard()).toBe('Rent');
        expect(screen.getByText('Item 1 of 2')).toBeTruthy();
        expect(screen.getByRole('button', { pressed: true }).textContent).toContain('Need');
        await answer('Need');
        await cardReady();
        await answer('Need');
        // The board shows, with nothing left to rank.
        expect(screen.getByRole('heading', { name: 'All ranked' })).toBeTruthy();
        expect(store.setup?.categories.r).toMatchObject({ tag: 'need', tier: 'A' });
      });

      it('does not offer a review with no item to go through', async () => {
        stubViewport(true);
        const { store } = await ready();
        render(Workspace, { store });
        await fireEvent.click(within(panel('Setup')).getByRole('button', { name: /^Setup/ }));
        expect(screen.queryByRole('button', { name: 'Review all items' })).toBeNull();
      });

      // The main screen stays in the page behind the flow, with the same items and fields.
      it('uses each id one time in the page, on every step', async () => {
        stubViewport(true);
        const rig = await unsorted();
        const fund: YnabCategory = {
          ...category('f', 'Fund'),
          goal_type: 'TB',
          goal_target: milli(9_000_000),
        };
        rig.ynab.categories.set('p1', { ok: true, value: [fund] });
        await rig.store.reload();
        rig.store.updateSetup((s) => ({
          ...s,
          incomeSources: [
            {
              id: 's1',
              name: 'Pay',
              netPerPaycheck: milli(0),
              paychecksPerYear: 12,
              smoothingSetAsidePerPaycheck: milli(0),
              retirementPerPaycheck: milli(0),
            },
          ],
        }));
        render(Workspace, { store: rig.store });
        const twice = () => {
          const ids = [...document.querySelectorAll('[id]')].map((e) => e.id);
          return ids.filter((id, i) => ids.indexOf(id) !== i);
        };
        await cardReady();
        await answer('Savings');
        expect(panel('Rank items')).toBeTruthy();
        expect(screen.getByRole('textbox', { name: /^Planning amount for Fund/ })).toBeTruthy();
        expect(twice()).toEqual([]);
        await vi.waitFor(() => {
          expect(item('Next: Income').getAttribute('aria-disabled')).toBe('false');
        });
        await fireEvent.click(item('Next: Income'));
        await commitText(screen.getByRole('textbox', { name: /^Net pay for Pay/ }), '1000');
        expect(twice()).toEqual([]);
        await fireEvent.click(item('Show my split'));
        expect(within(panel('Result')).getByRole('listitem', { name: 'Needs' })).toBeTruthy();
        expect(twice()).toEqual([]);
      });
    });
  });

  it('lists every saved entry it could not read', async () => {
    stubViewport(true);
    const rig = storeRig();
    rig.storage.setItem('bb:setup:p1', '{not json');
    rig.storage.setItem('bb:preview:p1', '{not json');
    await rig.store.start('');
    render(Workspace, { store: rig.store });
    const text = screen.getByRole('alert').textContent;
    expect(text).toContain('saved setup for this plan could not be read');
    expect(text).toContain('saved preview for this plan could not be read');
  });

  describe('income', () => {
    const PAY = {
      id: 's1',
      name: 'Pay',
      netPerPaycheck: milli(3_000_000),
      paychecksPerYear: 12,
      smoothingSetAsidePerPaycheck: milli(0),
      retirementPerPaycheck: milli(0),
    };

    async function type(name: RegExp, text: string): Promise<void> {
      await commitText(screen.getByRole('textbox', { name }), text);
    }

    /** The Income region's disclosure button, inside its level-3 heading. */
    function toggle(): HTMLElement {
      const heading = within(panel('Income')).getByRole('heading', { level: 3 });
      return within(heading).getByRole('button');
    }

    it('opens the Income section while there is no income, and saves what is entered', async () => {
      stubViewport(false);
      const { store, storage } = await ready();
      render(Workspace, { store });
      const income = panel('Income');
      expect(toggle().getAttribute('aria-expanded')).toBe('true');

      await fireEvent.click(within(income).getByRole('button', { name: 'Add income source' }));
      // Adding the first source does not close the section mid-edit.
      expect(toggle().getAttribute('aria-expanded')).toBe('true');
      await type(/^Net pay for income source 1/, '10,000');
      await type(/^Paychecks per year for income source 1/, '12');

      expect(panel('Summary').textContent).not.toContain('Enter your income');
      expect(toggle().textContent).toContain('$10,000.00 a month');
      const saved = JSON.parse(storage.getItem('bb:setup:p1') ?? '{}') as {
        incomeSources?: unknown[];
      };
      expect(saved.incomeSources).toEqual([
        expect.objectContaining({ netPerPaycheck: 10_000_000, paychecksPerYear: 12 }),
      ]);
    });

    it('starts the Income section closed once there is income, and opens it on request', async () => {
      stubViewport(true);
      const { store } = await ready();
      store.updateSetup((s) => ({ ...s, incomeSources: [PAY] }));
      render(Workspace, { store });
      expect(toggle().getAttribute('aria-expanded')).toBe('false');
      expect(toggle().textContent).toContain('$3,000.00 a month');
      expect(screen.queryByRole('button', { name: 'Add income source' })).toBeNull();

      await fireEvent.click(toggle());
      expect(toggle().getAttribute('aria-expanded')).toBe('true');
      expect(screen.getByRole('button', { name: 'Add income source' })).toBeTruthy();
      expect(toggle().getAttribute('aria-controls')).toBe(
        screen.getByRole('button', { name: 'Add income source' }).closest('[id]')?.id,
      );
    });

    it('opens the Income section again for a plan with no income', async () => {
      stubViewport(true);
      const rig = await ready(['Household', 'Second']);
      rig.ynab.categories.set('p2', { ok: true, value: [category('c9')] });
      rig.store.updateSetup((s) => ({ ...s, incomeSources: [PAY] }));
      render(Workspace, { store: rig.store });
      expect(toggle().getAttribute('aria-expanded')).toBe('false');

      rig.store.switchPlan();
      await rig.store.choosePlan('p2');
      await vi.waitFor(() => {
        expect(toggle().getAttribute('aria-expanded')).toBe('true');
      });
    });
  });

  describe('setup and sharing', () => {
    /** The Setup region's disclosure button, inside its level-3 heading. */
    function toggle(): HTMLElement {
      const heading = within(panel('Setup')).getByRole('heading', { level: 3 });
      return within(heading).getByRole('button');
    }

    it('keeps the Setup section closed until opened, then saves settings', async () => {
      stubViewport(true);
      const { store, storage } = await ready();
      render(Workspace, { store });
      expect(toggle().getAttribute('aria-expanded')).toBe('false');
      expect(screen.queryByRole('button', { name: 'Send setup' })).toBeNull();

      await fireEvent.click(toggle());
      expect(screen.getByRole('button', { name: 'Send setup' })).toBeTruthy();
      await fireEvent.change(screen.getByRole('combobox', { name: 'Round goals to' }), {
        target: { value: '10000' },
      });
      await commitText(screen.getByRole('textbox', { name: 'Tier A weight' }), '3');
      const share = (g: string) => screen.getByRole('textbox', { name: `${g} share (%)` });
      await fireEvent.input(share('Needs'), { target: { value: '60' } });
      await fireEvent.input(share('Wants'), { target: { value: '20' } });
      await fireEvent.click(screen.getByRole('button', { name: 'Save shares' }));

      expect(store.setup).toMatchObject({
        roundingUnit: 10_000,
        weights: { A: 3 },
        shares: { need: 60, want: 20, savings: 20 },
      });
      expect(JSON.parse(storage.getItem('bb:setup:p1') ?? '{}')).toMatchObject({
        roundingUnit: 10_000,
      });
    });

    it("links the privacy policy and offers to delete this device's data", async () => {
      stubViewport(true);
      const { store } = await ready();
      render(Workspace, { store });
      await fireEvent.click(toggle());
      const setup = panel('Setup');
      expect(within(setup).getByRole('link', { name: 'Privacy policy' }).getAttribute('href')).toBe(
        '/privacy.html',
      );
      expect(
        within(setup).getByRole('button', { name: 'Delete my data on this device' }),
      ).toBeTruthy();
    });

    it('links the tutorial and the repo', async () => {
      stubViewport(true);
      const { store } = await ready();
      render(Workspace, { store });
      await fireEvent.click(toggle());
      const setup = within(panel('Setup'));
      const tutorial = setup.getByRole('link', { name: 'step-by-step tutorial' });
      expect(tutorial.closest('p')?.textContent.trim()).toBe(
        'New here? A step-by-step tutorial is available in the GitHub repo.',
      );
      expect(tutorial.getAttribute('href')).toBe(
        'https://github.com/JarenGarman/budget-balancer/blob/main/docs/guide/tutorial.md',
      );
      expect(setup.getByRole('link', { name: 'GitHub repo' }).getAttribute('href')).toBe(
        'https://github.com/JarenGarman/budget-balancer',
      );
    });

    it('asks before replacing the setup with an imported one', async () => {
      stubViewport(true);
      const { store } = await ready();
      render(Workspace, { store });
      store.importFileText(
        JSON.stringify({ ...store.setup, shares: { need: 40, want: 40, savings: 20 } }),
      );
      await tick();
      const prompt = panel('Setup from a file');
      expect(within(prompt).getByText('Replace this device’s setup?')).toBeTruthy();

      await fireEvent.click(within(prompt).getByRole('button', { name: 'Replace setup' }));
      expect(store.setup?.shares).toEqual({ need: 40, want: 40, savings: 20 });
      expect(screen.queryByRole('region', { name: 'Setup from a file' })).toBeNull();
    });

    it('moves focus to the new question when one import replaces another', async () => {
      stubViewport(true);
      const { store } = await ready();
      render(Workspace, { store });
      store.pendingImport = { source: 'link', ok: false, error: 'corrupt' };
      await tick();
      const prompt = panel('Setup from a link');
      within(prompt).getByRole('button', { name: 'Dismiss' }).focus();
      store.pendingImport = { source: 'link', ok: false, error: 'unsupported_version' };
      await tick();
      expect(document.activeElement).toBe(within(panel('Setup from a link')).getByRole('heading'));
    });

    // An unreadable link: the app reads it at once, so its question opens as early as it can.
    it.each(['Cancel', 'Replace setup'])(
      'moves focus to the question about a link that waited behind a file after "%s"',
      async (answer) => {
        stubViewport(true);
        const { store } = await ready();
        render(Workspace, { store });
        store.importFileText(JSON.stringify(store.setup));
        await store.openShareLink('#setup=%%%');
        // The flow closes after "Replace setup", and also moves the focus.
        await fireEvent.click(item('Sort 2 items with no goal'));
        await cardReady();
        await fireEvent.click(
          within(panel('Setup from a file')).getByRole('button', { name: answer }),
        );
        const heading = await screen.findByRole('heading', { name: 'Setup from a link' });
        // Longer than the wait of the tap guards, so that a later move of the focus shows here.
        await new Promise((resolve) => setTimeout(resolve, 250));
        expect(document.activeElement).toBe(heading);
      },
    );

    // The second tap of a double tap must not press what comes in place of the question.
    it.each([
      ['Cancel', 'no link', null],
      ['Replace setup', 'no link', null],
      ['Cancel', 'a link', '#setup=%%%'],
      ['Replace setup', 'a link', '#setup=%%%'],
    ])(
      'ignores presses for 200 ms after "%s", with %s behind the file',
      async (answer, _, link) => {
        stubViewport(true);
        const { store } = await ready();
        const { container } = render(Workspace, { store });
        store.importFileText(JSON.stringify(store.setup));
        if (link !== null) await store.openShareLink(link);
        await tick();
        const ignored = () => container.querySelector('.workspace.no-presses') !== null;
        expect(ignored()).toBe(false);

        vi.useFakeTimers();
        try {
          await fireEvent.click(
            within(panel('Setup from a file')).getByRole('button', { name: answer }),
          );
          await tick();
          expect(ignored()).toBe(true);
          await vi.advanceTimersByTimeAsync(199);
          expect(screen.queryByRole('region', { name: 'Setup from a link' }) !== null).toBe(
            link !== null,
          );
          expect(ignored()).toBe(true);
          await vi.advanceTimersByTimeAsync(1);
          await tick();
          expect(ignored()).toBe(false);
        } finally {
          vi.useRealTimers();
        }
      },
    );

    it('ignores presses for 200 ms from when the question about a slow link opens', async () => {
      stubViewport(true);
      const { store } = await ready();
      const { container } = render(Workspace, { store });
      store.importFileText(JSON.stringify(store.setup));
      await store.openShareLink('#setup=abcd');
      await tick();
      const ignored = () => container.querySelector('.workspace.no-presses') !== null;
      const question = () => screen.queryByRole('region', { name: 'Setup from a link' });

      vi.useFakeTimers();
      // The app takes 180 ms to read the link, as on a slow phone. The link then holds no setup.
      const read = () =>
        new Promise((resolve) => {
          setTimeout(() => {
            resolve({ done: true });
          }, 180);
        });
      const stream = () => ({ pipeThrough: () => ({ getReader: () => ({ read }) }) });
      vi.stubGlobal(
        'Blob',
        class {
          stream = stream;
        },
      );
      try {
        await fireEvent.click(item('Cancel'));
        await vi.advanceTimersByTimeAsync(179);
        expect(question()).toBeNull();
        await vi.advanceTimersByTimeAsync(1);
        await tick();
        expect(question()).toBeTruthy();
        await vi.advanceTimersByTimeAsync(199);
        expect(ignored()).toBe(true);
        await vi.advanceTimersByTimeAsync(1);
        await tick();
        expect(ignored()).toBe(false);
      } finally {
        vi.useRealTimers();
      }
    });

    it('moves focus to the plan name when the flow closes and the question stays open', async () => {
      stubViewport(true);
      const { store } = await ready();
      render(Workspace, { store });
      store.importFileText(JSON.stringify(store.setup));
      await tick();
      await openCards('Sort 2 items with no goal');
      await finishLater();
      await vi.waitFor(() => {
        expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Household' }));
      });
      expect(panel('Setup from a file')).toBeTruthy();
    });

    it('leaves the setup alone when an import is cancelled', async () => {
      stubViewport(true);
      const { store } = await ready();
      render(Workspace, { store });
      const before = store.setup;
      store.importFileText('not json');
      await tick();
      const prompt = panel('Setup from a file');
      await fireEvent.click(within(prompt).getByRole('button', { name: 'Dismiss' }));
      expect(store.setup).toBe(before);
      expect(store.pendingImport).toBeNull();
    });
  });

  describe('preview and changes', () => {
    const groceries = (weekly: number): YnabCategory => ({
      ...category('g', 'Groceries'),
      goal_type: 'NEED',
      goal_target: milli(weekly),
      goal_cadence: 2,
    });
    const rent: YnabCategory = {
      ...category('r', 'Rent'),
      goal_type: 'MF',
      goal_target: milli(1_500_000),
      goal_cadence: 1,
    };

    /**
     * Needs holds Groceries ($60/week, $260 a month) and locked Rent ($1,500 a month). With
     * $3,400 of income Needs' target is $1,700, so suggestions cut Groceries to $200 a month:
     * $46/week. Wants and Savings have no goals to raise. The panel of Groceries is open.
     */
    async function planned(income = 3_400_000, wide = true): Promise<StoreRig> {
      stubViewport(wide);
      const rig = storeRig();
      rig.ynab.categories.set('p1', { ok: true, value: [groceries(60_000), rent] });
      await rig.store.start('');
      rig.store.updateSetup((s) => ({
        ...s,
        categories: {
          g: { tag: 'need', tier: 'B', locked: false, minimumPerPeriod: milli(0) },
          r: { tag: 'need', tier: 'B', locked: true, minimumPerPeriod: milli(0) },
        },
        incomeSources:
          income === 0
            ? []
            : [
                {
                  id: 's1',
                  name: 'Pay',
                  netPerPaycheck: milli(income),
                  paychecksPerYear: 12,
                  smoothingSetAsidePerPaycheck: milli(0),
                  retirementPerPaycheck: milli(0),
                },
              ],
      }));
      render(Workspace, { store: rig.store });
      await fireEvent.click(item('Groceries'));
      return rig;
    }

    const apply = () => fireEvent.click(screen.getByRole('button', { name: 'Apply suggestions' }));
    const newGoal = () =>
      screen.getByRole('textbox', { name: 'New goal for Groceries (dollars per week)' });

    it('applies suggestions to the preview and lists the changes in YNAB terms', async () => {
      await planned();
      await apply();
      const changes = panel('Changes');
      expect(
        within(changes).getByRole('checkbox', { name: 'Groceries: $60/week → $46/week' }),
      ).toBeTruthy();
      expect(within(changes).queryByText(/Rent:/)).toBeNull();
      expect(within(changes).getByRole('status').textContent).toContain('Suggestions applied.');
      expect(within(changes).getByText(/^Wants is \$1,020 short/)).toBeTruthy();
      expect(newGoal()).toHaveProperty('value', '46');
      expect(panel('Summary').textContent).toContain('Preview: 50.0%');
    });

    it('opens the panel of a change with Edit, and marks its item on the board', async () => {
      const rig = await planned(undefined, false);
      await apply();
      await fireEvent.click(screen.getByRole('button', { name: 'Close' }));
      await fireEvent.click(screen.getByRole('tab', { name: 'Wants' }));
      expect(screen.queryByRole('button', { name: 'Groceries, changed' })).toBeNull();

      await fireEvent.click(screen.getByRole('button', { name: 'Edit Groceries' }));
      await vi.waitFor(() => {
        expect(document.activeElement).toBe(itemName('Groceries'));
      });
      expect(newGoal()).toHaveProperty('value', '46');
      expect(item('Groceries, changed').getAttribute('aria-current')).toBe('true');
      expect(item('Rent').textContent).not.toContain('changed');
      expect(rig.store.preview.done).toEqual([]);
    });

    it('still marks an item whose change is ticked but not yet in YNAB', async () => {
      await planned();
      await apply();
      await fireEvent.click(within(panel('Changes')).getByRole('checkbox'));
      expect(item('Groceries, changed')).toBeTruthy();
    });

    it('does not mark an item whose change is already made in YNAB', async () => {
      const { store, ynab } = await planned();
      await apply();
      expect(item('Groceries, changed')).toBeTruthy();
      ynab.categories.set('p1', { ok: true, value: [groceries(46_000), rent] });
      await store.reload();
      await tick();
      expect(item('Groceries')).toBeTruthy();
    });

    it('keeps a hand edit through later suggestions until the preview is reset', async () => {
      const { store } = await planned();
      await commitText(newGoal(), '50');
      const changes = panel('Changes');
      expect(within(changes).getByText('Groceries: $60/week → $50/week')).toBeTruthy();

      await apply();
      expect(within(changes).getByText('Groceries: $60/week → $50/week')).toBeTruthy();

      await fireEvent.click(screen.getByRole('button', { name: 'Reset preview' }));
      expect(within(changes).getByText('No goal changes yet.')).toBeTruthy();
      expect(newGoal()).toHaveProperty('value', '60');
      expect(store.preview.handEdited).toEqual([]);
      expect(within(changes).getByRole('status').textContent.trim()).toBe('Preview reset.');
    });

    it('refuses a hand edit that is not whole dollars', async () => {
      const { store } = await planned();
      await commitText(newGoal(), '50.50');
      expect(screen.getByText('Enter whole dollars.')).toBeTruthy();
      expect(store.preview.proposed).toEqual({});
    });

    it('does not show the refused text of one item on the next item', async () => {
      await planned();
      const minimum = (name: string, period: string) =>
        screen.getByRole('textbox', { name: `Minimum for ${name} (dollars per ${period})` });
      await commitText(minimum('Groceries', 'week'), 'abc');
      expect(minimum('Groceries', 'week').getAttribute('aria-invalid')).toBe('true');

      // The first press goes to the refused amount, so that it does not go away with no message.
      await fireEvent.click(item('Rent'));
      expect(document.activeElement).toBe(minimum('Groceries', 'week'));

      // Both items have a minimum of $0, so the field's saved value does not change.
      await fireEvent.click(item('Rent'));
      expect(minimum('Rent', 'month')).toHaveProperty('value', '0');
      expect(minimum('Rent', 'month').getAttribute('aria-invalid')).toBe('false');
    });

    it('rounds to the setup rounding unit', async () => {
      const { store } = await planned();
      store.updateSetup((s) => ({ ...s, roundingUnit: 5000 }));
      await commitText(newGoal(), '48');
      expect(screen.getByText('Enter a multiple of $5.')).toBeTruthy();
      await commitText(newGoal(), '50.00');
      expect(store.preview.proposed).toHaveProperty('g');

      // Without the hand edit, suggestions round Groceries' $46/week to $45 under the $5 unit.
      await fireEvent.click(screen.getByRole('button', { name: 'Reset preview' }));
      await apply();
      expect(
        within(panel('Changes')).getByRole('checkbox', { name: 'Groceries: $60/week → $45/week' }),
      ).toBeTruthy();
    });

    it('ticks a change off and back, and saves each', async () => {
      const { store, storage } = await planned();
      await apply();
      const box = () => within(panel('Changes')).getByRole('checkbox');
      await fireEvent.click(box());
      expect(store.preview.done).toEqual(['g']);
      expect(loadPreview(storage, 'p1').value.done).toEqual(['g']);
      expect(within(panel('Changes')).getByText('1 of 1 done')).toBeTruthy();

      await fireEvent.click(box());
      expect(loadPreview(storage, 'p1').value.done).toEqual([]);
      expect(within(panel('Changes')).getByText('0 of 1 done')).toBeTruthy();
    });

    it('keeps a change made in YNAB listed as done when suggestions run again', async () => {
      const { store, ynab } = await planned();
      await apply();
      ynab.categories.set('p1', { ok: true, value: [groceries(46_000), rent] });
      await store.reload();
      await apply();
      const changes = panel('Changes');
      expect(within(changes).getByText('Groceries: $60/week → $46/week')).toBeTruthy();
      expect(within(changes).getByText(/Done in YNAB/)).toBeTruthy();
    });

    it('says suggestions are off because the goals are too large to add up', async () => {
      stubViewport(true);
      const rig = storeRig();
      const huge = { ...rent, goal_target: milli(Number.MAX_SAFE_INTEGER) };
      rig.ynab.categories.set('p1', { ok: true, value: [huge, { ...huge, id: 'r2' }] });
      await rig.store.start('');
      rig.store.updateSetup((s) => ({
        ...s,
        categories: {
          r: { tag: 'need', tier: 'B', locked: false, minimumPerPeriod: milli(0) },
          r2: { tag: 'need', tier: 'B', locked: false, minimumPerPeriod: milli(0) },
        },
      }));
      render(Workspace, { store: rig.store });
      expect(screen.getByRole('button', { name: 'Apply suggestions' })).toHaveProperty(
        'disabled',
        true,
      );
      expect(
        screen.getByText('Suggestions are off: these goals are too large to add up.'),
      ).toBeTruthy();
    });

    it('shows a change as done in YNAB once a reload finds it made', async () => {
      const { store, ynab } = await planned();
      await apply();
      ynab.categories.set('p1', { ok: true, value: [groceries(46_000), rent] });
      await store.reload();
      await tick();
      const changes = panel('Changes');
      expect(within(changes).queryByRole('checkbox')).toBeNull();
      expect(within(changes).getByText('Groceries: $60/week → $46/week')).toBeTruthy();
      expect(within(changes).getByText(/Done in YNAB/)).toBeTruthy();
    });

    it('turns suggestions off while there is no income (Review Focus 2)', async () => {
      await planned(0);
      expect(screen.getByRole('button', { name: 'Apply suggestions' })).toHaveProperty(
        'disabled',
        true,
      );
    });
  });
});
