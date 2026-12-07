import { describe, expect, it, vi } from 'vitest';
import { boot } from './boot';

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

  it('leaves any other fragment in the URL', async () => {
    const { start, replaceState, location } = fakes('#setup=abc');
    await boot({ start }, location, { replaceState });
    expect(replaceState).not.toHaveBeenCalled();
    expect(start).toHaveBeenCalledWith('#setup=abc');
  });
});
