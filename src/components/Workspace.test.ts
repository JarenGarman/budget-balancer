import { fireEvent, render, screen, within } from '@testing-library/svelte';
import { tick } from 'svelte';
import { afterEach, describe, expect, it, vi } from 'vitest';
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
import { commitText, storeRig, stubViewport, type StoreRig } from './test-fixtures';
import Workspace from './Workspace.svelte';
import { createAppStore } from '../lib/state/app.svelte';
import { loadPreview } from '../lib/setup/storage';
import { milli } from '../lib/money';
import { DEFAULT_CATEGORY_SETUP, withCategory } from '../lib/domain/categorize';
import type { CategorySetup } from '../lib/domain/types';

afterEach(() => {
  vi.unstubAllGlobals();
});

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
function item(name: string): HTMLElement {
  return screen.getByRole('button', { name });
}

/** The item's name in the item panel, which takes the focus when the panel opens. */
function itemName(name: string): HTMLElement {
  return within(panel(name)).getByRole('heading', { name });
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

    /** Sorts Rent in the Untagged list. */
    async function sortRent(tag: string): Promise<void> {
      await fireEvent.change(screen.getByRole('combobox', { name: 'Group for Rent' }), {
        target: { value: tag },
      });
    }

    it('moves a sorted item to its board and updates the summary', async () => {
      stubViewport(true);
      const { store, storage } = await categorized();
      render(Workspace, { store });

      const untagged = screen.getByRole('region', { name: 'Untagged (2)' });
      expect(within(untagged).getByText('Rent', { selector: 'strong' })).toBeTruthy();
      expect(panel('Summary').textContent).toContain('Untagged: $500.00/month');

      await sortRent('need');

      const tray = within(panel('Needs')).getByRole('list', { name: 'To rank (1)' });
      expect(within(tray).getByRole('button', { name: 'Rent' })).toBeTruthy();
      expect(screen.getByRole('region', { name: 'Untagged (1)' })).toBeTruthy();
      const needs = within(panel('Summary')).getByRole('listitem', { name: 'Needs' });
      expect(needs.textContent).toContain('50.0%');
      expect(screen.getByText('Rent moved to Needs.').getAttribute('aria-live')).toBe('polite');
      expect(storage.getItem('bb:setup:p1')).toContain('"tag":"need"');
    });

    it('after a sort in the Untagged list, moves the focus to the item on its board', async () => {
      stubViewport(false);
      const { store } = await categorized();
      render(Workspace, { store });
      await sortRent('savings');
      await vi.waitFor(() => {
        expect(document.activeElement).toBe(item('Rent'));
      });
      // On a phone, its tab opens too: the focus cannot go to an item in a hidden tab.
      expect(screen.getByRole('tab', { name: 'Savings' }).getAttribute('aria-selected')).toBe(
        'true',
      );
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
      await sortRent('excluded');
      expect(panel('Summary').textContent).toContain('Excluded: $500.00/month');
      expect(screen.getByText('Rent moved to Excluded.')).toBeTruthy();
      await vi.waitFor(() => {
        expect(document.activeElement).toBe(item('Rent'));
      });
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
      expect(panel('Summary').textContent).toContain('too large to add up');
      const name = screen.getByText('Huge', { selector: 'strong' });
      expect(name.closest('li')?.textContent).toContain('too large per month');
    });

    it('asks for income while there is none (Review Focus 2)', async () => {
      stubViewport(true);
      const { store } = await ready();
      render(Workspace, { store });
      expect(panel('Summary').textContent).toContain('Enter your income');
    });
  });

  it('shows no Untagged list until the categories have loaded', async () => {
    stubViewport(true);
    const rig = storeRig();
    const reply = deferred<Result<YnabCategory[], YnabError>>();
    rig.ynab.categories.set('p1', reply.promise);
    const starting = rig.store.start('');
    await vi.waitFor(() => {
      expect(rig.store.phase).toBe('loading');
    });
    render(Workspace, { store: rig.store });
    expect(screen.queryByRole('region', { name: /Untagged/ })).toBeNull();
    reply.resolve({ ok: true, value: [category('c1')] });
    await starting;
    await vi.waitFor(() => {
      expect(screen.getByRole('region', { name: 'Untagged (1)' })).toBeTruthy();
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
