import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { Blob as NodeBlob } from 'node:buffer';
import { afterEach, assert, beforeEach, describe, expect, it, vi } from 'vitest';
import { decodeShareFragment } from '../lib/setup/share';
import { fullSetup } from '../lib/setup/test-fixtures';
import ShareSetup from './ShareSetup.svelte';

// share.ts feeds CompressionStream from Blob.stream(), which jsdom's Blob lacks; Node's has it.
beforeEach(() => {
  vi.stubGlobal('Blob', NodeBlob);
});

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
const send = () => fireEvent.click(screen.getByRole('button', { name: 'Send setup' }));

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
    expect(data.url.startsWith(`${location.origin}${location.pathname}#setup=`)).toBe(true);
    expect(await setupIn(data.url)).toEqual(fullSetup('p1'));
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
  });

  it('shows the link to copy by hand when copying fails', async () => {
    stubNavigator('clipboard', { writeText: () => Promise.reject(new Error('denied')) });
    shareSetup();
    await send();
    const field = await screen.findByRole('textbox', { name: 'Setup link' });
    expect(status()).toBe('Could not copy the link. Copy it from the field below.');
    expect(await setupIn((field as HTMLInputElement).value)).toEqual(fullSetup('p1'));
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
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:setup');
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
  });

  it('turns off importing until the plan has loaded', () => {
    shareSetup(false);
    expect(screen.getByLabelText('Import file')).toHaveProperty('disabled', true);
  });
});
