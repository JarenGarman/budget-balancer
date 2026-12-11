import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { flushSync } from 'svelte';
import { Blob as NodeBlob } from 'node:buffer';
import {
  afterEach,
  assert,
  beforeEach,
  describe,
  expect,
  it,
  onTestFinished,
  vi,
  type MockInstance,
} from 'vitest';
import { decodeShareFragment } from '../lib/setup/share';
import { fullSetup } from '../lib/setup/test-fixtures';
import type { Setup } from '../lib/domain/types';
import ShareSetup from './ShareSetup.svelte';
import { milli } from '../lib/money';

/** `console.warn`, where the logger writes, captured without printing. */
let warn: MockInstance<typeof console.warn>;

// share.ts feeds CompressionStream from Blob.stream(), which jsdom's Blob lacks; Node's has it.
beforeEach(() => {
  vi.stubGlobal('Blob', NodeBlob);
  warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});

/** Expects exactly one log entry, `event` with `errorName`, and no setup data in it. */
function expectOneLog(event: string, errorName: string): void {
  expect(warn).toHaveBeenCalledOnce();
  expect(warn).toHaveBeenCalledWith(expect.objectContaining({ event, fields: { errorName } }));
  expect(JSON.stringify(warn.mock.calls)).not.toContain('setup=');
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  for (const key of ['share', 'clipboard'] as const) {
    Reflect.deleteProperty(navigator, key);
  }
  // jsdom has neither; the export test adds them.
  Reflect.deleteProperty(URL, 'createObjectURL');
  Reflect.deleteProperty(URL, 'revokeObjectURL');
});

function stubNavigator(key: 'share' | 'clipboard', value: unknown): void {
  Object.defineProperty(navigator, key, { value, configurable: true });
}

function shareSetup(canImport = true) {
  const onimport = vi.fn();
  render(ShareSetup, { props: { setup: fullSetup('p1'), canImport, onimport } });
  return { onimport };
}

const status = () => screen.getByRole('status').textContent.trim();
const sendButton = () => screen.getByRole('button', { name: 'Send setup' });

/** Waits until the link is ready (it is built ahead of the click), then presses Send setup. */
async function send(): Promise<void> {
  await waitFor(() => {
    expect(sendButton().getAttribute('aria-disabled')).toBe('false');
  });
  await fireEvent.click(sendButton());
}

/** The setup a share link carries. */
async function setupIn(url: string) {
  const result = await decodeShareFragment(new URL(url).hash);
  return result.ok ? result.value : result.error;
}

describe('ShareSetup', () => {
  it('warns that the link and file hold the household’s income', () => {
    shareSetup();
    expect(screen.getByText(/hold your income/)).toBeTruthy();
  });

  it('opens the share sheet with a link to this page carrying the setup', async () => {
    const share = vi.fn(() => Promise.resolve());
    stubNavigator('share', share);
    shareSetup();
    await send();
    await waitFor(() => {
      expect(share).toHaveBeenCalledOnce();
    });
    const [data] = share.mock.calls[0] as unknown as [{ url: string }];
    expect(data.url.startsWith(`${location.origin}/#setup=`)).toBe(true);
    expect(await setupIn(data.url)).toEqual(fullSetup('p1'));
  });

  it('links to the site root even when the app was opened on another path', async () => {
    history.pushState(null, '', '/some/deep/link');
    onTestFinished(() => {
      history.pushState(null, '', '/');
    });
    const share = vi.fn(() => Promise.resolve());
    stubNavigator('share', share);
    shareSetup();
    await send();
    await waitFor(() => {
      expect(share).toHaveBeenCalledOnce();
    });
    const [data] = share.mock.calls[0] as unknown as [{ url: string }];
    expect(data.url.startsWith(`${location.origin}/#setup=`)).toBe(true);
  });

  it('says nothing when the share sheet is closed without sharing', async () => {
    stubNavigator('share', () => Promise.reject(new DOMException('cancelled', 'AbortError')));
    const writeText = vi.fn(() => Promise.resolve());
    stubNavigator('clipboard', { writeText });
    shareSetup();
    await send();
    await Promise.resolve();
    expect(writeText).not.toHaveBeenCalled();
    expect(status()).toBe('');
    expect(warn).not.toHaveBeenCalled();
  });

  it('copies the link when the browser cannot share', async () => {
    const writeText = vi.fn(() => Promise.resolve());
    stubNavigator('clipboard', { writeText });
    shareSetup();
    await send();
    await waitFor(() => {
      expect(status()).toBe('Link copied. Paste it into a message to the other phone.');
    });
    const [url] = writeText.mock.calls[0] as unknown as [string];
    expect(await setupIn(url)).toEqual(fullSetup('p1'));
  });

  it('copies the link when sharing fails', async () => {
    stubNavigator('share', () => Promise.reject(new DOMException('no', 'NotAllowedError')));
    const writeText = vi.fn(() => Promise.resolve());
    stubNavigator('clipboard', { writeText });
    shareSetup();
    await send();
    await waitFor(() => {
      expect(writeText).toHaveBeenCalledOnce();
    });
    expectOneLog('share.sheet_failed', 'NotAllowedError');
  });

  it('shows the link to copy by hand when copying fails', async () => {
    stubNavigator('clipboard', {
      writeText: () => Promise.reject(new DOMException('denied', 'NotAllowedError')),
    });
    shareSetup();
    await send();
    const field = await screen.findByRole('textbox', { name: 'Setup link' });
    expect(status()).toBe('Could not copy the link. Copy it from the field below.');
    expect(await setupIn((field as HTMLInputElement).value)).toEqual(fullSetup('p1'));
    expectOneLog('share.copy_failed', 'NotAllowedError');
  });

  it('downloads the setup as a file', async () => {
    const createObjectURL = vi.fn<(blob: Blob) => string>(() => 'blob:setup');
    const revokeObjectURL = vi.fn();
    Object.assign(URL, { createObjectURL, revokeObjectURL });
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      expect(this.download).toBe('budget-balancer-setup.json');
      expect(this.href).toBe('blob:setup');
    });
    shareSetup();
    await fireEvent.click(screen.getByRole('button', { name: 'Export file' }));
    expect(click).toHaveBeenCalledOnce();
    const file = createObjectURL.mock.calls[0]?.[0];
    assert(file !== undefined);
    expect(JSON.parse(await file.text())).toEqual(fullSetup('p1'));
  });

  it('reads a chosen file and offers it for import', async () => {
    const { onimport } = shareSetup();
    const input = screen.getByLabelText('Import file');
    expect(input.getAttribute('accept')).toBe('application/json,.json');
    const file = new File(['{"version":1}'], 'budget-balancer-setup.json');
    await fireEvent.change(input, { target: { files: [file] } });
    await waitFor(() => {
      expect(onimport).toHaveBeenCalledWith('{"version":1}');
    });
  });

  it('says when a chosen file cannot be read', async () => {
    const { onimport } = shareSetup();
    const file = new File(['x'], 'setup.json');
    vi.spyOn(file, 'text').mockRejectedValue(new DOMException('gone', 'NotReadableError'));
    await fireEvent.change(screen.getByLabelText('Import file'), { target: { files: [file] } });
    await waitFor(() => {
      expect(status()).toBe('Could not read that file.');
    });
    expect(onimport).not.toHaveBeenCalled();
    expectOneLog('share.file_unreadable', 'NotReadableError');
  });

  it('calls the share sheet within the click, so Safari still counts it as a tap', async () => {
    const share = vi.fn(() => Promise.resolve());
    stubNavigator('share', share);
    shareSetup();
    await waitFor(() => {
      expect(sendButton().getAttribute('aria-disabled')).toBe('false');
    });
    sendButton().click();
    expect(share).toHaveBeenCalledOnce();
  });

  it('says the link is still being made if pressed before it is ready', () => {
    const share = vi.fn(() => Promise.resolve());
    stubNavigator('share', share);
    shareSetup();
    expect(sendButton().getAttribute('aria-disabled')).toBe('true');
    sendButton().click();
    flushSync();
    expect(share).not.toHaveBeenCalled();
    expect(status()).toBe('The link is still being made. Try again in a moment.');
  });

  it('says so when the link cannot be made', async () => {
    vi.stubGlobal('CompressionStream', undefined);
    const share = vi.fn(() => Promise.resolve());
    stubNavigator('share', share);
    shareSetup();
    await waitFor(() => {
      expect(status()).toBe('Could not make a link in this browser. Use Export file instead.');
    });
    sendButton().click();
    expect(share).not.toHaveBeenCalled();
    expect(status()).toBe('Could not make a link in this browser. Use Export file instead.');
    expectOneLog('share.link_not_made', 'TypeError');
  });

  it('logs only the class name when the schema refuses the setup, not the category it names', async () => {
    const setup = fullSetup('p1');
    const refused: Setup = {
      ...setup,
      categories: {
        ...setup.categories,
        'cat-7f3a-private': { tier: 'B', locked: false, minimumPerPeriod: milli(-1) },
      },
    };
    render(ShareSetup, { props: { setup: refused, canImport: true, onimport: vi.fn() } });
    await waitFor(() => {
      expect(status()).toBe('Could not make a link in this browser. Use Export file instead.');
    });
    expectOneLog('share.link_not_made', 'RangeError');
    expect(JSON.stringify(warn.mock.calls)).not.toContain('cat-7f3a-private');
  });

  it('keeps the download link alive until the download has had time to start', async () => {
    vi.useFakeTimers();
    try {
      const revokeObjectURL = vi.fn();
      Object.assign(URL, { createObjectURL: () => 'blob:setup', revokeObjectURL });
      vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
      shareSetup();
      await fireEvent.click(screen.getByRole('button', { name: 'Export file' }));
      expect(revokeObjectURL).not.toHaveBeenCalled();
      vi.advanceTimersByTime(40_000);
      expect(revokeObjectURL).toHaveBeenCalledWith('blob:setup');
    } finally {
      vi.useRealTimers();
    }
  });

  it('refuses a file too large to be a setup file without reading it', async () => {
    const { onimport } = shareSetup();
    const file = new File([new Uint8Array(1024 * 1024 + 1)], 'big.json');
    const text = vi.spyOn(file, 'text');
    await fireEvent.change(screen.getByLabelText('Import file'), { target: { files: [file] } });
    expect(status()).toBe('That file is too large to be a setup file.');
    expect(text).not.toHaveBeenCalled();
    expect(onimport).not.toHaveBeenCalled();
  });

  it('does nothing when the file picker is closed without a file', async () => {
    const { onimport } = shareSetup();
    await fireEvent.change(screen.getByLabelText('Import file'), { target: { files: [] } });
    expect(onimport).not.toHaveBeenCalled();
    expect(status()).toBe('');
  });

  it('turns off importing until the plan has loaded', () => {
    shareSetup(false);
    expect(screen.getByLabelText('Import file')).toHaveProperty('disabled', true);
  });
});
