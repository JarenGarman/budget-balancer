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
  it('adds an entry with only its position, and none for the first step', () => {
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
  it('reports the depth that is open at once, and does not move', () => {
    const { flow, onmove, go } = open(2);
    flow.go(2);
    expect(go).not.toHaveBeenCalled();
    expect(onmove.mock.calls).toEqual([[2]]);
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
  it('does not let the browser scroll while the flow is open', async () => {
    const { flow } = open();
    expect(window.history.scrollRestoration).toBe('manual');
    flow.close();
    await vi.waitFor(() => {
      expect(window.history.scrollRestoration).toBe('auto');
    });
  });

  it('does not let the browser scroll if the flow opens just after another one closed', async () => {
    open().flow.close();
    open();
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(window.history.scrollRestoration).toBe('manual');
  });

  it('does not let the browser scroll on the way back to the first step either', () => {
    const { flow } = open(2);
    flow.close();
    expect(window.history.scrollRestoration).toBe('manual');
  });

  // An entry of another flow can be left if the browser refused to go back over it.
  it('takes an entry that has the state of an earlier flow for the first step', async () => {
    window.history.replaceState({ flow: 7 }, '');
    const { flow, onmove, go } = open();
    expect(window.history.state).toBeNull();
    flow.push();
    flow.go(0);
    await settle();
    expect(go.mock.calls).toEqual([[-1]]);
    expect(onmove.mock.calls).toEqual([[0]]);
    expect(window.history.state).toBeNull();
  });

  it('goes back at once from an entry that it did not add', async () => {
    const earlier = open(3);
    earlier.flow.close();
    await settle();
    const { flow, onmove } = open();
    window.history.go(2);
    await settle();
    expect(window.history.state).toBeNull();
    expect(onmove).toHaveBeenLastCalledWith(0);
    flow.push();
    flow.go(0);
    await settle();
    expect(window.history.state).toBeNull();
  });

  // Two moves at once could go back too far, and out of the app.
  it('does not take a press while it goes back from an entry that it did not add', () => {
    const { flow, go } = open(1);
    go.mockImplementation(() => undefined);
    arrive({ flow: 5 });
    expect(go.mock.calls).toEqual([[-4]]);
    flow.go(0);
    expect(go).toHaveBeenCalledOnce();
  });

  describe('when a link in the tab changes the fragment', () => {
    /** Opens a link in the tab, as the address bar does. `main.ts` then removes a share link. */
    async function openLink(hash = '#setup=x'): Promise<void> {
      window.location.hash = hash;
      await settle();
    }

    it('keeps the step, and counts the entry that the link added', async () => {
      const { flow, onmove, go } = open(2);
      await openLink();
      expect(onmove).not.toHaveBeenCalled();
      expect(window.history.state).toEqual({ flow: 3 });
      // Back shows the same step one more time.
      window.history.back();
      await settle();
      expect(onmove.mock.calls).toEqual([[2]]);
      window.history.forward();
      await settle();
      expect(onmove).toHaveBeenLastCalledWith(2);
      flow.go(1);
      expect(go).toHaveBeenLastCalledWith(-2);
      await settle();
      expect(onmove).toHaveBeenLastCalledWith(1);
    });

    it('goes back over the entry of the link too on close', async () => {
      const { flow, go } = open(2);
      await openLink();
      flow.push();
      flow.close();
      expect(go.mock.calls).toEqual([[-4]]);
      await settle();
      expect(window.history.state).toBeNull();
    });

    it('goes back to the first step after a link on it', async () => {
      const { flow, onmove } = open();
      await openLink('#notes');
      expect(onmove).not.toHaveBeenCalled();
      flow.push();
      flow.go(0);
      await settle();
      expect(onmove).toHaveBeenLastCalledWith(0);
      // It takes the next press again.
      flow.push();
      flow.go(0);
      await settle();
      expect(onmove).toHaveBeenCalledTimes(2);
    });

    it('goes back to the first step if the page had a fragment that the link removed', async () => {
      window.history.replaceState(null, '', '/#notes');
      const { flow, onmove } = open();
      await openLink();
      window.history.replaceState(window.history.state, '', '/');
      flow.push();
      flow.go(0);
      await settle();
      expect(onmove).toHaveBeenLastCalledWith(0);
      window.history.back();
      await settle();
      expect(window.location.hash).toBe('#notes');
      expect(onmove).toHaveBeenLastCalledWith(0);
    });

    it('still finds the first step if the page has a fragment', async () => {
      window.history.replaceState(null, '', '/#notes');
      const { onmove } = open(1);
      window.history.back();
      await settle();
      expect(onmove.mock.calls).toEqual([[0]]);
    });

    it('takes the next press if the link came before the browser moved', async () => {
      const { flow, onmove } = open(2);
      flow.go(1);
      window.dispatchEvent(new PopStateEvent('popstate', { state: null }));
      onmove.mockClear();
      await settle();
      flow.go(0);
      await settle();
      expect(onmove).toHaveBeenLastCalledWith(0);
    });

    // In WebKit, an entry that a link adds lets the browser scroll, and so do the entries after it.
    it('does not let the browser scroll on the entry of the link', async () => {
      open(1);
      window.history.scrollRestoration = 'auto';
      await openLink();
      expect(window.history.scrollRestoration).toBe('manual');
    });
  });

  // Chromium and Firefox keep 50 entries and drop the oldest ones. A flow must not lose its first one.
  describe('in a long flow', () => {
    /** At step 59, with an entry for the steps 19 to 59. */
    const openLong = () => open(59);

    it('adds 40 entries, and no more', async () => {
      const push = vi.spyOn(window.history, 'pushState');
      const { flow, go } = openLong();
      expect(push).toHaveBeenCalledTimes(40);
      expect(window.history.state).toEqual({ flow: 40 });
      flow.close();
      expect(go.mock.calls).toEqual([[-40]]);
      await settle();
      expect(window.history.state).toBeNull();
    });

    it("goes back one step for each of the browser's Back", async () => {
      const { onmove } = openLong();
      for (let i = 0; i < 40; i += 1) {
        window.history.back();
        await settle();
      }
      expect(onmove.mock.calls).toEqual(Array.from({ length: 40 }, (_, i) => [58 - i]));
      expect(window.history.state).toBeNull();
    });

    it('still opens the steps that have no entry, and goes forward from each one', async () => {
      const { flow, onmove, go } = openLong();
      flow.go(18);
      expect(go.mock.calls).toEqual([[-40]]);
      await settle();
      expect(onmove.mock.calls).toEqual([[18]]);
      // The first entry takes the step, so the browser does not move.
      flow.go(17);
      expect(go).toHaveBeenCalledOnce();
      expect(onmove).toHaveBeenLastCalledWith(17);
      window.history.forward();
      await settle();
      expect(onmove).toHaveBeenLastCalledWith(18);
      flow.go(0);
      await settle();
      expect(onmove).toHaveBeenLastCalledWith(0);
      flow.push();
      window.history.back();
      await settle();
      expect(onmove).toHaveBeenLastCalledWith(0);
    });

    it('goes back to each step also after a link', async () => {
      const { flow, onmove } = open(10);
      window.location.hash = '#setup=x';
      await settle();
      for (let at = 11; at <= 52; at += 1) flow.push();
      for (let at = 51; at >= 0; at -= 1) {
        flow.go(at);
        await settle();
        expect(onmove).toHaveBeenLastCalledWith(at);
      }
    });
  });
});

describe('clearFlowHistory', () => {
  const fake = (state: unknown) => ({
    state,
    go: vi.fn(),
    scrollRestoration: 'manual' as ScrollRestoration,
  });

  it('goes back over the entries of a flow that is not open now', () => {
    const history = fake({ flow: 3 });
    clearFlowHistory(history);
    expect(history.go.mock.calls).toEqual([[-3]]);
  });

  it.each([[null], ['x'], [{ flow: 0 }], [{ flow: -2 }]])(
    'does not move on an entry with the state %j',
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

  // An open flow answers `popstate` itself.
  it('does nothing while a flow is open', async () => {
    const { flow } = open();
    const step = fake({ flow: 3 });
    clearFlowHistory(step);
    expect(step.go).not.toHaveBeenCalled();
    const first = fake(null);
    clearFlowHistory(first);
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(first.scrollRestoration).toBe('manual');
    flow.close();
    clearFlowHistory(step);
    expect(step.go.mock.calls).toEqual([[-3]]);
  });
});
