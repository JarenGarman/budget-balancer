import { afterEach, describe, expect, it, vi } from 'vitest';
import { clearFlowHistory, openFlowHistory, type FlowHistory } from './flow-history';

/** The flow histories that the current test opened. */
const opened: FlowHistory[] = [];

afterEach(async () => {
  for (const flow of opened.splice(0)) flow.close();
  vi.restoreAllMocks();
  await settle();
  window.history.pushState(null, '', '/');
});

/** Lets jsdom do the moves through the history that it has queued. */
async function settle(): Promise<void> {
  for (let i = 0; i < 4; i += 1) await new Promise((resolve) => setImmediate(resolve));
}

/** A flow history at `depth`, over the history of jsdom. */
function open(depth = 0) {
  const onmove = vi.fn<(depth: number) => void>();
  const flow = openFlowHistory(window, onmove);
  opened.push(flow);
  for (let at = 1; at <= depth; at += 1) flow.push();
  const go = vi.spyOn(window.history, 'go');
  return { flow, onmove, go };
}

/** Goes to an entry with this state, as the browser's Back and Forward do. */
function arrive(state: unknown): void {
  window.history.replaceState(state, '');
  window.dispatchEvent(new PopStateEvent('popstate', { state }));
}

describe('openFlowHistory', () => {
  it('adds an entry with only its depth, and none for the first step', () => {
    const push = vi.spyOn(window.history, 'pushState');
    const { flow } = open();
    expect(push).not.toHaveBeenCalled();
    expect(window.history.state).toBeNull();
    flow.push();
    flow.push();
    expect(push.mock.calls).toEqual([
      [{ flow: 1 }, ''],
      [{ flow: 2 }, ''],
    ]);
  });

  it("reports the depth of the entry that the browser's Back or Forward goes to", async () => {
    const { onmove } = open(2);
    window.history.back();
    await settle();
    expect(onmove).toHaveBeenLastCalledWith(1);
    window.history.back();
    await settle();
    expect(onmove).toHaveBeenLastCalledWith(0);
    window.history.go(2);
    await settle();
    expect(onmove).toHaveBeenLastCalledWith(2);
    expect(onmove).toHaveBeenCalledTimes(3);
  });

  it.each([['x'], [{}], [{ flow: '1' }], [{ flow: -1 }], [{ flow: 1.5 }], [{ flow: Infinity }]])(
    'takes an entry with the state %j for the first step',
    (state) => {
      const { onmove } = open(2);
      arrive(state);
      expect(onmove.mock.calls).toEqual([[0]]);
    },
  );

  it('goes to the entry of a depth, and reports it when the browser is there', async () => {
    const { flow, onmove, go } = open(5);
    flow.go(2);
    expect(go.mock.calls).toEqual([[-3]]);
    expect(onmove).not.toHaveBeenCalled();
    await settle();
    expect(onmove.mock.calls).toEqual([[2]]);
    flow.go(4);
    await settle();
    expect(onmove).toHaveBeenLastCalledWith(4);
  });

  // `history.go(0)` loads the page again.
  it('does nothing for the depth that is open', () => {
    const { flow, onmove, go } = open(2);
    flow.go(2);
    expect(go).not.toHaveBeenCalled();
    expect(onmove).not.toHaveBeenCalled();
  });

  // Two moves from the second step would leave the app.
  it('moves one time for two presses before the browser moves', async () => {
    const { flow, onmove, go } = open(1);
    flow.go(0);
    flow.go(0);
    expect(go).toHaveBeenCalledOnce();
    await settle();
    expect(onmove.mock.calls).toEqual([[0]]);
    // It takes the next press again.
    flow.push();
    flow.go(0);
    expect(go).toHaveBeenCalledTimes(2);
  });

  // A new entry can cancel the move, and then the browser sends no event for it.
  it('takes the next press if a new entry came before the browser moved', async () => {
    const { flow, onmove, go } = open(1);
    flow.go(0);
    flow.push();
    await settle();
    expect(onmove).not.toHaveBeenCalled();
    flow.go(1);
    expect(go).toHaveBeenCalledTimes(2);
    await settle();
    expect(onmove.mock.calls).toEqual([[1]]);
  });

  it('adds the next entry after the one that the browser went back to', async () => {
    const { flow, onmove } = open(3);
    window.history.go(-2);
    await settle();
    flow.push();
    expect(window.history.state).toEqual({ flow: 2 });
    window.history.back();
    await settle();
    expect(onmove).toHaveBeenLastCalledWith(1);
  });

  describe('on close', () => {
    it('goes back over its entries, and reports nothing more', async () => {
      const { flow, onmove, go } = open(3);
      flow.close();
      expect(go.mock.calls).toEqual([[-3]]);
      await settle();
      expect(window.history.state).toBeNull();
      expect(onmove).not.toHaveBeenCalled();
    });

    it('stays where it is on the first step', () => {
      const { flow, go } = open();
      flow.close();
      expect(go).not.toHaveBeenCalled();
    });

    // Two moves at once could go back too far, and out of the app.
    it('does not move while the browser still moves', () => {
      const { flow, go } = open(3);
      flow.go(2);
      flow.close();
      expect(go.mock.calls).toEqual([[-1]]);
    });
  });

  // Each step scrolls to its own start. The browser would scroll to where the page was before.
  it('does not let the browser scroll while the flow is open', () => {
    const { flow } = open();
    expect(window.history.scrollRestoration).toBe('manual');
    flow.close();
    expect(window.history.scrollRestoration).toBe('auto');
  });

  it('does not let the browser scroll on the way back to the first step either', () => {
    const { flow } = open(2);
    flow.close();
    expect(window.history.scrollRestoration).toBe('manual');
  });

  describe('when a link in the tab changes the fragment', () => {
    it('stays at its depth when a share link arrives', async () => {
      const { flow, onmove } = open(2);
      const replace = vi.spyOn(window.history, 'replaceState');
      window.location.hash = '#setup=x';
      await settle();
      expect(onmove).not.toHaveBeenCalled();
      expect(replace.mock.calls).toEqual([[{ flow: 2 }, '']]);
      // The link added an entry, so Back shows the same step one more time.
      window.history.back();
      await settle();
      expect(onmove.mock.calls).toEqual([[2]]);
      flow.go(1);
      await settle();
      expect(onmove).toHaveBeenLastCalledWith(1);
    });

    it('adds no state to the entry of a link that arrives on the first step', async () => {
      const { onmove } = open();
      window.location.hash = '#setup=x';
      await settle();
      expect(onmove).not.toHaveBeenCalled();
      expect(window.history.state ?? null).toBeNull();
    });

    it('still finds the first step if the page has a fragment', async () => {
      window.history.replaceState(null, '', '/#notes');
      const { onmove } = open(1);
      window.history.back();
      await settle();
      expect(onmove.mock.calls).toEqual([[0]]);
    });
  });

  // Chromium keeps 50 entries and drops the oldest ones. It ignores a move to an entry that is gone.
  describe('when the browser dropped the oldest entries', () => {
    /** At depth 5, with room for the entries of depth 2 to 5. */
    function openFull() {
      vi.spyOn(window.history, 'length', 'get').mockReturnValue(4);
      return open(5);
    }

    it('goes back only to the oldest entry on close', () => {
      const { flow, go } = openFull();
      flow.close();
      expect(go.mock.calls).toEqual([[-3]]);
    });

    it('still opens each earlier step, in the oldest entry', async () => {
      const { flow, onmove, go } = openFull();
      flow.go(1);
      expect(go.mock.calls).toEqual([[-3]]);
      await settle();
      expect(onmove).toHaveBeenLastCalledWith(2);

      flow.go(1);
      expect(onmove).toHaveBeenLastCalledWith(1);
      expect(window.history.state).toEqual({ flow: 1 });
      flow.go(0);
      expect(onmove).toHaveBeenLastCalledWith(0);
      expect(window.history.state).toBeNull();
      expect(go).toHaveBeenCalledOnce();
      flow.close();
      expect(go).toHaveBeenCalledOnce();
    });
  });
});

describe('clearFlowHistory', () => {
  const fake = (state: unknown, length = 10) => ({
    state,
    length,
    go: vi.fn(),
    scrollRestoration: 'manual' as ScrollRestoration,
  });

  it('goes back over the entries of a flow that is not open now', () => {
    const history = fake({ flow: 3 });
    clearFlowHistory(history);
    expect(history.go.mock.calls).toEqual([[-3]]);
  });

  it.each([[null], ['x'], [{ flow: 0 }], [{ flow: -2 }]])(
    'does nothing on an entry with the state %j',
    (state) => {
      const history = fake(state);
      clearFlowHistory(history);
      expect(history.go).not.toHaveBeenCalled();
    },
  );

  // The browser scrolls after `popstate`, so a change in that event would be too early.
  it('lets the browser scroll again on the first entry, but only after the event', async () => {
    const first = fake(null);
    clearFlowHistory(first);
    expect(first.scrollRestoration).toBe('manual');
    await vi.waitFor(() => {
      expect(first.scrollRestoration).toBe('auto');
    });
  });

  it('goes back only as far as the browser has entries', () => {
    const full = fake({ flow: 59 }, 50);
    clearFlowHistory(full);
    expect(full.go.mock.calls).toEqual([[-49]]);
    // `history.go(0)` would load the page again, and again.
    const alone = fake({ flow: 3 }, 1);
    clearFlowHistory(alone);
    expect(alone.go).not.toHaveBeenCalled();
  });
});
