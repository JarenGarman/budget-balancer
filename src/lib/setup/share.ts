/**
 * Moves a setup between devices by link or file (spec §5.9, ADR 0004).
 *
 * A share link carries the setup in the URL fragment, which browsers never send to a server:
 * `setup=` + base64url(deflate-raw(JSON)). A setup file holds the same JSON, pretty-printed.
 * Both are validated with {@link parseSetup} on the way in.
 *
 * Both write only the setup's own fields (they go through the schema first), so the token, the
 * preview or any other property of the object passed in is never shared. Whether to import a
 * setup made on another plan, and whether to replace this device's setup, is the caller's
 * question to ask the user.
 *
 * Callers should check {@link isShareLink} before calling {@link decodeShareFragment}, so an
 * ordinary anchor is not reported as a corrupt link.
 */
import type { Setup } from '../domain/types';
import type { Result } from '../result';
import { parseSetup, setupToJson, type SetupError } from './setup-schema';

/** Why a share link or setup file was rejected. See {@link SetupError}. */
export type ShareError = SetupError;

const PREFIX = 'setup=';

/**
 * The most bytes a link may inflate to. A real setup is a few kilobytes; deflate can expand
 * about 1000-fold, so without a cap a long link could make the page allocate gigabytes.
 */
const MAX_INFLATED_BYTES = 1024 * 1024;

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

/** Bytes from base64url text, or `null` if the text is not base64url. */
function fromBase64Url(text: string): Uint8Array<ArrayBuffer> | null {
  if (!/^[A-Za-z0-9_-]*$/.test(text)) return null;
  let binary: string;
  try {
    binary = atob(text.replaceAll('-', '+').replaceAll('_', '/'));
  } catch {
    // `atob` rejects a length that no base64 text can have; the caller reports `corrupt`.
    return null;
  }
  return Uint8Array.from(binary, (c) => c.charCodeAt(0));
}

async function deflate(bytes: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer>> {
  const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/**
 * Inflates `bytes` and decodes them as UTF-8. Returns `null` if they are not valid deflate-raw
 * data, not valid UTF-8, or inflate past {@link MAX_INFLATED_BYTES}.
 */
async function inflateText(bytes: Uint8Array<ArrayBuffer>): Promise<string | null> {
  const reader = new Blob([bytes])
    .stream()
    .pipeThrough(new DecompressionStream('deflate-raw'))
    .getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_INFLATED_BYTES) {
        await reader.cancel();
        return null;
      }
      chunks.push(value);
    }
  } catch {
    // Bad compressed data errors the stream; the caller reports `corrupt`.
    return null;
  }
  const all = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    all.set(c, offset);
    offset += c.byteLength;
  }
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(all);
  } catch {
    return null;
  }
}

/** Text that is not JSON is `corrupt`; otherwise what {@link parseSetup} returns. */
function parseSetupText(text: string): Result<Setup, ShareError> {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return { ok: false, error: 'corrupt' };
  }
  return parseSetup(json);
}

/** Whether a URL fragment (with or without its `#`) is a share link. */
export function isShareLink(hash: string): boolean {
  return (hash.startsWith('#') ? hash.slice(1) : hash).startsWith(PREFIX);
}

/**
 * The URL fragment (without `#`) that carries `s` in a share link.
 *
 * @throws RangeError (as a rejected promise) if `s` is not a valid setup.
 */
export async function encodeShareFragment(s: Setup): Promise<string> {
  const packed = await deflate(new TextEncoder().encode(setupToJson(s)));
  return `${PREFIX}${toBase64Url(packed)}`;
}

/**
 * Reads a setup from a share link's fragment, with or without its leading `#`.
 *
 * @returns `corrupt` if the fragment is anything but `setup=` followed by base64url
 * deflate-raw UTF-8 JSON, or inflates past {@link MAX_INFLATED_BYTES}; otherwise what
 * {@link parseSetup} returns.
 */
export async function decodeShareFragment(hash: string): Promise<Result<Setup, ShareError>> {
  const fragment = hash.startsWith('#') ? hash.slice(1) : hash;
  if (!fragment.startsWith(PREFIX)) return { ok: false, error: 'corrupt' };
  const bytes = fromBase64Url(fragment.slice(PREFIX.length));
  if (bytes === null) return { ok: false, error: 'corrupt' };
  const text = await inflateText(bytes);
  if (text === null) return { ok: false, error: 'corrupt' };
  return parseSetupText(text);
}

/**
 * The setup as a pretty-printed JSON file, for export and backup.
 *
 * @throws RangeError if `s` is not a valid setup.
 */
export function setupToFile(s: Setup): Blob {
  return new Blob([setupToJson(s, 2)], { type: 'application/json' });
}

/**
 * Reads a setup from a setup file's text.
 *
 * @returns `corrupt` if the text is not JSON; otherwise what {@link parseSetup} returns.
 */
export function setupFromFileText(text: string): Result<Setup, ShareError> {
  return parseSetupText(text);
}

/**
 * Prepares an imported setup for the plan it is imported into: sets its `planId` to `planId`, and
 * drops category settings whose IDs are not in `liveCategoryIds` (deleted in YNAB, or from a setup
 * made on another plan), counting them so the UI can say how many no longer apply.
 *
 * Returns a shallow copy; `s` is not changed.
 */
export function reconcile(
  s: Setup,
  planId: string,
  liveCategoryIds: readonly string[],
): { setup: Setup; dropped: number } {
  const live = new Set(liveCategoryIds);
  const kept = Object.entries(s.categories).filter(([id]) => live.has(id));
  const dropped = Object.keys(s.categories).length - kept.length;
  return { setup: { ...s, planId, categories: Object.fromEntries(kept) }, dropped };
}
