import { describe, expect, it, vi } from 'vitest';
import { boot, shareLinkArrived } from './boot';

function fakes(hash: string) {
  const start = vi.fn(() => Promise.resolve());
  const replaceState = vi.fn();
  const go = vi.fn();
  const location = { hash, pathname: '/app/', search: '?x=1' };
  /** The browser's history, on an entry with this state. */
  const history = (state: unknown = null) => ({
    replaceState,
    go,
    length: 10,
    state,
    scrollRestoration: 'auto' as const,
  });
  return { start, replaceState, go, location, history };
}

describe('boot', () => {
  it('removes an OAuth fragment from the URL before starting the store with it', async () => {
    const { start, replaceState, location, history } = fakes('#access_token=t&state=s');
    start.mockImplementation(() => {
      expect(replaceState).toHaveBeenCalledWith(null, '', '/app/?x=1');
      return Promise.resolve();
    });
    await boot({ start }, location, history());
    expect(start).toHaveBeenCalledWith('#access_token=t&state=s');
  });

  it('removes a share link from the URL before starting the store with it', async () => {
    const { start, replaceState, location, history } = fakes('#setup=abc');
    start.mockImplementation(() => {
      expect(replaceState).toHaveBeenCalledWith(null, '', '/app/?x=1');
      return Promise.resolve();
    });
    await boot({ start }, location, history());
    expect(start).toHaveBeenCalledWith('#setup=abc');
  });

  it('leaves any other fragment in the URL', async () => {
    const { start, replaceState, location, history } = fakes('#notes');
    await boot({ start }, location, history());
    expect(replaceState).not.toHaveBeenCalled();
    expect(start).toHaveBeenCalledWith('#notes');
  });

  // Before the store starts, because the flow can open by itself as soon as the store has a plan.
  it('goes back over the entries of the flow that was open before a reload', async () => {
    const { start, go, location, history } = fakes('');
    start.mockImplementation(() => {
      expect(go.mock.calls).toEqual([[-3]]);
      return Promise.resolve();
    });
    await boot({ start }, location, history({ flow: 3 }));
    expect(start).toHaveBeenCalledOnce();
  });

  it('stays on an entry that is not from the flow', async () => {
    const { start, go, location, history } = fakes('');
    await boot({ start }, location, history());
    expect(go).not.toHaveBeenCalled();
  });
});

describe('shareLinkArrived', () => {
  it('removes a share link from the URL and hands it to the store', async () => {
    const { replaceState, location, history } = fakes('#setup=abc');
    const openShareLink = vi.fn(() => {
      expect(replaceState).toHaveBeenCalledWith(null, '', '/app/?x=1');
      return Promise.resolve();
    });
    await shareLinkArrived({ openShareLink }, location, history());
    expect(replaceState).toHaveBeenCalledWith(null, '', '/app/?x=1');
    expect(openShareLink).toHaveBeenCalledWith('#setup=abc');
  });

  it('keeps the state of the entry, which holds the step of an open flow', async () => {
    const { replaceState, location, history } = fakes('#setup=abc');
    const openShareLink = vi.fn(() => Promise.resolve());
    await shareLinkArrived({ openShareLink }, location, history({ flow: 3 }));
    expect(replaceState.mock.calls).toEqual([[{ flow: 3 }, '', '/app/?x=1']]);
  });

  it('ignores any other fragment', async () => {
    const { replaceState, location, history } = fakes('#notes');
    const openShareLink = vi.fn(() => Promise.resolve());
    await shareLinkArrived({ openShareLink }, location, history());
    expect(replaceState).not.toHaveBeenCalled();
    expect(openShareLink).not.toHaveBeenCalled();
  });
});
