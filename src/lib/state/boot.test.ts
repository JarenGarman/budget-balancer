import { describe, expect, it, vi } from 'vitest';
import { boot, shareLinkArrived } from './boot';

function fakes(hash: string) {
  const start = vi.fn(() => Promise.resolve());
  const replaceState = vi.fn();
  const location = { hash, pathname: '/app/', search: '?x=1' };
  return { start, replaceState, location };
}

describe('boot', () => {
  it('removes an OAuth fragment from the URL before starting the store with it', async () => {
    const { start, replaceState, location } = fakes('#access_token=t&state=s');
    start.mockImplementation(() => {
      expect(replaceState).toHaveBeenCalledWith(null, '', '/app/?x=1');
      return Promise.resolve();
    });
    await boot({ start }, location, { replaceState });
    expect(start).toHaveBeenCalledWith('#access_token=t&state=s');
  });

  it('removes a share link from the URL before starting the store with it', async () => {
    const { start, replaceState, location } = fakes('#setup=abc');
    start.mockImplementation(() => {
      expect(replaceState).toHaveBeenCalledWith(null, '', '/app/?x=1');
      return Promise.resolve();
    });
    await boot({ start }, location, { replaceState });
    expect(start).toHaveBeenCalledWith('#setup=abc');
  });

  it('leaves any other fragment in the URL', async () => {
    const { start, replaceState, location } = fakes('#notes');
    await boot({ start }, location, { replaceState });
    expect(replaceState).not.toHaveBeenCalled();
    expect(start).toHaveBeenCalledWith('#notes');
  });
});

describe('shareLinkArrived', () => {
  it('removes a share link from the URL and hands it to the store', async () => {
    const { replaceState, location } = fakes('#setup=abc');
    const openShareLink = vi.fn(() => {
      expect(replaceState).toHaveBeenCalledWith(null, '', '/app/?x=1');
      return Promise.resolve();
    });
    await shareLinkArrived({ openShareLink }, location, { replaceState });
    expect(replaceState).toHaveBeenCalledWith(null, '', '/app/?x=1');
    expect(openShareLink).toHaveBeenCalledWith('#setup=abc');
  });

  it('ignores any other fragment', async () => {
    const { replaceState, location } = fakes('#notes');
    const openShareLink = vi.fn(() => Promise.resolve());
    await shareLinkArrived({ openShareLink }, location, { replaceState });
    expect(replaceState).not.toHaveBeenCalled();
    expect(openShareLink).not.toHaveBeenCalled();
  });
});
