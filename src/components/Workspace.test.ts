import { fireEvent, render, screen, within } from '@testing-library/svelte';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { category, FailingStorage, FakeStorage } from '../lib/state/test-fixtures';
import { storeRig, stubViewport, type StoreRig } from './test-fixtures';
import Workspace from './Workspace.svelte';
import { createAppStore } from '../lib/state/app.svelte';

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

describe('Workspace', () => {
  it('names the open plan and how many categories it has', async () => {
    stubViewport(true);
    const { store } = await ready();
    render(Workspace, { store });
    expect(screen.getByRole('heading', { level: 2, name: 'Household' })).toBeTruthy();
    expect(screen.getByText('2 categories loaded')).toBeTruthy();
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
    expect(screen.getByRole('status').textContent).toContain('Loading categories');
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
});
