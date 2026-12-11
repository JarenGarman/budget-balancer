import { describe, expect, it, onTestFinished, vi } from 'vitest';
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
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    onTestFinished(() => {
      warn.mockRestore();
    });
    expect(openStorage(win)).toBeNull();
    expect(warn).toHaveBeenCalledOnce();
    expect(warn).toHaveBeenCalledWith(
      expect.objectContaining({
        event: 'storage.unavailable',
        fields: { errorName: 'SecurityError' },
      }),
    );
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
