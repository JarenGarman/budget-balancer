import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import { forgetAppData } from './forget';
import { FakeStorage, FailingStorage } from './test-fixtures';

function storageWith(entries: Record<string, string>): FakeStorage {
  const s = new FakeStorage();
  for (const [key, value] of Object.entries(entries)) s.setItem(key, value);
  return s;
}

/** A storage holding one app key whose removal throws `error`; `tried` says whether it was asked. */
function throwingOnRemove(error: unknown): { storage: FakeStorage; tried: () => boolean } {
  const storage = storageWith({ 'bb:last-plan': 'p1' });
  let tried = false;
  storage.removeItem = () => {
    tried = true;
    throw error;
  };
  return { storage, tried: () => tried };
}

function thrownBy(run: () => void): unknown {
  try {
    run();
  } catch (error) {
    return error;
  }
  throw new Error('expected a throw');
}

/** `console.warn`, where the logger writes, captured without printing. */
let warn: MockInstance<typeof console.warn>;

beforeEach(() => {
  warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});

afterEach(() => {
  warn.mockRestore();
});

describe('forgetAppData', () => {
  it("removes every key of this app from each storage and leaves other sites' keys", () => {
    const local = storageWith({
      'bb:setup:p1': '{}',
      'bb:preview:p1': '{}',
      'bb:setup:p2': '{}',
      'bb:preview:p2': '{}',
      'bb:last-plan': 'p1',
      'other:key': 'kept',
      'xbb:foo': 'kept',
    });
    const session = storageWith({
      'bb.oauth.token': 't',
      'bb.oauth.state': 's',
      'bb:pending-share': '#setup=x',
      bbx: 'kept',
    });

    forgetAppData([local, session]);

    expect([...local.items.keys()]).toEqual(['other:key', 'xbb:foo']);
    expect([...session.items.keys()]).toEqual(['bbx']);
  });

  it('does nothing to empty storage', () => {
    const local = new FakeStorage();
    forgetAppData([local]);
    expect(local.length).toBe(0);
  });

  it('still clears the other storages when one fails, then throws the error', () => {
    const failing = new FakeStorage();
    failing.setItem('bb:last-plan', 'p1');
    failing.removeItem = () => {
      throw new DOMException('blocked', 'SecurityError');
    };
    const after = storageWith({ 'bb.oauth.token': 't' });
    expect(() => {
      forgetAppData([failing, after]);
    }).toThrow(DOMException);
    expect(after.length).toBe(0);
  });

  it('lets a storage error propagate', () => {
    const failing = new FailingStorage(() => false);
    failing.setItem('bb:last-plan', 'p1');
    failing.removeItem = () => {
      throw new DOMException('blocked', 'SecurityError');
    };
    expect(() => {
      forgetAppData([failing]);
    }).toThrow(DOMException);
  });

  it('rethrows a bug that fails after a storage refusal, once every storage is tried', () => {
    const blocked = throwingOnRemove(new DOMException('blocked', 'SecurityError'));
    const bug = new TypeError('a bug');
    const broken = throwingOnRemove(bug);
    const after = storageWith({ 'bb.oauth.token': 't' });

    const thrown = thrownBy(() => {
      forgetAppData([blocked.storage, broken.storage, after]);
    });

    expect(thrown).toBe(bug);
    expect(blocked.tried()).toBe(true);
    expect(broken.tried()).toBe(true);
    expect(after.length).toBe(0);
  });

  it('rethrows a bug that fails before a storage refusal, once every storage is tried', () => {
    const bug = new TypeError('a bug');
    const broken = throwingOnRemove(bug);
    const blocked = throwingOnRemove(new DOMException('blocked', 'SecurityError'));
    const after = storageWith({ 'bb.oauth.token': 't' });

    const thrown = thrownBy(() => {
      forgetAppData([broken.storage, blocked.storage, after]);
    });

    expect(thrown).toBe(bug);
    expect(broken.tried()).toBe(true);
    expect(blocked.tried()).toBe(true);
    expect(after.length).toBe(0);
  });

  it('throws the first refusal when every failure is a storage refusal', () => {
    const first = new DOMException('blocked', 'SecurityError');
    const second = new DOMException('full', 'QuotaExceededError');

    const thrown = thrownBy(() => {
      forgetAppData([throwingOnRemove(first).storage, throwingOnRemove(second).storage]);
    });

    expect(thrown).toBe(first);
  });

  it('rethrows a thrown undefined after a storage refusal, as a bug', () => {
    const blocked = throwingOnRemove(new DOMException('blocked', 'SecurityError'));
    const broken = throwingOnRemove(undefined);

    const thrown = thrownBy(() => {
      forgetAppData([blocked.storage, broken.storage]);
    });

    expect(thrown).toBeUndefined();
    expect(broken.tried()).toBe(true);
  });

  it('rethrows the first bug when more than one storage throws one', () => {
    const first = new TypeError('first bug');
    const second = new TypeError('second bug');

    const thrown = thrownBy(() => {
      forgetAppData([throwingOnRemove(first).storage, throwingOnRemove(second).storage]);
    });

    expect(thrown).toBe(first);
  });

  it('logs every refusal by its class name, and leaves a bug to the caller', () => {
    const storages = [
      throwingOnRemove(new DOMException('blocked', 'SecurityError')),
      throwingOnRemove(new TypeError('a bug')),
      throwingOnRemove(new DOMException('gone', 'InvalidStateError')),
    ].map(({ storage }) => storage);

    thrownBy(() => {
      forgetAppData(storages);
    });

    expect(warn).toHaveBeenCalledTimes(2);
    for (const errorName of ['SecurityError', 'InvalidStateError']) {
      expect(warn).toHaveBeenCalledWith(
        expect.objectContaining({ event: 'storage.forget_failed', fields: { errorName } }),
      );
    }
  });

  it('logs nothing when every key is removed', () => {
    forgetAppData([storageWith({ 'bb:last-plan': 'p1' })]);
    expect(warn).not.toHaveBeenCalled();
  });
});
