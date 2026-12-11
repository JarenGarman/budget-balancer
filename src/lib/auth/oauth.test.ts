import { describe, expect, it, onTestFinished, vi } from 'vitest';
import {
  beginLogin,
  buildAuthorizeUrl,
  clearToken,
  consumeLoginState,
  isOAuthResponse,
  loadToken,
  parseAuthCallback,
  saveToken,
} from './oauth';

/** An in-memory `Storage`, so tests never touch the real `sessionStorage`. */
class FakeStorage implements Storage {
  private readonly items = new Map<string, string>();
  get length(): number {
    return this.items.size;
  }
  clear(): void {
    this.items.clear();
  }
  getItem(key: string): string | null {
    return this.items.get(key) ?? null;
  }
  key(index: number): string | null {
    return [...this.items.keys()][index] ?? null;
  }
  removeItem(key: string): void {
    this.items.delete(key);
  }
  setItem(key: string, value: string): void {
    this.items.set(key, value);
  }
}

describe('buildAuthorizeUrl', () => {
  const url = new URL(buildAuthorizeUrl('cid', 'https://bb.example/app/?x=1', 'xyz'));

  it('points at the YNAB authorize endpoint', () => {
    expect(`${url.origin}${url.pathname}`).toBe('https://app.ynab.com/oauth/authorize');
  });

  it('asks for an implicit grant with the read-only scope', () => {
    expect(url.searchParams.get('response_type')).toBe('token');
    expect(url.searchParams.get('scope')).toBe('read-only');
  });

  it('carries the client id, state and encoded redirect uri', () => {
    expect(url.searchParams.get('client_id')).toBe('cid');
    expect(url.searchParams.get('state')).toBe('xyz');
    expect(url.searchParams.get('redirect_uri')).toBe('https://bb.example/app/?x=1');
    expect(url.search).toContain('redirect_uri=https%3A%2F%2Fbb.example%2Fapp%2F%3Fx%3D1');
  });
});

describe('parseAuthCallback', () => {
  it('returns the token and its absolute expiry', () => {
    expect(
      parseAuthCallback(
        '#access_token=abc&token_type=bearer&expires_in=7200&state=xyz',
        'xyz',
        1000,
      ),
    ).toEqual({ ok: true, value: { token: 'abc', expiresAt: 7_201_000 } });
  });

  it('accepts a fragment without the leading #', () => {
    expect(parseAuthCallback('access_token=abc&expires_in=60&state=xyz', 'xyz', 0)).toEqual({
      ok: true,
      value: { token: 'abc', expiresAt: 60_000 },
    });
  });

  it('assumes the documented 2-hour lifetime when expires_in is absent', () => {
    expect(parseAuthCallback('#access_token=abc&state=xyz', 'xyz', 1000)).toEqual({
      ok: true,
      value: { token: 'abc', expiresAt: 7_201_000 },
    });
  });

  it('caps a lifetime longer than the documented 2 hours', () => {
    expect(parseAuthCallback('#access_token=abc&expires_in=86400&state=xyz', 'xyz', 1000)).toEqual({
      ok: true,
      value: { token: 'abc', expiresAt: 7_201_000 },
    });
  });

  it.each([
    ['a different state', '#access_token=abc&state=evil', 'xyz'],
    ['no state in the fragment', '#access_token=abc', 'xyz'],
    ['no saved state', '#access_token=abc&state=xyz', null],
    ['no state anywhere', '#access_token=abc', null],
    ['an empty saved state', '#access_token=abc&state=', ''],
    ['an empty fragment', '', 'xyz'],
  ])('rejects %s as state_mismatch', (_label, hash, expected) => {
    expect(parseAuthCallback(hash, expected, 0)).toEqual({ ok: false, error: 'state_mismatch' });
  });

  it('reports a denied request as access_denied', () => {
    expect(parseAuthCallback('#error=access_denied&state=xyz', 'xyz', 0)).toEqual({
      ok: false,
      error: 'access_denied',
    });
  });

  it('reports an error even when a token is also present', () => {
    expect(parseAuthCallback('#access_token=abc&error=access_denied&state=xyz', 'xyz', 0)).toEqual({
      ok: false,
      error: 'access_denied',
    });
  });

  it('checks state before trusting an error', () => {
    expect(parseAuthCallback('#error=access_denied&state=evil', 'xyz', 0)).toEqual({
      ok: false,
      error: 'state_mismatch',
    });
  });

  it.each([
    ['a missing token', '#token_type=bearer&state=xyz'],
    ['an empty token', '#access_token=&state=xyz'],
    ['another OAuth error', '#error=server_error&state=xyz'],
    ['a non-numeric expires_in', '#access_token=abc&expires_in=soon&state=xyz'],
    ['a zero expires_in', '#access_token=abc&expires_in=0&state=xyz'],
    ['a fractional expires_in', '#access_token=abc&expires_in=1.5&state=xyz'],
    ['an empty expires_in', '#access_token=abc&expires_in=&state=xyz'],
    ['a negative expires_in', '#access_token=abc&expires_in=-60&state=xyz'],
    ['an expires_in with trailing text', '#access_token=abc&expires_in=60abc&state=xyz'],
    [
      'an expires_in too large for a safe integer',
      `#access_token=abc&expires_in=${'9'.repeat(400)}&state=xyz`,
    ],
  ])('reports %s as malformed', (_label, hash) => {
    expect(parseAuthCallback(hash, 'xyz', 0)).toEqual({ ok: false, error: 'malformed' });
  });
});

describe('beginLogin', () => {
  it('saves a random state and redirects to the authorize URL, returning to the site root', () => {
    const storage = new FakeStorage();
    const assign = vi.fn<(url: string) => void>();
    // Any path serves the app (single-page-application fallback), but only the root is a
    // registered redirect URI.
    beginLogin(storage, { assign, origin: 'https://bb.example' }, 'cid', () => 'rnd');

    expect(assign).toHaveBeenCalledTimes(1);
    const url = new URL(assign.mock.calls[0]?.[0] ?? '');
    expect(url.searchParams.get('state')).toBe('rnd');
    expect(url.searchParams.get('redirect_uri')).toBe('https://bb.example/');
    expect(url.searchParams.get('client_id')).toBe('cid');
    expect(consumeLoginState(storage)).toBe('rnd');
  });

  it('uses crypto.randomUUID for state by default', () => {
    const storage = new FakeStorage();
    const spy = vi.spyOn(crypto, 'randomUUID').mockReturnValue('1-2-3-4-5');
    // Restores even if an assertion fails, so the mock cannot leak into later tests.
    onTestFinished(() => {
      spy.mockRestore();
    });
    beginLogin(storage, { assign: vi.fn(), origin: 'https://bb.example' }, 'cid');
    expect(consumeLoginState(storage)).toBe('1-2-3-4-5');
  });
});

describe('isOAuthResponse', () => {
  it.each([
    '#access_token=abc&state=s',
    'access_token=abc',
    '#error=access_denied&state=s',
    '#state=s',
  ])('is true for an OAuth redirect fragment: %s', (hash) => {
    expect(isOAuthResponse(hash)).toBe(true);
  });

  it.each(['', '#', '#setup=abc', '#tab=needs'])('is false for any other fragment: %s', (hash) => {
    expect(isOAuthResponse(hash)).toBe(false);
  });
});

describe('consumeLoginState', () => {
  it('returns the saved state once, then null', () => {
    const storage = new FakeStorage();
    beginLogin(storage, { assign: vi.fn(), origin: 'https://a' }, 'c', () => 's');
    expect(consumeLoginState(storage)).toBe('s');
    expect(consumeLoginState(storage)).toBeNull();
  });
});

describe('token storage', () => {
  it('loads a saved token before it expires', () => {
    const storage = new FakeStorage();
    saveToken(storage, { token: 'abc', expiresAt: 5000 });
    expect(loadToken(storage, 4999)).toEqual({ token: 'abc', expiresAt: 5000 });
  });

  it('returns null and removes the token once it has expired', () => {
    const storage = new FakeStorage();
    saveToken(storage, { token: 'abc', expiresAt: 5000 });
    expect(loadToken(storage, 5000)).toBeNull();
    expect(storage.length).toBe(0);
  });

  it('returns null when nothing is saved', () => {
    expect(loadToken(new FakeStorage(), 0)).toBeNull();
  });

  it.each([
    ['not JSON', '{abc', 'not_json'],
    ['a non-object', JSON.stringify('abc'), 'invalid'],
    ['a non-string token', JSON.stringify({ token: 1, expiresAt: 5000 }), 'invalid'],
    ['an empty token', JSON.stringify({ token: '', expiresAt: 5000 }), 'invalid'],
    ['missing expiresAt', JSON.stringify({ token: 'abc' }), 'invalid'],
    ['a null expiresAt', JSON.stringify({ token: 'abc', expiresAt: null }), 'invalid'],
    ['a string expiresAt', JSON.stringify({ token: 'abc', expiresAt: '5000' }), 'invalid'],
  ])(
    'returns null, clears and logs (without the token) an entry that is %s',
    (_label, raw, reason) => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
      onTestFinished(() => {
        warn.mockRestore();
      });
      const storage = new FakeStorage();
      saveToken(storage, { token: 'abc', expiresAt: 5000 });
      const key = storage.key(0) ?? '';
      storage.setItem(key, raw);

      expect(loadToken(storage, 0)).toBeNull();
      expect(storage.length).toBe(0);
      expect(warn).toHaveBeenCalledTimes(1);
      expect(warn).toHaveBeenCalledWith(
        expect.objectContaining({ event: 'auth.stored_token_discarded', fields: { reason } }),
      );
      expect(JSON.stringify(warn.mock.calls)).not.toContain('abc');
    },
  );

  it('does not log an expired token or a missing one: neither is a failure', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    onTestFinished(() => {
      warn.mockRestore();
    });
    const storage = new FakeStorage();
    expect(loadToken(storage, 0)).toBeNull();
    saveToken(storage, { token: 'abc', expiresAt: 5000 });
    expect(loadToken(storage, 5000)).toBeNull();
    expect(warn).not.toHaveBeenCalled();
  });

  it('clearToken removes the token', () => {
    const storage = new FakeStorage();
    saveToken(storage, { token: 'abc', expiresAt: 5000 });
    clearToken(storage);
    expect(loadToken(storage, 0)).toBeNull();
  });

  describe('keeps the login state and the token apart', () => {
    /** Storage holding a login state `s` and the token `abc`, plus the token's key. */
    function stateAndToken() {
      const storage = new FakeStorage();
      beginLogin(storage, { assign: vi.fn(), origin: 'https://a' }, 'c', () => 's');
      saveToken(storage, { token: 'abc', expiresAt: 5000 });
      const tokenKey = [0, 1]
        .map((i) => storage.key(i))
        .find((k) => storage.getItem(k ?? '') !== 's');
      return { storage, tokenKey: tokenKey ?? '' };
    }

    it('clearToken leaves the login state', () => {
      const { storage } = stateAndToken();
      clearToken(storage);
      expect(consumeLoginState(storage)).toBe('s');
    });

    it('clearing an expired token leaves the login state', () => {
      const { storage } = stateAndToken();
      expect(loadToken(storage, 5000)).toBeNull();
      expect(consumeLoginState(storage)).toBe('s');
    });

    it('clearing a corrupt token leaves the login state', () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
      onTestFinished(() => {
        warn.mockRestore();
      });
      const { storage, tokenKey } = stateAndToken();
      storage.setItem(tokenKey, '{');
      expect(loadToken(storage, 0)).toBeNull();
      expect(consumeLoginState(storage)).toBe('s');
    });

    it('consumeLoginState leaves the token', () => {
      const { storage } = stateAndToken();
      consumeLoginState(storage);
      expect(loadToken(storage, 0)).toEqual({ token: 'abc', expiresAt: 5000 });
    });
  });
});
