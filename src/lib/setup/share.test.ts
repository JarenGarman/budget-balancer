// @vitest-environment node
// share.ts feeds CompressionStream from Blob.stream(), which jsdom's Blob lacks; browsers and
// Node have it.
import { describe, expect, it } from 'vitest';
import type { Setup } from '../domain/types';
import { defaultSetup } from './setup-schema';
import {
  decodeShareFragment,
  encodeShareFragment,
  reconcile,
  setupFromFileText,
  setupToFile,
  isShareLink,
} from './share';
import { fullIncomeSource, fullSetup } from './test-fixtures';
import { milli } from '../money';

/** Packs raw bytes the way a share link does, so tests can build hostile links. */
async function fragmentForBytes(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate-raw'));
  const packed = new Uint8Array(await new Response(stream).arrayBuffer());
  let binary = '';
  for (const b of packed) binary += String.fromCharCode(b);
  const b64 = btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
  return `setup=${b64}`;
}

/** Encodes any value the way a share link does. */
function fragmentFor(value: unknown): Promise<string> {
  return fragmentForBytes(new TextEncoder().encode(JSON.stringify(value)));
}

describe('share link', () => {
  it('round-trips a full setup', async () => {
    const fragment = await encodeShareFragment(fullSetup());
    expect(await decodeShareFragment(fragment)).toEqual({ ok: true, value: fullSetup() });
  });

  it('carries the unranked mark through a link and a file', async () => {
    const s = fullSetup();
    s.categories.summer = {
      tag: 'savings',
      tier: 'B',
      locked: false,
      minimumPerPeriod: milli(0),
      unranked: true,
    };
    expect(await decodeShareFragment(await encodeShareFragment(s))).toEqual({ ok: true, value: s });
    expect(setupFromFileText(await setupToFile(s).text())).toEqual({ ok: true, value: s });
  });

  it('accepts the fragment with its leading #', async () => {
    const fragment = await encodeShareFragment(fullSetup());
    expect(await decodeShareFragment(`#${fragment}`)).toEqual({ ok: true, value: fullSetup() });
  });

  it('uses only URL-safe characters after "setup="', async () => {
    const fragment = await encodeShareFragment(fullSetup());
    expect(fragment).toMatch(/^setup=[A-Za-z0-9_-]+$/);
  });

  it.each([
    ['empty', ''],
    ['without the setup= prefix', 'token=abc'],
    ['random text', 'setup=hello-world'],
    ['not base64url', 'setup=***'],
    ['an empty payload', 'setup='],
    ['a base64 length no text can have', 'setup=AAAAA'],
  ])('rejects a fragment that is %s as corrupt', async (_, hash) => {
    expect(await decodeShareFragment(hash)).toEqual({ ok: false, error: 'corrupt' });
  });

  it('rejects compressed text that is not JSON as corrupt', async () => {
    const fragment = await fragmentForBytes(new TextEncoder().encode('not json'));
    expect(await decodeShareFragment(fragment)).toEqual({ ok: false, error: 'corrupt' });
  });

  it('rejects a valid setup with a byte that is not UTF-8 as corrupt', async () => {
    // Without a fatal decoder the bad byte would become U+FFFD and the setup would import.
    const bytes = new TextEncoder().encode(JSON.stringify(fullSetup()));
    bytes[new TextDecoder().decode(bytes).indexOf('Teacher')] = 0xff;
    expect(await decodeShareFragment(await fragmentForBytes(bytes))).toEqual({
      ok: false,
      error: 'corrupt',
    });
  });

  it('rejects a link cut short, as a messaging app might, as corrupt', async () => {
    const fragment = await encodeShareFragment(fullSetup());
    const cut = fragment.slice(0, Math.floor(fragment.length * 0.7));
    expect(await decodeShareFragment(cut)).toEqual({ ok: false, error: 'corrupt' });
  });

  it('round-trips text outside ASCII', async () => {
    const s = { ...fullSetup(), incomeSources: [{ ...fullIncomeSource(), name: 'Café 💰' }] };
    expect(await decodeShareFragment(await encodeShareFragment(s))).toEqual({ ok: true, value: s });
    expect(setupFromFileText(await setupToFile(s).text())).toEqual({ ok: true, value: s });
  });

  it('rejects a payload that inflates past the size limit as corrupt', async () => {
    const huge = { ...fullSetup(), padding: 'x'.repeat(2 * 1024 * 1024) };
    expect(await decodeShareFragment(await fragmentFor(huge))).toEqual({
      ok: false,
      error: 'corrupt',
    });
  });

  it('rejects version 2 as unsupported', async () => {
    const fragment = await fragmentFor({ ...fullSetup(), version: 2 });
    expect(await decodeShareFragment(fragment)).toEqual({
      ok: false,
      error: 'unsupported_version',
    });
  });

  it('rejects negative paychecks as invalid', async () => {
    const s = { ...fullSetup(), incomeSources: [{ ...fullIncomeSource(), paychecksPerYear: -1 }] };
    expect(await decodeShareFragment(await fragmentFor(s))).toEqual({
      ok: false,
      error: 'invalid',
    });
  });
});

describe('writing a setup', () => {
  const invalid = { ...fullSetup(), shares: { need: 100, want: 100, savings: 100 } };
  const withExtra = { ...fullSetup(), token: 'secret' } as never;

  it('refuses an invalid setup', async () => {
    await expect(encodeShareFragment(invalid)).rejects.toThrow(RangeError);
    expect(() => setupToFile(invalid)).toThrow(RangeError);
  });

  it('carries only the fields of a setup', async () => {
    const decoded = await decodeShareFragment(await encodeShareFragment(withExtra));
    expect(decoded).toEqual({ ok: true, value: fullSetup() });
    expect(await setupToFile(withExtra).text()).not.toContain('secret');
  });
});

describe('setup file', () => {
  it('is pretty-printed JSON', async () => {
    const file = setupToFile(fullSetup());
    expect(file.type).toBe('application/json');
    const text = await file.text();
    expect(text).toBe(JSON.stringify(fullSetup(), null, 2));
  });

  it('round-trips a full setup', async () => {
    const text = await setupToFile(fullSetup()).text();
    expect(setupFromFileText(text)).toEqual({ ok: true, value: fullSetup() });
  });

  it('rejects text that is not JSON as corrupt', () => {
    expect(setupFromFileText('<html>')).toEqual({ ok: false, error: 'corrupt' });
  });

  it('rejects version 2 as unsupported', () => {
    const text = JSON.stringify({ ...fullSetup(), version: 2 });
    expect(setupFromFileText(text)).toEqual({ ok: false, error: 'unsupported_version' });
  });

  it('rejects an invalid setup', () => {
    const text = JSON.stringify({ ...fullSetup(), weights: {} });
    expect(setupFromFileText(text)).toEqual({ ok: false, error: 'invalid' });
  });
});

describe('reconcile', () => {
  it('drops and counts category ids that no longer exist (Review Focus 3)', () => {
    const s = fullSetup();
    const live = ['rent', 'dining', 'new-category'];
    const { setup, dropped } = reconcile(s, 'plan-1', live);
    expect(dropped).toBe(3);
    expect(Object.keys(setup.categories).sort()).toEqual(['dining', 'rent']);
    expect(setup.categories.rent).toEqual(s.categories.rent);
  });

  it('keeps everything else and does not change its input', () => {
    const s = fullSetup();
    const { setup } = reconcile(s, 'plan-1', []);
    expect(setup).toEqual({ ...fullSetup(), categories: {} });
    expect(s).toEqual(fullSetup());
  });

  it('drops nothing when every id is live', () => {
    const s: Setup = fullSetup();
    expect(reconcile(s, 'plan-1', Object.keys(s.categories))).toEqual({ setup: s, dropped: 0 });
  });

  it('moves a setup made on another plan to the current plan', () => {
    const { setup } = reconcile(fullSetup('plan-a'), 'plan-b', ['rent']);
    expect(setup.planId).toBe('plan-b');
    expect(Object.keys(setup.categories)).toEqual(['rent']);
  });

  it('handles an empty setup', () => {
    expect(reconcile(defaultSetup('p'), 'p', ['a'])).toEqual({
      setup: defaultSetup('p'),
      dropped: 0,
    });
  });
});

describe('isShareLink', () => {
  it.each(['#setup=abc', 'setup=abc', '#setup='])('is true for %j', (hash) => {
    expect(isShareLink(hash)).toBe(true);
  });

  it.each(['', '#', '#access_token=t', '#notes', '#xsetup=abc'])('is false for %j', (hash) => {
    expect(isShareLink(hash)).toBe(false);
  });
});
