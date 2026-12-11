import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import fixture from '../../../tests/fixtures/categories.json';
import { createYnabClient } from './client';

/** The fixture's shape, loose enough for tests to break one field. */
interface RawBody {
  data: {
    category_groups: {
      name: string;
      hidden: boolean;
      deleted: boolean;
      internal: boolean;
      categories: (Record<string, unknown> & { name: string })[];
    }[];
  };
}

/** A fake `fetch` that answers every call with `status` and `body`, and records the calls. */
function fakeFetch(status: number, body: unknown) {
  return vi.fn<typeof fetch>(() =>
    Promise.resolve(
      new Response(JSON.stringify(body), {
        status,
        headers: { 'Content-Type': 'application/json' },
      }),
    ),
  );
}

/** Captures `console.warn` for one test, where the logger writes, without printing. */
function captureWarn() {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  onTestFinished(() => {
    warn.mockRestore();
  });
  return warn;
}

/** The one `ynab.request_failed` entry `warn` received, checked to hold no request details. */
function expectOneRequestFailure(
  warn: ReturnType<typeof captureWarn>,
  fields: { stage: 'request' | 'body'; errorName: string; timedOut: boolean },
): void {
  expect(warn).toHaveBeenCalledTimes(1);
  expect(warn).toHaveBeenCalledWith(
    expect.objectContaining({ event: 'ynab.request_failed', fields }),
  );
  const logged = JSON.stringify(warn.mock.calls);
  for (const text of ['secret-token', 'api.ynab.com', 'p1', 'Failed to fetch']) {
    expect(logged).not.toContain(text);
  }
}

const plansBody = {
  data: {
    plans: [{ id: 'p1', name: 'Household', last_modified_on: '2026-11-28T17:04:12.000Z' }],
  },
};

/** A deep copy of the fixture, safe to mutate per test. */
function categoriesBody(): RawBody {
  return structuredClone(fixture);
}

/** The category called `name` in `body`; throws if the fixture has none. */
function categoryNamed(body: RawBody, name: string): Record<string, unknown> {
  const category = body.data.category_groups
    .flatMap((g) => g.categories)
    .find((c) => c.name === name);
  if (category === undefined) throw new Error(`fixture has no category "${name}"`);
  return category;
}

describe('createYnabClient', () => {
  describe('requests', () => {
    it('sends the bearer token to the plans endpoint with GET', async () => {
      const fetchFn = fakeFetch(200, plansBody);
      await createYnabClient('t', fetchFn).listPlans();

      expect(fetchFn).toHaveBeenCalledTimes(1);
      const [url, init] = fetchFn.mock.calls[0] ?? [];
      expect(url).toBe('https://api.ynab.com/v1/plans');
      expect(init?.method).toBe('GET');
      expect(new Headers(init?.headers).get('Authorization')).toBe('Bearer t');
      expect(new Headers(init?.headers).get('Accept')).toBe('application/json');
    });

    it('requests the categories of the given plan with GET', async () => {
      const fetchFn = fakeFetch(200, categoriesBody());
      await createYnabClient('t', fetchFn).listCategories('plan/1');

      const [url, init] = fetchFn.mock.calls[0] ?? [];
      expect(url).toBe('https://api.ynab.com/v1/plans/plan%2F1/categories');
      expect(init?.method).toBe('GET');
      expect(new Headers(init?.headers).get('Authorization')).toBe('Bearer t');
    });

    it('exposes only the two read methods', () => {
      const client = createYnabClient('t', fakeFetch(200, plansBody));
      expect(Object.keys(client).sort()).toEqual(['listCategories', 'listPlans']);
    });
  });

  describe('listPlans', () => {
    it('returns the parsed plans', async () => {
      const result = await createYnabClient('t', fakeFetch(200, plansBody)).listPlans();
      expect(result).toEqual({ ok: true, value: plansBody.data.plans });
    });
  });

  describe('listCategories', () => {
    it('keeps only visible budget categories, flattened', async () => {
      const result = await createYnabClient('t', fakeFetch(200, categoriesBody())).listCategories(
        'p1',
      );
      if (!result.ok) throw new Error(`expected ok, got ${result.error.kind}`);
      const names = result.value.categories.map((c) => c.name);

      expect(names).toContain('Rent (monthly, NEED)');
      expect(names).toContain('Emergency fund (TB, no date)');
      expect(names).not.toContain('Inflow: Ready to Assign');
      expect(names).not.toContain('Example Card');
      expect(names).not.toContain('Old bill (deleted)');
      expect(names).not.toContain('Old hobby (hidden)');
      expect(names).not.toContain('Boat fund');
      expect(names).toHaveLength(14);
    });

    it('drops deleted groups', async () => {
      const body = categoriesBody();
      const savings = body.data.category_groups.find((g) => g.name === 'Savings');
      if (savings === undefined) throw new Error('fixture has no Savings group');
      savings.deleted = true;

      const result = await createYnabClient('t', fakeFetch(200, body)).listCategories('p1');
      if (!result.ok) throw new Error(`expected ok, got ${result.error.kind}`);
      expect(result.value.categories.map((c) => c.name)).not.toContain('Vacation (TBD)');
    });

    it('keeps a visible group that YNAB marks internal', async () => {
      // YNAB sends `internal: true` on ordinary groups it created, such as Bills (issue #60).
      const body = categoriesBody();
      const bills = body.data.category_groups.find((g) => g.name === 'Bills');
      if (bills === undefined) throw new Error('fixture has no Bills group');
      expect(bills.internal).toBe(true);

      const result = await createYnabClient('t', fakeFetch(200, body)).listCategories('p1');
      if (!result.ok) throw new Error(`expected ok, got ${result.error.kind}`);
      const kept = result.value.categories.filter((c) => c.category_group_name === 'Bills');
      expect(kept.map((c) => c.name)).toEqual([
        'Rent (monthly, NEED)',
        'Water (every 2 months, NEED cadence 1 frequency 2)',
        'Phone (monthly, MF)',
        'Car loan (monthly, DEBT)',
        'Insurance (every 3 months, cadence 4)',
      ]);
    });

    it('drops the internal categories of the Internal Master Category', async () => {
      // That group is kept, so only these categories' own flags keep them out of the split.
      const body = categoriesBody();
      const master = body.data.category_groups.find((g) => g.name === 'Internal Master Category');
      expect(master?.categories.map((c) => [c.name, c.internal])).toEqual([
        ['Inflow: Ready to Assign', true],
        ['Uncategorized', true],
        ['Deferred Income SubCategory', true],
      ]);

      const result = await createYnabClient('t', fakeFetch(200, body)).listCategories('p1');
      if (!result.ok) throw new Error(`expected ok, got ${result.error.kind}`);
      const names = result.value.categories.map((c) => c.name);
      for (const name of [
        'Inflow: Ready to Assign',
        'Uncategorized',
        'Deferred Income SubCategory',
      ]) {
        expect(names).not.toContain(name);
      }
    });

    it('keeps card payment categories whose group has another name', async () => {
      // The group's name is the only guard for card payments: YNAB marks it internal, like many
      // ordinary groups (issue #60). This pins that a renamed group would enter the split.
      const body = categoriesBody();
      const cards = body.data.category_groups.find((g) => g.name === 'Credit Card Payments');
      if (cards === undefined) throw new Error('fixture has no Credit Card Payments group');
      cards.name = 'Pagos de tarjetas de crédito';

      const result = await createYnabClient('t', fakeFetch(200, body)).listCategories('p1');
      if (!result.ok) throw new Error(`expected ok, got ${result.error.kind}`);
      expect(result.value.categories.map((c) => c.name)).toContain('Example Card');
    });

    it('drops internal categories in a visible group', async () => {
      const body = categoriesBody();
      categoryNamed(body, 'Rent (monthly, NEED)').internal = true;

      const result = await createYnabClient('t', fakeFetch(200, body)).listCategories('p1');
      if (!result.ok) throw new Error(`expected ok, got ${result.error.kind}`);
      expect(result.value.categories.map((c) => c.name)).not.toContain('Rent (monthly, NEED)');
    });
  });

  describe('malformed categories', () => {
    it('leaves out a malformed category, keeps the rest and names it as skipped', async () => {
      const body = categoriesBody();
      const groceries = categoryNamed(body, 'Groceries (weekly, cadence 2)');
      groceries.goal_type = 'XYZ';

      const client = createYnabClient('t', fakeFetch(200, body));
      const result = await client.listCategories('p1');
      const valid = await createYnabClient('t', fakeFetch(200, categoriesBody())).listCategories(
        'p1',
      );
      if (!result.ok || !valid.ok) throw new Error('expected ok');
      const names = result.value.categories.map((c) => c.name);
      expect(names).not.toContain('Groceries (weekly, cadence 2)');
      expect(names).toContain('Rent (monthly, NEED)');
      expect(names).toHaveLength(valid.value.categories.length - 1);
      expect(result.value.skipped).toEqual([
        {
          id: '00000000-0000-4000-8000-000000000401',
          name: 'Groceries (weekly, cadence 2)',
          field: 'goal_type',
        },
      ]);
    });

    it('reports a malformed category with no readable name as null', async () => {
      const body = categoriesBody();
      categoryNamed(body, 'Rent (monthly, NEED)').name = 42;

      const result = await createYnabClient('t', fakeFetch(200, body)).listCategories('p1');
      if (!result.ok) throw new Error(`expected ok, got ${result.error.kind}`);
      expect(result.value.skipped).toEqual([
        { id: '00000000-0000-4000-8000-000000000301', name: null, field: 'name' },
      ]);
    });

    it('lists skipped categories in response order across groups', async () => {
      const body = categoriesBody();
      categoryNamed(body, 'Vacation (TBD)').budgeted = 1.5;
      categoryNamed(body, 'Rent (monthly, NEED)').budgeted = 1.5;
      categoryNamed(body, 'Groceries (weekly, cadence 2)').budgeted = 1.5;

      const result = await createYnabClient('t', fakeFetch(200, body)).listCategories('p1');
      if (!result.ok) throw new Error(`expected ok, got ${result.error.kind}`);
      expect(result.value.skipped.map((c) => c.name)).toEqual([
        'Rent (monthly, NEED)',
        'Groceries (weekly, cadence 2)',
        'Vacation (TBD)',
      ]);
    });

    it('skips nothing in a valid response', async () => {
      const result = await createYnabClient('t', fakeFetch(200, categoriesBody())).listCategories(
        'p1',
      );
      if (!result.ok) throw new Error(`expected ok, got ${result.error.kind}`);
      expect(result.value.skipped).toEqual([]);
    });

    it('does not report a malformed category that is hidden, deleted or internal', async () => {
      const body = categoriesBody();
      for (const [name, flag] of [
        ['Rent (monthly, NEED)', 'hidden'],
        ['Groceries (weekly, cadence 2)', 'deleted'],
        ['Vacation (TBD)', 'internal'],
      ] as const) {
        const category = categoryNamed(body, name);
        category[flag] = true;
        category.budgeted = 1.5;
      }

      const result = await createYnabClient('t', fakeFetch(200, body)).listCategories('p1');
      if (!result.ok) throw new Error(`expected ok, got ${result.error.kind}`);
      expect(result.value.skipped).toEqual([]);
    });

    it.each([
      ['a hidden group', (g: RawBody['data']['category_groups'][number]) => (g.hidden = true)],
      ['a deleted group', (g: RawBody['data']['category_groups'][number]) => (g.deleted = true)],
    ])('does not report a malformed category in %s', async (_, mark) => {
      const body = categoriesBody();
      const savings = body.data.category_groups.find((g) => g.name === 'Savings');
      if (savings === undefined) throw new Error('fixture has no Savings group');
      mark(savings);
      categoryNamed(body, 'Vacation (TBD)').budgeted = 1.5;

      const result = await createYnabClient('t', fakeFetch(200, body)).listCategories('p1');
      if (!result.ok) throw new Error(`expected ok, got ${result.error.kind}`);
      expect(result.value.skipped).toEqual([]);
    });

    it('reports a malformed category in a visible group that YNAB marks internal', async () => {
      const body = categoriesBody();
      categoryNamed(body, 'Rent (monthly, NEED)').budgeted = 1.5;

      const result = await createYnabClient('t', fakeFetch(200, body)).listCategories('p1');
      if (!result.ok) throw new Error(`expected ok, got ${result.error.kind}`);
      expect(result.value.skipped.map((c) => c.name)).toEqual(['Rent (monthly, NEED)']);
    });

    it('reports Ready to Assign when its own internal flag is malformed', async () => {
      // Its group is kept, and an internal flag that is not `true` cannot mark it as droppable, so
      // the notice names it rather than let it go unseen.
      const body = categoriesBody();
      categoryNamed(body, 'Inflow: Ready to Assign').internal = 'yes';

      const result = await createYnabClient('t', fakeFetch(200, body)).listCategories('p1');
      if (!result.ok) throw new Error(`expected ok, got ${result.error.kind}`);
      expect(result.value.skipped).toEqual([
        {
          id: '00000000-0000-4000-8000-000000000101',
          name: 'Inflow: Ready to Assign',
          field: 'internal',
        },
      ]);
      expect(result.value.categories.map((c) => c.name)).not.toContain('Inflow: Ready to Assign');
    });

    it('does not report a malformed category in the Credit Card Payments group', async () => {
      const body = categoriesBody();
      categoryNamed(body, 'Example Card').budgeted = 1.5;

      const result = await createYnabClient('t', fakeFetch(200, body)).listCategories('p1');
      if (!result.ok) throw new Error(`expected ok, got ${result.error.kind}`);
      expect(result.value.skipped).toEqual([]);
    });
  });

  describe('errors', () => {
    it('maps 401 to unauthorized', async () => {
      const result = await createYnabClient('t', fakeFetch(401, {})).listPlans();
      expect(result).toEqual({ ok: false, error: { kind: 'unauthorized' } });
    });

    it('maps 429 to rate_limited', async () => {
      const result = await createYnabClient('t', fakeFetch(429, {})).listCategories('p1');
      expect(result).toEqual({ ok: false, error: { kind: 'rate_limited' } });
    });

    it('maps other non-2xx statuses to http with the status', async () => {
      const result = await createYnabClient('t', fakeFetch(500, {})).listPlans();
      expect(result).toEqual({ ok: false, error: { kind: 'http', status: 500 } });
    });

    it.each([
      ['a line break', 'abc\ndef'],
      ['a character outside Latin-1', 'abc€'],
      ['a space', 'abc def'],
      ['nothing', ''],
    ])('maps a token holding %s to unauthorized without sending it', async (_, token) => {
      const fetchFn = fakeFetch(200, plansBody);
      const result = await createYnabClient(token, fetchFn).listPlans();
      expect(result).toEqual({ ok: false, error: { kind: 'unauthorized' } });
      expect(fetchFn).not.toHaveBeenCalled();
    });

    it('maps a thrown fetch to network', async () => {
      captureWarn();
      const fetchFn = vi.fn(() => Promise.reject(new TypeError('Failed to fetch')));
      const result = await createYnabClient('t', fetchFn).listPlans();
      expect(result).toEqual({ ok: false, error: { kind: 'network' } });
    });

    it('logs a thrown fetch by its error name alone', async () => {
      const warn = captureWarn();
      const fetchFn = vi.fn(() => Promise.reject(new TypeError('Failed to fetch')));
      await createYnabClient('secret-token', fetchFn).listCategories('p1');
      expectOneRequestFailure(warn, { stage: 'request', errorName: 'TypeError', timedOut: false });
    });

    it.each([
      ['a 401', () => fakeFetch(401, {})],
      ['a 429', () => fakeFetch(429, {})],
      ['a 500', () => fakeFetch(500, {})],
      ['a body that is not JSON', () => vi.fn(() => Promise.resolve(new Response('<html>')))],
      ['a 200 with the wrong shape', () => fakeFetch(200, { data: {} })],
      ['success', () => fakeFetch(200, plansBody)],
    ])('logs nothing for %s, which the result describes in full', async (_, fetchFn) => {
      const warn = captureWarn();
      await createYnabClient('t', fetchFn()).listPlans();
      expect(warn).not.toHaveBeenCalled();
    });

    it('logs nothing for a token it refuses to send', async () => {
      const warn = captureWarn();
      await createYnabClient('bad token', fakeFetch(200, plansBody)).listPlans();
      expect(warn).not.toHaveBeenCalled();
    });

    it('maps a body that is not JSON to invalid_response', async () => {
      const fetchFn = vi.fn(() => Promise.resolve(new Response('<html>', { status: 200 })));
      const result = await createYnabClient('t', fetchFn).listPlans();
      expect(result).toEqual({
        ok: false,
        error: { kind: 'invalid_response', detail: 'body is not JSON' },
      });
    });

    it('maps a 200 with the wrong shape to invalid_response', async () => {
      const result = await createYnabClient('t', fakeFetch(200, { data: {} })).listPlans();
      expect(result).toEqual({
        ok: false,
        error: { kind: 'invalid_response', detail: 'data.plans' },
      });
    });

    it('maps a connection that drops while reading the body to network', async () => {
      const body = new ReadableStream({
        start(controller) {
          controller.error(new TypeError('connection reset'));
        },
      });
      const fetchFn = vi.fn<typeof fetch>(() => Promise.resolve(new Response(body)));
      const warn = captureWarn();
      const result = await createYnabClient('t', fetchFn).listPlans();
      expect(result).toEqual({ ok: false, error: { kind: 'network' } });
      expectOneRequestFailure(warn, { stage: 'body', errorName: 'TypeError', timedOut: false });
    });

    it('gives the path when a group is invalid', async () => {
      const body = categoriesBody();
      const bills = body.data.category_groups[2];
      if (bills === undefined) throw new Error('fixture has no third group');
      Reflect.deleteProperty(bills, 'name');

      const result = await createYnabClient('t', fakeFetch(200, body)).listCategories('p1');
      expect(result).toEqual({
        ok: false,
        error: { kind: 'invalid_response', detail: 'data.category_groups.2.name' },
      });
    });

    it('never puts the failing value in an envelope error', async () => {
      const body = categoriesBody();
      const bills = body.data.category_groups[2];
      if (bills === undefined) throw new Error('fixture has no third group');
      Reflect.set(bills, 'name', 123456);

      const result = await createYnabClient('t', fakeFetch(200, body)).listCategories('p1');
      if (result.ok || result.error.kind !== 'invalid_response') {
        throw new Error('expected invalid_response');
      }
      expect(result.error.detail).toBe('data.category_groups.2.name');
      expect(result.error.detail).not.toContain('123456');
    });

    it('says "response body" when the body is not an object', async () => {
      const result = await createYnabClient('t', fakeFetch(200, null)).listPlans();
      expect(result).toEqual({
        ok: false,
        error: { kind: 'invalid_response', detail: 'response body' },
      });
    });

    it('never puts the token in an error', async () => {
      const results = await Promise.all([
        createYnabClient('secret-token', fakeFetch(401, {})).listPlans(),
        createYnabClient('secret-token', fakeFetch(200, { data: {} })).listPlans(),
        createYnabClient('secret-token', fakeFetch(503, {})).listPlans(),
      ]);
      for (const result of results) {
        expect(JSON.stringify(result)).not.toContain('secret-token');
      }
    });
  });

  describe('timeouts and cancellation', () => {
    /**
     * The timeout the client promises: 30 seconds per request, body included. Written out
     * rather than imported, so a change to the client's constant fails these tests.
     */
    const TIMEOUT_MS = 30_000;

    beforeEach(() => {
      vi.useFakeTimers();
    });
    afterEach(() => {
      vi.useRealTimers();
    });

    /** Rejects with the signal's reason once the request is aborted, as `fetch` does. */
    function onAbort(init: RequestInit | undefined, abort: (reason: unknown) => void): void {
      const signal = init?.signal;
      signal?.addEventListener('abort', () => {
        abort(signal.reason);
      });
    }

    /** A fake `fetch` whose response never arrives; it settles only when aborted. */
    function stalledFetch() {
      return vi.fn<typeof fetch>(
        (_, init) =>
          new Promise<Response>((_resolve, reject) => {
            onAbort(init, reject);
          }),
      );
    }

    /** A fake `fetch` that answers 200 at once, then never finishes sending the body. */
    function stalledBodyFetch() {
      return vi.fn<typeof fetch>((_, init) => {
        const body = new ReadableStream({
          start(controller) {
            onAbort(init, (reason) => {
              controller.error(reason);
            });
          },
        });
        return Promise.resolve(new Response(body, { status: 200 }));
      });
    }

    /** Starts `call` and records its result once it settles; `undefined` while pending. */
    function track<T>(call: Promise<T>): { result: T | undefined } {
      const state: { result: T | undefined } = { result: undefined };
      void call.then((result) => {
        state.result = result;
      });
      return state;
    }

    /** A fake `fetch` that answers 200 after `delayMs`, then never finishes sending the body. */
    function slowThenStalledBodyFetch(delayMs: number) {
      return vi.fn<typeof fetch>(
        (_, init) =>
          new Promise<Response>((resolve) => {
            setTimeout(() => {
              resolve(stalledBodyFetch()('', init));
            }, delayMs);
          }),
      );
    }

    // A caller that passes a signal it never aborts must still see a timeout as `network`.
    const signals = [
      ['without a signal', () => undefined],
      ['with a signal the caller never aborts', () => new AbortController().signal],
    ] as const;

    it.each(signals)(
      'maps a response that never arrives to network after 30 seconds, not before, %s',
      async (_, signal) => {
        const warn = captureWarn();
        const call = track(createYnabClient('t', stalledFetch()).listPlans({ signal: signal() }));

        await vi.advanceTimersByTimeAsync(TIMEOUT_MS - 1);
        expect(call.result).toBeUndefined();

        await vi.advanceTimersByTimeAsync(1);
        expect(call.result).toEqual({ ok: false, error: { kind: 'network' } });
        expectOneRequestFailure(warn, {
          stage: 'request',
          errorName: 'AbortError',
          timedOut: true,
        });
      },
    );

    it.each(signals)(
      'counts the body in the same 30 seconds as the response, %s',
      async (_, signal) => {
        const warn = captureWarn();
        const call = track(
          createYnabClient('t', slowThenStalledBodyFetch(20_000)).listCategories('p1', {
            signal: signal(),
          }),
        );

        await vi.advanceTimersByTimeAsync(TIMEOUT_MS - 1);
        expect(call.result).toBeUndefined();

        await vi.advanceTimersByTimeAsync(1);
        expect(call.result).toEqual({ ok: false, error: { kind: 'network' } });
        expectOneRequestFailure(warn, { stage: 'body', errorName: 'AbortError', timedOut: true });
      },
    );

    it('maps a cancel by the caller while waiting for the response to aborted', async () => {
      const warn = captureWarn();
      const controller = new AbortController();
      const call = track(
        createYnabClient('t', stalledFetch()).listPlans({ signal: controller.signal }),
      );

      controller.abort();
      await vi.advanceTimersByTimeAsync(0);
      expect(call.result).toEqual({ ok: false, error: { kind: 'aborted' } });
      // A cancel is the user moving on, not a failure.
      expect(warn).not.toHaveBeenCalled();
    });

    it('maps a cancel by the caller while reading the body to aborted', async () => {
      const warn = captureWarn();
      const controller = new AbortController();
      const call = track(
        createYnabClient('t', stalledBodyFetch()).listCategories('p1', {
          signal: controller.signal,
        }),
      );

      await vi.advanceTimersByTimeAsync(0);
      controller.abort();
      await vi.advanceTimersByTimeAsync(0);
      expect(call.result).toEqual({ ok: false, error: { kind: 'aborted' } });
      expect(warn).not.toHaveBeenCalled();
    });

    // The cancel lands after the whole response arrived, so neither `fetch` nor `json()` rejects;
    // the caller has still moved on and must not get the stale result.
    it.each([
      ['the plans', 200, JSON.stringify(plansBody)],
      ['a 401', 401, '{}'],
      ['a 429', 429, '{}'],
      ['a 500', 500, '{}'],
      ['a body that is not JSON', 200, '<html>'],
    ])('returns aborted when the caller cancels after %s arrived', async (_, status, body) => {
      const warn = captureWarn();
      const controller = new AbortController();
      const fetchFn = vi.fn<typeof fetch>(() => {
        controller.abort();
        return Promise.resolve(new Response(body, { status }));
      });

      const result = await createYnabClient('t', fetchFn).listPlans({
        signal: controller.signal,
      });
      expect(result).toEqual({ ok: false, error: { kind: 'aborted' } });
      expect(warn).not.toHaveBeenCalled();
    });

    it('returns aborted without sending a request when the signal is already aborted', async () => {
      const fetchFn = fakeFetch(200, plansBody);
      const result = await createYnabClient('t', fetchFn).listPlans({
        signal: AbortSignal.abort(),
      });

      expect(result).toEqual({ ok: false, error: { kind: 'aborted' } });
      expect(fetchFn).not.toHaveBeenCalled();
    });

    it('returns aborted, not unauthorized, for an aborted signal and an invalid token', async () => {
      const result = await createYnabClient('bad token', fakeFetch(200, plansBody)).listPlans({
        signal: AbortSignal.abort(),
      });
      expect(result).toEqual({ ok: false, error: { kind: 'aborted' } });
    });

    it.each([
      ['succeeds', () => fakeFetch(200, plansBody), false],
      ['fails with a status', () => fakeFetch(500, {}), false],
      [
        'fails to connect',
        () => vi.fn<typeof fetch>(() => Promise.reject(new TypeError('Failed to fetch'))),
        false,
      ],
      ['times out', stalledFetch, false],
      ['is cancelled', stalledFetch, true],
    ] as const)(
      'leaves no timer or abort listener behind when the call %s',
      async (_, makeFetch, cancel) => {
        captureWarn();
        const controller = new AbortController();
        const add = vi.spyOn(controller.signal, 'addEventListener');
        const remove = vi.spyOn(controller.signal, 'removeEventListener');

        const call = track(
          createYnabClient('t', makeFetch()).listPlans({ signal: controller.signal }),
        );
        if (cancel) controller.abort();
        await vi.advanceTimersByTimeAsync(TIMEOUT_MS);

        expect(call.result).toBeDefined();
        expect(vi.getTimerCount()).toBe(0);
        expect(add).toHaveBeenCalledTimes(1);
        expect(remove).toHaveBeenCalledWith('abort', add.mock.calls[0]?.[1]);
      },
    );
  });
});
