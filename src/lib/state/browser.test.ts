import { describe, expect, it } from 'vitest';
import { openStorage } from './browser';
import { FakeStorage } from './test-fixtures';

describe('openStorage', () => {
  it('returns local and session storage', () => {
    const local = new FakeStorage();
    const session = new FakeStorage();
    expect(openStorage({ localStorage: local, sessionStorage: session })).toEqual({
      storage: local,
      session,
    });
  });

  it('returns null when the browser blocks site storage', () => {
    const win = {
      get localStorage(): Storage {
        throw new DOMException('blocked', 'SecurityError');
      },
      sessionStorage: new FakeStorage(),
    };
    expect(openStorage(win)).toBeNull();
  });

  it('lets any other error propagate', () => {
    const win = {
      localStorage: new FakeStorage(),
      get sessionStorage(): Storage {
        throw new TypeError('bug');
      },
    };
    expect(() => openStorage(win)).toThrow(TypeError);
  });
});
