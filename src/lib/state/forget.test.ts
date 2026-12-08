import { describe, expect, it } from 'vitest';
import { forgetAppData } from './forget';
import { FakeStorage, FailingStorage } from './test-fixtures';

function storageWith(entries: Record<string, string>): FakeStorage {
  const s = new FakeStorage();
  for (const [key, value] of Object.entries(entries)) s.setItem(key, value);
  return s;
}

describe('forgetAppData', () => {
  it("removes every key of this app from each storage and leaves other sites' keys", () => {
    const local = storageWith({
      'bb:setup:p1': '{}',
      'bb:preview:p1': '{}',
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
});
