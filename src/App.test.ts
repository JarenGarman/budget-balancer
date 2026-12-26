import { fireEvent, render, screen } from '@testing-library/svelte';
import { tick } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from './App.svelte';
import { storeRig, stubViewport } from './components/test-fixtures';
import { Sample } from './lib/sample/sample.svelte';
import { createAppStore, PENDING_SHARE_KEY, type AppStore } from './lib/state/app.svelte';
import { FakeStorage, FakeYnab } from './lib/state/test-fixtures';

beforeEach(() => {
  stubViewport(true);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function signedOutStore(
  beginLogin: (() => void) | null = vi.fn(),
  session: Storage = new FakeStorage(),
) {
  const ynab = new FakeYnab();
  return createAppStore({
    storage: new FakeStorage(),
    session,
    client: ynab.client,
    now: () => 0,
    beginLogin,
  });
}

/** Shows the app with this store, and with the sample closed. */
function renderApp(store: AppStore): void {
  render(App, { store, sample: new Sample(() => Date.UTC(2027, 0, 15)) });
}

/** Opens the sample from the Connect screen and waits for its first card. */
async function trySample(): Promise<void> {
  await fireEvent.click(screen.getByRole('button', { name: 'Try a sample plan' }));
  await vi.waitFor(() => {
    expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Rent' }));
  });
}

/** Makes `storage` refuse each deletion. */
function refuseDeletions(storage: Storage): void {
  storage.removeItem = () => {
    throw new DOMException('blocked', 'SecurityError');
  };
}

/** Opens the delete question on the current screen and confirms it. */
async function deleteMyData(): Promise<void> {
  await fireEvent.click(screen.getByRole('button', { name: 'Delete my data on this device' }));
  await tick();
  await fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
  await tick();
}

describe('App', () => {
  it('renders the app heading', () => {
    renderApp(signedOutStore());
    const heading = screen.getByRole('heading', { level: 1, name: 'Budget Balancer' });
    expect(heading.textContent).toBe('Budget Balancer');
  });

  it('makes the links ignore presses for 200 ms after each press', async () => {
    vi.useFakeTimers();
    try {
      renderApp(signedOutStore());
      const ignores = (): boolean => document.body.classList.contains('no-link-presses');
      expect(ignores()).toBe(false);
      const heading = screen.getByRole('heading', { level: 1 });
      await fireEvent.click(heading);
      expect(ignores()).toBe(true);
      await vi.advanceTimersByTimeAsync(150);
      await fireEvent.click(heading);
      await vi.advanceTimersByTimeAsync(199);
      expect(ignores()).toBe(true);
      await vi.advanceTimersByTimeAsync(1);
      expect(ignores()).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it('makes the links ignore a press that starts in the 200 ms and ends after it', async () => {
    vi.useFakeTimers();
    try {
      renderApp(signedOutStore());
      const ignores = (): boolean => document.body.classList.contains('no-link-presses');
      const heading = screen.getByRole('heading', { level: 1 });
      // The start of a usual press must not make the links ignore the end of it.
      await fireEvent.pointerDown(heading);
      expect(ignores()).toBe(false);
      await fireEvent.click(heading);
      await vi.advanceTimersByTimeAsync(199);
      await fireEvent.pointerDown(heading);
      await vi.advanceTimersByTimeAsync(199);
      expect(ignores()).toBe(true);
      await vi.advanceTimersByTimeAsync(1);
      expect(ignores()).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it('starts the login from the connect screen when signed out', async () => {
    const begin = vi.fn();
    renderApp(signedOutStore(begin));
    await fireEvent.click(screen.getByRole('button', { name: 'Connect YNAB' }));
    expect(begin).toHaveBeenCalledOnce();
  });

  it('disables Connect when the build has no client ID', () => {
    renderApp(signedOutStore(null));
    expect(screen.getByRole('button', { name: 'Connect YNAB' })).toHaveProperty('disabled', true);
  });

  it('says a shared setup is waiting while signed out, until the link is forgotten', async () => {
    const session = new FakeStorage();
    session.setItem(PENDING_SHARE_KEY, '#setup=held');
    const store = signedOutStore(vi.fn(), session);
    await store.start('');
    renderApp(store);
    expect(screen.getByText(/A shared setup is waiting/)).toBeTruthy();

    store.forgetDevice();
    await tick();
    expect(screen.queryByText(/A shared setup is waiting/)).toBeNull();
  });

  it('says why a sign-in was rejected', async () => {
    const store = signedOutStore();
    await store.start('#error=access_denied&state=s');
    renderApp(store);
    expect(screen.getByRole('alert').textContent).toContain('That sign-in could not be verified');
  });

  it('shows a storage error with no Try again before a plan is open', () => {
    const store = signedOutStore(() => {
      throw new DOMException('blocked', 'SecurityError');
    });
    store.connect();
    renderApp(store);
    expect(screen.getByRole('alert').textContent).toContain('would not let Budget Balancer');
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
  });

  it('keeps an open plan on screen when it fails to load', async () => {
    const { store, ynab } = storeRig(['Household', 'Side job']);
    ynab.categories.set('p1', { ok: false, error: { kind: 'network' } });
    await store.start('');
    await store.choosePlan('p1');
    renderApp(store);
    expect(screen.getByRole('heading', { level: 2, name: 'Household' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Switch plan' })).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toContain('Could not reach YNAB');
  });

  it('goes from the plan picker to the workspace', async () => {
    const { store } = storeRig(['Household', 'Side job']);
    await store.start('');
    renderApp(store);

    await fireEvent.click(screen.getByRole('button', { name: 'Side job' }));
    await vi.waitFor(() => {
      expect(screen.getByRole('heading', { level: 2, name: 'Side job' })).toBeTruthy();
    });
  });

  it('says it is connecting while the plans load', async () => {
    const { store } = storeRig();
    const started = store.start('');
    renderApp(store);
    expect(screen.getByRole('status').textContent).toContain('Connecting to YNAB');
    await started;
  });

  it('shows a YNAB error and tries again', async () => {
    const { store, ynab } = storeRig(['Household', 'Side job']);
    ynab.plans = { ok: false, error: { kind: 'network' } };
    await store.start('');
    renderApp(store);
    const alert = screen.getByRole('alert');
    expect(alert.textContent).toContain('Could not reach YNAB');
    // Only a failed deletion moves the focus to this message.
    expect(document.activeElement).not.toBe(alert);

    ynab.plans = { ok: true, value: [] };
    await fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await vi.waitFor(() => {
      expect(screen.getByText(/No plans found in your YNAB account/)).toBeTruthy();
    });
  });

  it('asks to reconnect when the connection expired before a plan was open', async () => {
    const { store, ynab } = storeRig();
    ynab.plans = { ok: false, error: { kind: 'unauthorized' } };
    await store.start('');
    renderApp(store);
    expect(screen.getByRole('button', { name: 'Reconnect YNAB' })).toBeTruthy();
  });

  it('says a shared setup is waiting on the Reconnect screen too', async () => {
    const { store, ynab, session } = storeRig();
    session.setItem(PENDING_SHARE_KEY, '#setup=held');
    ynab.plans = { ok: false, error: { kind: 'unauthorized' } };
    await store.start('');
    renderApp(store);
    expect(screen.getByRole('button', { name: 'Reconnect YNAB' })).toBeTruthy();
    expect(screen.getByText(/A shared setup is waiting/)).toBeTruthy();
  });

  it("deletes this device's data from Setup and returns to Connect with a notice", async () => {
    const rig = storeRig();
    rig.ynab.categories.set('p1', { ok: true, value: [] });
    await rig.store.start('');
    renderApp(rig.store);
    await fireEvent.click(screen.getByRole('button', { name: /^Setup/ }));
    await fireEvent.click(screen.getByRole('button', { name: 'Delete my data on this device' }));
    await fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    await tick();

    expect(screen.getByRole('button', { name: 'Connect YNAB' })).toBeTruthy();
    const status = screen.getByText(/has been deleted/);
    expect(status.getAttribute('role')).toBe('status');
    expect(document.activeElement).toBe(status);
    expect(rig.storage.length).toBe(0);
    expect(rig.session.length).toBe(0);
  });

  it('deletes from the Connect screen and leaves no question open', async () => {
    const storage = new FakeStorage();
    storage.setItem('bb:setup:p1', '{}');
    const store = createAppStore({
      storage,
      session: new FakeStorage(),
      client: new FakeYnab().client,
      now: () => 0,
      beginLogin: vi.fn(),
    });
    await store.start('');
    renderApp(store);
    await fireEvent.click(screen.getByRole('button', { name: 'Delete my data on this device' }));
    await fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    await tick();

    expect(storage.length).toBe(0);
    expect(screen.queryByRole('group')).toBeNull();
    expect(screen.getByText(/has been deleted/).getAttribute('role')).toBe('status');
  });

  it('says a deletion did not finish and offers to try again', async () => {
    const storage = new FakeStorage();
    storage.setItem('bb:setup:p1', '{}');
    const remove = storage.removeItem.bind(storage);
    let refuse = true;
    storage.removeItem = (key: string) => {
      if (refuse) throw new DOMException('blocked', 'SecurityError');
      remove(key);
    };
    const store = createAppStore({
      storage,
      session: new FakeStorage(),
      client: new FakeYnab().client,
      now: () => 0,
      beginLogin: vi.fn(),
    });
    await store.start('');
    renderApp(store);
    await fireEvent.click(screen.getByRole('button', { name: 'Delete my data on this device' }));
    await fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    await tick();
    expect(screen.getByRole('alert').textContent).toContain('could not be deleted');

    refuse = false;
    await fireEvent.click(screen.getByRole('button', { name: 'Delete my data on this device' }));
    await fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    await tick();
    expect(storage.length).toBe(0);
    expect(screen.getByText(/has been deleted/).getAttribute('role')).toBe('status');
  });

  it('moves the focus to the message after each failed deletion', async () => {
    const storage = new FakeStorage();
    storage.setItem('bb:setup:p1', '{}');
    refuseDeletions(storage);
    const store = createAppStore({
      storage,
      session: new FakeStorage(),
      client: new FakeYnab().client,
      now: () => 0,
      beginLogin: vi.fn(),
    });
    await store.start('');
    renderApp(store);

    await deleteMyData();
    const alert = screen.getByRole('alert');
    expect(alert.textContent).toContain('could not be deleted');
    expect(document.activeElement).toBe(alert);

    // The question moves the focus to Cancel, which is then removed with the question.
    await deleteMyData();
    expect(document.activeElement).toBe(screen.getByRole('alert'));
  });

  it('moves the focus to the message when a deletion from Setup fails', async () => {
    const rig = storeRig();
    rig.ynab.categories.set('p1', { ok: true, value: [] });
    await rig.store.start('');
    refuseDeletions(rig.storage);
    renderApp(rig.store);
    await fireEvent.click(screen.getByRole('button', { name: /^Setup/ }));

    await deleteMyData();
    const alert = screen.getByRole('alert');
    expect(alert.textContent).toContain('could not be deleted');
    expect(document.activeElement).toBe(alert);
  });

  it('moves the focus to the message when a deletion from another tab fails here', async () => {
    const rig = storeRig();
    rig.ynab.categories.set('p1', { ok: true, value: [] });
    await rig.store.start('');
    refuseDeletions(rig.storage);
    renderApp(rig.store);

    rig.store.forgetDevice('other-tab');
    await tick();
    const alert = screen.getByRole('alert');
    expect(alert.textContent).toContain('could not be deleted');
    expect(document.activeElement).toBe(alert);
  });

  it('opens the sample from the Connect screen, on its first card', async () => {
    renderApp(signedOutStore());
    expect(screen.queryByText('Sample plan')).toBeNull();
    await trySample();
    expect(screen.getByText('Sample plan')).toBeTruthy();
    expect(screen.getByText('Item 1 of 17')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Connect YNAB' })).toBeNull();
  });

  it('shows the label of the sample on the main screen too', async () => {
    renderApp(signedOutStore());
    await trySample();
    await fireEvent.click(screen.getByRole('button', { name: 'Finish later' }));
    expect(screen.getByRole('region', { name: 'Summary' })).toBeTruthy();
    expect(screen.getByText('Sample plan')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Leave sample' })).toBeTruthy();
  });

  it('leaves the sample for the Connect screen, with the focus on its heading', async () => {
    renderApp(signedOutStore());
    await trySample();
    await fireEvent.click(screen.getByRole('button', { name: 'Leave sample' }));
    await tick();
    expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Connect to YNAB' }));
    expect(screen.queryByText('Sample plan')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Leave sample' })).toBeNull();
  });

  it('leaves the sample for the Reconnect screen if the connection expired before it', async () => {
    const { store, ynab } = storeRig();
    ynab.plans = { ok: false, error: { kind: 'unauthorized' } };
    await store.start('');
    renderApp(store);
    await trySample();
    await fireEvent.click(screen.getByRole('button', { name: 'Leave sample' }));
    await tick();
    expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Reconnect to YNAB' }));
  });

  it('shows an error in the sample if its plan does not load, with a way back', async () => {
    // No date exists at this time, so the sample cannot give its goals their dates.
    const sample = new Sample(() => 8.7e15);
    await expect(sample.open()).rejects.toThrow(RangeError);
    render(App, { store: signedOutStore(), sample });
    expect(screen.getByRole('alert').textContent).toContain('Something went wrong');
    await fireEvent.click(screen.getByRole('button', { name: 'Leave sample' }));
    expect(screen.getByRole('button', { name: 'Connect YNAB' })).toBeTruthy();
  });

  it('says in the sample that a shared setup is waiting, and holds its link', async () => {
    const session = new FakeStorage();
    const store = signedOutStore(vi.fn(), session);
    renderApp(store);
    await trySample();
    const waiting = 'A shared setup is waiting. To see it, leave the sample and connect to YNAB.';
    expect(screen.queryByText(waiting)).toBeNull();

    await store.openShareLink('#setup=held');
    await tick();
    expect(screen.getByText(waiting).closest('[role="status"]')).not.toBeNull();
    expect(screen.getByText('Item 1 of 17')).toBeTruthy();
    expect(session.getItem(PENDING_SHARE_KEY)).toBe('#setup=held');

    await fireEvent.click(screen.getByRole('button', { name: 'Leave sample' }));
    expect(screen.getByText(/It will be shown after you connect/)).toBeTruthy();
  });

  it('moves the focus to the result of a deletion in another tab after the sample', async () => {
    const store = signedOutStore();
    renderApp(store);
    await trySample();
    store.forgetDevice('other-tab');
    await tick();
    // The sample has none of that data, so it stays open.
    expect(screen.getByText('Item 1 of 17')).toBeTruthy();

    await fireEvent.click(screen.getByRole('button', { name: 'Leave sample' }));
    await tick();
    expect(document.activeElement).toBe(screen.getByText(/has been deleted/));
  });

  it('offers no sharing and no deletion in the sample, because it saves nothing', async () => {
    renderApp(signedOutStore());
    await trySample();
    await fireEvent.click(screen.getByRole('button', { name: 'Finish later' }));
    await fireEvent.click(screen.getByRole('button', { name: /^Setup/ }));
    expect(screen.getByRole('button', { name: 'Save shares' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'step-by-step tutorial' })).toBeTruthy();
    expect(screen.queryByText(/[Ss]har(e with|ing)/)).toBeNull();
    for (const name of ['Send setup', 'Export file', 'Delete my data on this device']) {
      expect(screen.queryByRole('button', { name })).toBeNull();
    }
    expect(screen.queryByLabelText('Import file')).toBeNull();
    expect(screen.queryByText('Your data')).toBeNull();
  });
});
