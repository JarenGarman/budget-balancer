import { afterEach, describe, expect, it, vi } from 'vitest';
import { type ErrorName, errorName, log } from './log';

/** Spies on `console[level]` without printing, restored after each test. */
function spyOn(level: 'info' | 'warn' | 'error') {
  return vi.spyOn(console, level).mockImplementation(() => undefined);
}

afterEach(() => {
  vi.restoreAllMocks();
});

/** The shape `log` passes to the console. */
interface Entry {
  readonly app: string;
  readonly level: string;
  readonly event: string;
  readonly fields: Readonly<Record<string, unknown>>;
}

const SECURITY_ERROR = errorName(new DOMException('blocked', 'SecurityError'));
const TYPE_ERROR = errorName(new TypeError('Failed to fetch'));

describe('log', () => {
  it('writes one structured entry to the console method for its level', () => {
    const warn = spyOn('warn');

    log('warn', 'auth.stored_token_discarded', { reason: 'not_json' });

    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith({
      app: 'budget-balancer',
      level: 'warn',
      event: 'auth.stored_token_discarded',
      fields: { reason: 'not_json' },
    });
  });

  it.each(['info', 'error'] as const)(
    'writes a %s entry with the console method of that name',
    (level) => {
      const write = spyOn(level);

      log(level, 'storage.unavailable', { errorName: SECURITY_ERROR });

      expect(write).toHaveBeenCalledWith(expect.objectContaining({ level }));
    },
  );

  it('refuses a field the event does not allow, even when a cast lets it through', () => {
    const warn = spyOn('warn');

    log('warn', 'storage.unavailable', {
      errorName: SECURITY_ERROR,
      token: 'secret',
    } as unknown as { errorName: ErrorName });

    expect(warn).toHaveBeenCalledWith(
      expect.objectContaining({ fields: { errorName: 'SecurityError' } }),
    );
  });

  it('refuses an allowed field name used on an event that does not list it', () => {
    const warn = spyOn('warn');

    log('warn', 'storage.unavailable', {
      errorName: SECURITY_ERROR,
      reason: 'not_json',
    } as unknown as { errorName: ErrorName });

    expect(warn).toHaveBeenCalledWith(
      expect.objectContaining({ fields: { errorName: 'SecurityError' } }),
    );
  });

  it('refuses a value outside the field’s closed set', () => {
    const warn = spyOn('warn');

    log('warn', 'auth.stored_token_discarded', {
      reason: 'abc.def.ghi',
    } as unknown as { reason: 'invalid' });

    expect(warn).toHaveBeenCalledWith(expect.objectContaining({ fields: {} }));
  });

  it('refuses a non-boolean timedOut', () => {
    const warn = spyOn('warn');

    log('warn', 'ynab.request_failed', {
      stage: 'request',
      errorName: TYPE_ERROR,
      timedOut: 'yes',
    } as unknown as { stage: 'request'; errorName: ErrorName; timedOut: boolean });

    expect(warn).toHaveBeenCalledWith(
      expect.objectContaining({ fields: { stage: 'request', errorName: 'TypeError' } }),
    );
  });

  it('replaces an error name that could carry text with "unknown"', () => {
    const warn = spyOn('warn');

    log('warn', 'storage.unavailable', {
      errorName: 'Bearer abc123 for Groceries $40' as ErrorName,
    });

    expect(warn).toHaveBeenCalledWith(
      expect.objectContaining({ fields: { errorName: 'unknown' } }),
    );
  });

  it('refuses an unknown event name instead of writing it', () => {
    const warn = spyOn('warn');

    log('warn', 'Groceries' as 'storage.unavailable', { errorName: TYPE_ERROR });

    expect(warn).not.toHaveBeenCalled();
  });

  it('never throws, even when the console does', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {
      throw new Error('console is broken');
    });

    expect(() => {
      log('warn', 'storage.unavailable', { errorName: SECURITY_ERROR });
    }).not.toThrow();
  });

  describe('types', () => {
    it('refuses, at compile time, a field the event does not list', () => {
      const warn = spyOn('warn');
      // @ts-expect-error -- `token` is not an allowed log field: tokens must never be logged.
      log('warn', 'storage.unavailable', { errorName: SECURITY_ERROR, token: 't' });
      // @ts-expect-error -- `reason` is an allowed field, but not for this event.
      log('warn', 'storage.unavailable', { errorName: SECURITY_ERROR, reason: 'invalid' });

      const written = warn.mock.calls.map(([entry]: unknown[]) => (entry as Entry).fields);
      expect(written).toEqual([{ errorName: 'SecurityError' }, { errorName: 'SecurityError' }]);
    });

    it('refuses, at compile time, an unknown event or a value outside a closed set', () => {
      const warn = spyOn('warn');
      // @ts-expect-error -- events are a closed list, so a name cannot carry user text.
      log('warn', 'category.Groceries', { errorName: TYPE_ERROR });
      // @ts-expect-error -- `reason` takes only the listed values.
      log('warn', 'auth.stored_token_discarded', { reason: 'Groceries' });
      // @ts-expect-error -- every field the event lists is required.
      log('warn', 'ynab.request_failed', { stage: 'request' });

      const written = warn.mock.calls.map(([entry]: unknown[]) => entry as Entry);
      expect(written).toEqual([
        expect.objectContaining({ event: 'auth.stored_token_discarded', fields: {} }),
        expect.objectContaining({ event: 'ynab.request_failed', fields: { stage: 'request' } }),
      ]);
    });

    it('refuses, at compile time, an error name that errorName() did not make', () => {
      const warn = spyOn('warn');
      // @ts-expect-error -- a plain string could be a category or payee name.
      log('warn', 'share.copy_failed', { errorName: 'Groceries' });

      // At run time only the identifier check applies, so the brand is what keeps such a name out.
      expect(warn).toHaveBeenCalledWith(
        expect.objectContaining({ fields: { errorName: 'Groceries' } }),
      );
    });
  });
});

describe('errorName', () => {
  it('returns the name of an Error', () => {
    expect(errorName(new TypeError('Failed to fetch https://api.ynab.com/v1/plans'))).toBe(
      'TypeError',
    );
  });

  it('returns the name of a DOMException', () => {
    expect(errorName(new DOMException('quota', 'QuotaExceededError'))).toBe('QuotaExceededError');
  });

  it.each([
    ['a string', 'Bearer abc'],
    ['null', null],
    ['an object without a name', { message: 'x' }],
    ['an object with a non-string name', { name: 42 }],
  ])('returns "unknown" for %s', (_label, thrown) => {
    expect(errorName(thrown)).toBe('unknown');
  });

  it('never returns the message, even when the name was set to text', () => {
    const error = new Error('Groceries');
    error.name = 'Token abc for Groceries';
    expect(errorName(error)).toBe('unknown');
  });

  it('returns "unknown" for a revoked Proxy, without throwing', () => {
    const { proxy, revoke } = Proxy.revocable({}, {});
    revoke();
    expect(errorName(proxy)).toBe('unknown');
  });

  it('returns "unknown" when reading `name` throws', () => {
    const thrown = {
      get name(): string {
        throw new Error('getter failed');
      },
    };
    expect(errorName(thrown)).toBe('unknown');
  });
});
