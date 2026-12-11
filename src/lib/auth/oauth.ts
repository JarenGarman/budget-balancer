/**
 * YNAB OAuth implicit grant with the `read-only` scope (see ADR 0002).
 *
 * From the YNAB API docs, "OAuth Applications" (https://api.ynab.com/, 2026-12-05): the
 * authorize URL takes `client_id`, `redirect_uri`, `response_type=token`, and optional `scope`
 * and `state`; YNAB returns `access_token` in the URL fragment; tokens expire 2 hours after
 * they are granted. The YNAB docs do not show the rest of the redirect, so it follows RFC 6749
 * §4.2.2 and §4.2.2.1: `state` is returned as sent, and a refusal comes back as
 * `error=access_denied`. A real login has not yet confirmed either.
 *
 * The app passes `sessionStorage` wherever a `Storage` is taken; tests pass a fake. Functions
 * that write to it throw what `Storage` throws (for example `QuotaExceededError`). Only a
 * discarded corrupt or invalid token is logged, by reason alone; no log entry or error carries
 * the token.
 */
import * as v from 'valibot';
import { log } from '../log';
import type { Result } from '../result';

const AUTHORIZE_URL = 'https://app.ynab.com/oauth/authorize';
const STATE_KEY = 'bb.oauth.state';
export const TOKEN_KEY = 'bb.oauth.token';
/** YNAB documents a 2-hour lifetime but does not promise `expires_in` in the fragment. */
const DEFAULT_LIFETIME_S = 7200;

/**
 * Why a callback was rejected.
 *
 * - `state_mismatch`: no login was started in this tab, or the fragment's `state` is missing or
 *   different (possibly a forged redirect).
 * - `access_denied`: the user refused access on YNAB.
 * - `malformed`: any other OAuth `error` (such as `server_error`), or no usable `access_token` or
 *   `expires_in`.
 */
export type AuthError = 'state_mismatch' | 'access_denied' | 'malformed';

const StoredTokenSchema = v.object({
  token: v.pipe(v.string(), v.minLength(1)),
  expiresAt: v.pipe(v.number(), v.finite()),
});

/**
 * An access token and the epoch milliseconds at which the app expects it to stop working. That
 * is a local estimate: YNAB can still answer 401 sooner.
 */
export type StoredToken = Readonly<v.InferOutput<typeof StoredTokenSchema>>;

/** The YNAB authorize URL for a read-only implicit grant. */
export function buildAuthorizeUrl(clientId: string, redirectUri: string, state: string): string {
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: 'token',
    scope: 'read-only',
    state,
  });
  return `${AUTHORIZE_URL}?${params.toString()}`;
}

/**
 * Reads the fragment YNAB redirects back with.
 *
 * `expectedState` is what {@link consumeLoginState} returned. State is checked first, before an
 * error or token is read, so a redirect without that state is always a `state_mismatch`. A
 * missing saved state (no login was started in this tab) also fails.
 *
 * `expires_in`, when present, must be a positive whole number of seconds; it is capped at the
 * documented 2 hours, which is also the lifetime when it is absent. `expiresAt` is `nowMs` plus
 * that lifetime.
 */
export function parseAuthCallback(
  hash: string,
  expectedState: string | null,
  nowMs: number,
): Result<StoredToken, AuthError> {
  const params = new URLSearchParams(hash.startsWith('#') ? hash.slice(1) : hash);

  const state = params.get('state');
  if (expectedState === null || expectedState === '' || state !== expectedState) {
    return { ok: false, error: 'state_mismatch' };
  }

  const error = params.get('error');
  if (error !== null) {
    return { ok: false, error: error === 'access_denied' ? 'access_denied' : 'malformed' };
  }

  const token = params.get('access_token');
  if (token === null || token === '') return { ok: false, error: 'malformed' };

  const expiresIn = params.get('expires_in');
  let lifetimeS = DEFAULT_LIFETIME_S;
  if (expiresIn !== null) {
    const seconds = /^[1-9]\d*$/.test(expiresIn) ? Number(expiresIn) : NaN;
    if (!Number.isSafeInteger(seconds)) return { ok: false, error: 'malformed' };
    // Never trust a lifetime past the documented one: a 401 would arrive first anyway.
    lifetimeS = Math.min(seconds, DEFAULT_LIFETIME_S);
  }

  return { ok: true, value: { token, expiresAt: nowMs + lifetimeS * 1000 } };
}

/**
 * Starts login: saves a fresh `state` in `storage`, then sends the browser to YNAB. YNAB
 * redirects back to the site root (`origin` + `/`), which must be a registered redirect URI. Not
 * this page's path: every path serves the app, but only the root is registered.
 */
export function beginLogin(
  storage: Storage,
  location: Pick<Location, 'assign' | 'origin'>,
  clientId: string,
  randomState: () => string = () => crypto.randomUUID(),
): void {
  const state = randomState();
  storage.setItem(STATE_KEY, state);
  location.assign(buildAuthorizeUrl(clientId, `${location.origin}/`, state));
}

/**
 * Whether a URL fragment is an OAuth redirect from YNAB: it holds `access_token`, `error` or
 * `state`. Only then may the app call {@link consumeLoginState} and {@link parseAuthCallback}; any
 * other fragment (such as a `#setup=` share link) belongs to someone else.
 */
export function isOAuthResponse(hash: string): boolean {
  const params = new URLSearchParams(hash.startsWith('#') ? hash.slice(1) : hash);
  return params.has('access_token') || params.has('error') || params.has('state');
}

/**
 * Returns the `state` saved by {@link beginLogin} and removes it, so one state is accepted at
 * most once. Returns `null` when none is saved.
 *
 * Call it only when the URL fragment holds an OAuth response (`access_token`, `error` or
 * `state`). Called on an ordinary page load, it would throw away the state of a login still in
 * progress in this tab.
 */
export function consumeLoginState(storage: Storage): string | null {
  const state = storage.getItem(STATE_KEY);
  storage.removeItem(STATE_KEY);
  return state;
}

/** Saves the token for this tab's session. */
export function saveToken(storage: Storage, t: StoredToken): void {
  storage.setItem(TOKEN_KEY, JSON.stringify({ token: t.token, expiresAt: t.expiresAt }));
}

/**
 * The saved token, or `null` if none is saved or it has expired (`nowMs >= expiresAt`). An
 * expired entry, or one that is not a valid token, is removed and treated as none. Only the
 * second is logged (`auth.stored_token_discarded`, with the reason and never the entry).
 */
export function loadToken(storage: Storage, nowMs: number): StoredToken | null {
  const raw = storage.getItem(TOKEN_KEY);
  if (raw === null) return null;

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    // A corrupt entry is the same as no token: the user connects again. Removed so it cannot
    // linger. The log names only the reason, because the entry may hold a token.
    clearToken(storage);
    log('warn', 'auth.stored_token_discarded', { reason: 'not_json' });
    return null;
  }
  const result = v.safeParse(StoredTokenSchema, parsed);
  if (!result.success) {
    clearToken(storage);
    log('warn', 'auth.stored_token_discarded', { reason: 'invalid' });
    return null;
  }
  if (nowMs >= result.output.expiresAt) {
    // A dead bearer token has no use; do not leave it in storage until the tab closes.
    clearToken(storage);
    return null;
  }
  return result.output;
}

/** Removes the saved token. */
export function clearToken(storage: Storage): void {
  storage.removeItem(TOKEN_KEY);
}
