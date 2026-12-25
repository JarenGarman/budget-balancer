// @vitest-environment node
// Share links are decoded with CompressionStream fed from Blob.stream(), which jsdom's Blob lacks;
// browsers and Node have it.
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import { saveToken } from '../auth/oauth';
import type { Setup } from '../domain/types';
import { defaultSetup } from '../setup/setup-schema';
import { encodeShareFragment } from '../setup/share';
import { loadSetup, saveSetup, savePreview, emptyPreview } from '../setup/storage';
import { fullSetup } from '../setup/test-fixtures';
import { createAppStore, PENDING_SHARE_KEY, type AppStore } from './app.svelte';
import {
  category,
  deferred,
  FailingStorage,
  FakeStorage,
  FakeYnab,
  plan,
  unread,
} from './test-fixtures';
import type { Result } from '../result';
import type { YnabError } from '../ynab/client';
import type { YnabCategory } from '../ynab/schemas';

const NOW = 1_000_000;
const CALLBACK = '#access_token=t&token_type=bearer&expires_in=7200&state=s';

let storage: FakeStorage;
let session: FakeStorage;
let ynab: FakeYnab;
/** `console.warn`, where the logger writes, captured without printing. */
let warn: MockInstance<typeof console.warn>;

function newStore(): AppStore {
  return createAppStore({
    storage,
    session,
    client: ynab.client,
    now: () => NOW,
    beginLogin: () => undefined,
  });
}

/** A store signed in with plan `p1` open and categories `rent` and `dining` loaded. */
async function openStore(): Promise<AppStore> {
  saveToken(session, { token: 't', expiresAt: NOW + 3_600_000 });
  const store = newStore();
  await store.start('');
  return store;
}

/** The share link fragment for `s`, with its `#`. */
async function link(s: Setup): Promise<string> {
  return `#${await encodeShareFragment(s)}`;
}

/** `fullSetup` for plan `p1`: tags rent, dining, roth, summer and car. */
const shared = (planId = 'p1'): Setup => ({ ...fullSetup(planId), roundingUnit: 10_000 });

beforeEach(() => {
  storage = new FakeStorage();
  session = new FakeStorage();
  ynab = new FakeYnab();
  ynab.plans = { ok: true, value: [plan('p1', 'Household')] };
  ynab.categories.set('p1', { ok: true, value: [category('rent'), category('dining')] });
  warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});

afterEach(() => {
  warn.mockRestore();
});

describe('a share link', () => {
  it('is held through sign-in and offered once the plan has loaded', async () => {
    const before = newStore();
    await before.start(await link(shared()));
    expect(before.phase).toBe('signed-out');
    expect(before.pendingImport).toBeNull();
    expect(session.getItem(PENDING_SHARE_KEY)).toMatch(/^#setup=/);

    // YNAB's login leaves the page; a new page load comes back with the token.
    session.setItem('bb.oauth.state', 's');
    const after = newStore();
    await after.start(CALLBACK);
    expect(after.phase).toBe('ready');
    expect(after.pendingImport).toEqual({
      source: 'link',
      ok: true,
      setup: {
        ...shared(),
        categories: { rent: shared().categories.rent, dining: shared().categories.dining },
      },
      dropped: 3,
      otherPlan: false,
    });
  });

  it('is not offered until the categories have loaded', async () => {
    saveToken(session, { token: 't', expiresAt: NOW + 3_600_000 });
    const held = deferred<Result<YnabCategory[], YnabError>>();
    ynab.categories.set('p1', held.promise);
    const store = newStore();
    const started = store.start(await link(shared()));
    await Promise.resolve();
    expect(store.pendingImport).toBeNull();
    expect(store.canImport).toBe(false);
    held.resolve({ ok: true, value: [category('rent')] });
    await started;
    expect(store.pendingImport).toMatchObject({ ok: true, dropped: 4 });
  });

  it('stays held when the categories fail to load', async () => {
    saveToken(session, { token: 't', expiresAt: NOW + 3_600_000 });
    ynab.categories.set('p1', { ok: false, error: { kind: 'network' } });
    const store = newStore();
    await store.start(await link(shared()));
    expect(store.phase).toBe('error');
    expect(store.pendingImport).toBeNull();
    expect(session.getItem(PENDING_SHARE_KEY)).not.toBeNull();

    ynab.categories.set('p1', { ok: true, value: [category('rent')] });
    await store.retry();
    expect(store.pendingImport).toMatchObject({ ok: true });
  });

  it('keeps the settings of a category YNAB sent malformed', async () => {
    ynab.skipped.set('p1', [unread('roth', 'Roth IRA'), unread(null, null)]);
    const store = await openStore();
    await store.openShareLink(await link(shared()));

    expect(store.pendingImport).toMatchObject({ ok: true, dropped: 2 });
    const categories = store.pendingImport?.ok === true ? store.pendingImport.setup.categories : {};
    expect(Object.keys(categories).sort()).toEqual(['dining', 'rent', 'roth']);
  });

  it('warns when the setup was made on another plan, and imports it into this one', async () => {
    const store = await openStore();
    await store.openShareLink(await link(shared('other')));
    expect(store.pendingImport).toMatchObject({ ok: true, otherPlan: true });
    expect(store.pendingImport?.ok === true && store.pendingImport.setup.planId).toBe('p1');
  });

  it('is offered at once when it arrives while a plan is open', async () => {
    const store = await openStore();
    await store.openShareLink(await link(shared()));
    expect(store.pendingImport).toMatchObject({ source: 'link', ok: true, dropped: 3 });
  });

  it('is dropped if another plan opens while it is read', async () => {
    ynab.plans = { ok: true, value: [plan('p1'), plan('p2')] };
    storage.setItem('bb:last-plan', 'p1');
    const store = await openStore();
    const held = deferred<Result<YnabCategory[], YnabError>>();
    ynab.categories.set('p2', held.promise);
    const offered = store.openShareLink(await link(shared()));
    const opened = store.choosePlan('p2');
    await offered;
    expect(store.pendingImport).toBeNull();
    held.resolve({ ok: true, value: [category('rent')] });
    await opened;
    expect(store.pendingImport).toMatchObject({ ok: true, otherPlan: true, dropped: 4 });
  });

  it('is offered again for the new plan when another plan opens before it is answered', async () => {
    ynab.plans = { ok: true, value: [plan('p1'), plan('p2')] };
    ynab.categories.set('p2', { ok: true, value: [category('rent')] });
    storage.setItem('bb:last-plan', 'p1');
    const store = await openStore();
    await store.openShareLink(await link(shared()));
    expect(store.pendingImport).toMatchObject({ ok: true, otherPlan: false });

    await store.choosePlan('p2');
    expect(store.planId).toBe('p2');
    expect(store.pendingImport).toMatchObject({ source: 'link', ok: true, otherPlan: true });
    expect(store.pendingImport?.ok === true && store.pendingImport.setup.planId).toBe('p2');
  });

  it('offers the later of two links that arrive together, and keeps it held', async () => {
    const store = await openStore();
    const later = await link({ ...shared(), shares: { need: 60, want: 20, savings: 20 } });
    await Promise.all([store.openShareLink(await link(shared())), store.openShareLink(later)]);
    expect(store.pendingImport?.ok === true && store.pendingImport.setup.shares.need).toBe(60);
    expect(session.getItem(PENDING_SHARE_KEY)).toBe(later);
  });

  it('replaces a link prompt that is showing with a link opened after it', async () => {
    const store = await openStore();
    await store.openShareLink(await link(shared()));
    expect(store.pendingImport?.ok === true && store.pendingImport.setup.shares.need).not.toBe(60);
    const later = await link({ ...shared(), shares: { need: 60, want: 20, savings: 20 } });
    await store.openShareLink(later);
    expect(store.pendingImport?.ok === true && store.pendingImport.setup.shares.need).toBe(60);
    await store.dismissImport();
    expect(store.pendingImport).toBeNull();
    expect(session.getItem(PENDING_SHARE_KEY)).toBeNull();
  });

  it('leaves a file prompt that is showing, and keeps a link opened after it held', async () => {
    const store = await openStore();
    store.importFileText(JSON.stringify(shared()));
    const later = await link({ ...shared(), shares: { need: 60, want: 20, savings: 20 } });
    await store.openShareLink(later);
    expect(store.pendingImport?.source).toBe('file');
    await store.dismissImport();
    expect(session.getItem(PENDING_SHARE_KEY)).toBe(later);
  });

  it('reports a damaged link', async () => {
    const store = await openStore();
    await store.openShareLink('#setup=%%%');
    expect(store.pendingImport).toEqual({ source: 'link', ok: false, error: 'corrupt' });
  });

  it('reports a link from a newer version', async () => {
    const store = await openStore();
    // The schema refuses to encode version 2, so this link is built by hand.
    await store.openShareLink(
      `#setup=${await encodeRaw(JSON.stringify({ ...shared(), version: 2 }))}`,
    );
    expect(store.pendingImport).toEqual({
      source: 'link',
      ok: false,
      error: 'unsupported_version',
    });
  });
});

/** base64url(deflate-raw(text)), as a share link carries it, without schema checks. */
async function encodeRaw(text: string): Promise<string> {
  const stream = new Blob([new TextEncoder().encode(text)])
    .stream()
    .pipeThrough(new CompressionStream('deflate-raw'));
  const bytes = new Uint8Array(await new Response(stream).arrayBuffer());
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

describe('a setup file', () => {
  it('is offered for import with stale categories counted', async () => {
    const store = await openStore();
    store.importFileText(JSON.stringify(shared()));
    expect(store.pendingImport).toMatchObject({ source: 'file', ok: true, dropped: 3 });
  });

  it.each([
    ['not JSON', 'nope', 'corrupt'],
    ['not a setup', '{"version":1}', 'invalid'],
  ])('is reported when it is %s', async (_, text, error) => {
    const store = await openStore();
    store.importFileText(text);
    expect(store.pendingImport).toEqual({ source: 'file', ok: false, error });
  });

  it('is ignored before a plan has loaded', () => {
    const store = newStore();
    expect(store.canImport).toBe(false);
    store.importFileText(JSON.stringify(shared()));
    expect(store.pendingImport).toBeNull();
  });
});

describe('deciding on an import', () => {
  it('replaces and saves the setup, leaves the preview, and forgets the link', async () => {
    const store = await openStore();
    const preview = { ...emptyPreview(), done: ['rent'] };
    store.updatePreview(() => preview);
    await store.openShareLink(await link(shared()));
    await store.confirmImport();

    expect(store.setup).toMatchObject({ planId: 'p1', roundingUnit: 10_000 });
    expect(Object.keys(store.setup?.categories ?? {})).toEqual(['rent', 'dining']);
    expect(loadSetup(storage, 'p1').value).toEqual(store.setup);
    expect(store.preview).toEqual(preview);
    expect(store.pendingImport).toBeNull();
    expect(session.getItem(PENDING_SHARE_KEY)).toBeNull();
  });

  it('keeps the setup when cancelled, and forgets the link', async () => {
    const store = await openStore();
    const before = store.setup;
    await store.openShareLink(await link(shared()));
    await store.dismissImport();
    expect(store.setup).toBe(before);
    expect(loadSetup(storage, 'p1').value).toEqual(defaultSetup('p1'));
    expect(store.pendingImport).toBeNull();
    expect(session.getItem(PENDING_SHARE_KEY)).toBeNull();
  });

  it('forgets a link that could not be read once it is dismissed', async () => {
    const store = await openStore();
    await store.openShareLink('#setup=%%%');
    await store.dismissImport();
    expect(store.pendingImport).toBeNull();
    expect(session.getItem(PENDING_SHARE_KEY)).toBeNull();
    expect(store.linkWaiting).toBe(false);
  });

  it('saves over a saved setup that could not be read, since the user chose to replace it', async () => {
    storage.setItem('bb:setup:p1', 'not json');
    const store = await openStore();
    expect(store.loadProblems.setup).toBe('corrupt');
    store.updateSetup((setup) => ({ ...setup, roundingUnit: 5_000 }));
    expect(store.paused.setup).toBe(true);
    store.importFileText(JSON.stringify(shared()));
    await store.confirmImport();
    expect(store.loadProblems.setup).toBeNull();
    expect(store.paused.setup).toBe(false);
    expect(loadSetup(storage, 'p1').problem).toBeNull();
  });

  it('keeps the import on screen and flags it unsaved when the save fails', async () => {
    storage = new FailingStorage((key, op) => key === 'bb:setup:p1' && op === 'set');
    const store = await openStore();
    store.importFileText(JSON.stringify(shared()));
    await store.confirmImport();
    expect(store.setup?.roundingUnit).toBe(10_000);
    expect(store.unsaved.setup).toBe(true);
    expect(store.pendingImport).toBeNull();
  });

  describe('with a link behind the file', () => {
    /** The setup of the link. The file holds `shared()`, with other shares. */
    const linked = (): Setup => ({ ...shared(), shares: { need: 60, want: 20, savings: 20 } });

    /** A store that asks about `file`, and holds the link behind it. */
    async function fileThenLink(file = JSON.stringify(shared())): Promise<AppStore> {
      const store = await openStore();
      store.importFileText(file);
      await store.openShareLink(await link(linked()));
      expect(store.pendingImport?.source).toBe('file');
      return store;
    }

    it('asks about the link after "Cancel", and leaves the setup', async () => {
      const store = await fileThenLink();
      const before = store.setup;
      await store.dismissImport();
      expect(store.setup).toBe(before);
      expect(store.pendingImport).toMatchObject({
        source: 'link',
        setup: { shares: linked().shares },
      });
    });

    it('asks about the link after a file that could not be read', async () => {
      const store = await fileThenLink('nope');
      await store.dismissImport();
      expect(store.pendingImport).toMatchObject({
        source: 'link',
        setup: { shares: linked().shares },
      });
    });

    it('replaces the setup with the file first, and then asks about the link', async () => {
      const store = await fileThenLink();
      const answered = store.confirmImport();
      expect(store.pendingImport).toBeNull();
      expect(store.setup).toMatchObject({ roundingUnit: 10_000, shares: shared().shares });
      expect(loadSetup(storage, 'p1').value).toEqual(store.setup);

      await answered;
      expect(store.pendingImport).toMatchObject({
        source: 'link',
        setup: { shares: linked().shares },
      });
      expect(store.setup?.shares).toEqual(shared().shares);
      await store.confirmImport();
      expect(store.setup?.shares).toEqual(linked().shares);
      expect(store.pendingImport).toBeNull();
      expect(store.linkWaiting).toBe(false);
    });

    it('keeps the setup of the file when a bug stops the read of the link', async () => {
      const store = await fileThenLink();
      vi.stubGlobal('DecompressionStream', undefined);
      try {
        await expect(store.confirmImport()).rejects.toThrow();
      } finally {
        vi.unstubAllGlobals();
      }
      expect(store.error).toEqual({ source: 'unexpected' });
      expect(store.linkWaiting).toBe(false);
      expect(loadSetup(storage, 'p1').value).toMatchObject({ shares: shared().shares });
    });
  });

  describe('when the browser refuses to forget the answered link', () => {
    async function linkThatStays(): Promise<AppStore> {
      const store = await openStore();
      await store.openShareLink(await link(shared()));
      session.removeItem = () => {
        throw new DOMException('refused', 'SecurityError');
      };
      return store;
    }

    it('shows a storage error after "Cancel"', async () => {
      const store = await linkThatStays();
      await store.dismissImport();
      expect(store.pendingImport).toBeNull();
      expect(store.error).toEqual({ source: 'storage' });
    });

    it('replaces the setup all the same, and shows a storage error', async () => {
      const store = await linkThatStays();
      await store.confirmImport();
      expect(store.setup?.roundingUnit).toBe(10_000);
      expect(loadSetup(storage, 'p1').value).toEqual(store.setup);
      expect(store.pendingImport).toBeNull();
      expect(store.error).toEqual({ source: 'storage' });
    });
  });

  it('does nothing to confirm without a readable import', async () => {
    const store = await openStore();
    savePreview(storage, 'p1', emptyPreview());
    saveSetup(storage, defaultSetup('p1'));
    const before = store.setup;
    const setItem = vi.spyOn(storage, 'setItem');
    await store.confirmImport();
    store.importFileText('nope');
    await store.confirmImport();
    expect(store.setup).toBe(before);
    expect(setItem).not.toHaveBeenCalled();
  });

  it('does nothing to confirm while no plan is open', async () => {
    const store = newStore();
    store.pendingImport = {
      source: 'file',
      ok: true,
      setup: shared(),
      dropped: 0,
      otherPlan: false,
    };
    const setItem = vi.spyOn(storage, 'setItem');
    await store.confirmImport();
    expect(store.setup).toBeNull();
    expect(setItem).not.toHaveBeenCalled();
    expect(store.pendingImport).not.toBeNull();
  });
});

describe('review fixes', () => {
  it('keeps the link in memory when sessionStorage refuses it, without failing the app', async () => {
    session = new FailingStorage((key, op) => key === PENDING_SHARE_KEY && op === 'set');
    const store = await openStore();
    await store.openShareLink(await link(shared()));
    expect(store.phase).toBe('ready');
    expect(store.error).toBeNull();
    expect(store.pendingImport).toMatchObject({ source: 'link', ok: true });
    expect(warn).toHaveBeenCalledOnce();
    expect(warn).toHaveBeenCalledWith(
      expect.objectContaining({
        event: 'share.link_not_held',
        fields: { errorName: 'QuotaExceededError' },
      }),
    );
    expect(JSON.stringify(warn.mock.calls)).not.toContain('#setup=');
  });

  it('drops an earlier held link when sessionStorage refuses a later one', async () => {
    const earlier = await link(shared());
    const later = await link({ ...shared(), shares: { need: 60, want: 20, savings: 20 } });
    session = new FailingStorage(
      (key, op, value) => key === PENDING_SHARE_KEY && op === 'set' && value === later,
    );
    session.setItem(PENDING_SHARE_KEY, earlier);
    const store = newStore();
    await store.start('');
    expect(store.linkWaiting).toBe(true);
    await store.openShareLink(later);
    // The later link is only in memory, so connecting would lose it: nothing is waiting.
    expect(store.linkWaiting).toBe(false);
    // Nor is the earlier link left to come back after connecting in place of the later one.
    expect(session.getItem(PENDING_SHARE_KEY)).toBeNull();
  });

  it('does not fail the app when sessionStorage refuses a link and then refuses to drop an earlier one', async () => {
    const later = await link({ ...shared(), shares: { need: 60, want: 20, savings: 20 } });
    session = new FailingStorage(
      (key, op, value) => key === PENDING_SHARE_KEY && op === 'set' && value === later,
    );
    session.setItem(PENDING_SHARE_KEY, await link(shared()));
    const store = newStore();
    await store.start('');
    session.removeItem = () => {
      throw new DOMException('refused', 'SecurityError');
    };
    await store.openShareLink(later);
    expect(store.phase).toBe('signed-out');
    expect(store.error).toBeNull();
    expect(store.linkWaiting).toBe(false);
    expect(warn).toHaveBeenCalledWith(
      expect.objectContaining({
        event: 'share.link_not_dropped',
        fields: { errorName: 'SecurityError' },
      }),
    );
  });

  it('starts normally when sessionStorage refuses a link opened at load', async () => {
    session = new FailingStorage((key, op) => key === PENDING_SHARE_KEY && op === 'set');
    saveToken(session, { token: 't', expiresAt: NOW + 3_600_000 });
    const store = newStore();
    await store.start(await link(shared()));
    expect(store.phase).toBe('ready');
    expect(store.pendingImport).toMatchObject({ source: 'link', ok: true });
    expect(warn).toHaveBeenCalledOnce();
    expect(warn).toHaveBeenCalledWith(
      expect.objectContaining({
        event: 'share.link_not_held',
        fields: { errorName: 'QuotaExceededError' },
      }),
    );
    expect(JSON.stringify(warn.mock.calls)).not.toContain('#setup=');
  });

  it('does not let a file import replace a link the user has not answered', async () => {
    const store = await openStore();
    await store.openShareLink(await link(shared()));
    store.importFileText(JSON.stringify(shared()));
    expect(store.pendingImport?.source).toBe('link');
  });

  it('does not let a reload replace a pending file import with a held link', async () => {
    const store = await openStore();
    store.importFileText(JSON.stringify(shared()));
    session.setItem(PENDING_SHARE_KEY, await link(shared()));
    await store.reload();
    expect(store.pendingImport?.source).toBe('file');
    // The link is still held, and is offered once the file is answered.
    await store.dismissImport();
    expect(session.getItem(PENDING_SHARE_KEY)).not.toBeNull();
    expect(store.pendingImport?.source).toBe('link');
    await store.reload();
    expect(store.pendingImport?.source).toBe('link');
  });

  it('forgets a held link whose decoding throws, so later loads are not stuck', async () => {
    const store = await openStore();
    vi.stubGlobal('DecompressionStream', undefined);
    session.setItem(PENDING_SHARE_KEY, await link(shared()));
    await expect(store.reload()).rejects.toThrow();
    vi.unstubAllGlobals();
    expect(session.getItem(PENDING_SHARE_KEY)).toBeNull();
    expect(store.linkWaiting).toBe(false);
    await store.retry();
    expect(store.phase).toBe('ready');
  });

  it('keeps a later link held when an earlier link’s decoding throws', async () => {
    const store = await openStore();
    const earlier = await link(shared());
    const later = await link({ ...shared(), shares: { need: 60, want: 20, savings: 20 } });
    // Only the first decode throws, so the later link decodes as usual.
    const Real = globalThis.DecompressionStream;
    let thrown = false;
    vi.stubGlobal(
      'DecompressionStream',
      class extends Real {
        constructor(format: CompressionFormat) {
          if (!thrown) {
            thrown = true;
            throw new TypeError('no DecompressionStream');
          }
          super(format);
        }
      },
    );
    try {
      // The later link is held before the earlier decode's failure is handled.
      const first = store.openShareLink(earlier);
      const second = store.openShareLink(later);
      await expect(first).rejects.toThrow('no DecompressionStream');
      await second;
    } finally {
      vi.unstubAllGlobals();
    }
    expect(thrown).toBe(true);
    expect(session.getItem(PENDING_SHARE_KEY)).toBe(later);
    expect(store.linkWaiting).toBe(true);
    // The throw still moves the store to the unexpected error, and the later link is offered.
    expect(store.phase).toBe('error');
    expect(store.error).toEqual({ source: 'unexpected' });
    expect(store.pendingImport?.ok === true && store.pendingImport.setup.shares.need).toBe(60);
    // Retrying clears the error and keeps the later link's question.
    await store.retry();
    expect(store.phase).toBe('ready');
    expect(store.pendingImport?.ok === true && store.pendingImport.setup.shares.need).toBe(60);
  });

  it('refuses to confirm an import prepared for another plan', async () => {
    const store = await openStore();
    const before = store.setup;
    store.pendingImport = {
      source: 'file',
      ok: true,
      setup: shared('p2'),
      dropped: 0,
      otherPlan: true,
    };
    await store.confirmImport();
    expect(store.setup).toBe(before);
    expect(storage.getItem('bb:setup:p2')).toBeNull();
  });
});

describe('a setup that waits for an answer', () => {
  it('waits from the start of a page load with a link until the user answers', async () => {
    saveToken(session, { token: 't', expiresAt: NOW + 3_600_000 });
    const held = deferred<Result<YnabCategory[], YnabError>>();
    ynab.categories.set('p1', held.promise);
    const store = newStore();
    expect(store.setupWaiting).toBe(false);
    const started = store.start(await link(shared()));
    expect(store.setupWaiting).toBe(true);
    held.resolve({ ok: true, value: [category('rent')] });
    await started;
    expect(store.pendingImport).not.toBeNull();
    expect(store.setupWaiting).toBe(true);
    await store.dismissImport();
    expect(store.setupWaiting).toBe(false);
  });

  it('waits for a link that was held before the page loaded', async () => {
    session.setItem(PENDING_SHARE_KEY, await link(shared()));
    const store = newStore();
    await store.start('');
    expect(store.setupWaiting).toBe(true);
  });

  // `app.test.ts` checks that the getter is reactive: this file runs with Svelte's server build.
  it('waits for a link that sessionStorage refused', async () => {
    session = new FailingStorage((key, op) => key === PENDING_SHARE_KEY && op === 'set');
    const store = newStore();
    await store.start(await link(shared()));
    expect(store.linkWaiting).toBe(false);
    expect(store.setupWaiting).toBe(true);
  });

  it('waits for a file, and then for the link behind it until that is answered too', async () => {
    const store = await openStore();
    store.importFileText(JSON.stringify(shared()));
    expect(store.setupWaiting).toBe(true);
    await store.openShareLink(await link(shared()));
    const answered = store.dismissImport();
    // The app still reads the link, so its question does not show yet.
    expect(store.pendingImport).toBeNull();
    expect(store.setupWaiting).toBe(true);
    await answered;
    expect(store.pendingImport?.source).toBe('link');
    expect(store.setupWaiting).toBe(true);
    await store.dismissImport();
    expect(store.setupWaiting).toBe(false);
  });
});

describe('a link waiting while signed out', () => {
  it('is waiting once a link is opened before connecting', async () => {
    const store = newStore();
    expect(store.linkWaiting).toBe(false);
    await store.start(await link(shared()));
    expect(store.phase).toBe('signed-out');
    expect(store.linkWaiting).toBe(true);
  });

  it('is waiting after a page load that finds a link held earlier in this tab', async () => {
    session.setItem(PENDING_SHARE_KEY, await link(shared()));
    const store = newStore();
    await store.start('');
    expect(store.phase).toBe('signed-out');
    expect(store.linkWaiting).toBe(true);
  });

  it('is waiting once a link arrives on the signed-out page', async () => {
    const store = newStore();
    await store.start('');
    await store.openShareLink(await link(shared()));
    expect(store.linkWaiting).toBe(true);
  });

  it('is not waiting without a link', async () => {
    const store = newStore();
    await store.start('');
    expect(store.linkWaiting).toBe(false);
  });

  it('is not waiting when sessionStorage refuses the link, since connecting would lose it', async () => {
    session = new FailingStorage((key, op) => key === PENDING_SHARE_KEY && op === 'set');
    const store = newStore();
    await store.start(await link(shared()));
    expect(store.linkWaiting).toBe(false);
  });

  it.each([
    ['replaced', (s: AppStore) => s.confirmImport()],
    ['cancelled', (s: AppStore) => s.dismissImport()],
  ])('stops waiting once the import is %s', async (_, answer) => {
    session.setItem(PENDING_SHARE_KEY, await link(shared()));
    const store = await openStore();
    expect(store.linkWaiting).toBe(true);
    await answer(store);
    expect(store.linkWaiting).toBe(false);
  });

  it('keeps waiting when deleting this device’s data does not finish, since the link may remain', async () => {
    const store = newStore();
    await store.start(await link(shared()));
    session.removeItem = () => {
      throw new DOMException('refused', 'SecurityError');
    };
    store.forgetDevice();
    expect(store.error).toEqual({ source: 'forget' });
    expect(store.linkWaiting).toBe(true);
  });

  it('stops waiting when this device’s data is deleted', async () => {
    const store = newStore();
    await store.start(await link(shared()));
    store.forgetDevice();
    expect(store.linkWaiting).toBe(false);
  });
});
