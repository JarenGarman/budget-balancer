/** What runs once when the page loads. */
import { isOAuthResponse } from '../auth/oauth';

/**
 * Starts the store with the URL fragment. An OAuth fragment holds the token, so it is removed
 * from the URL (and so from history and bookmarks) before anything else runs (spec §5.1). Any
 * other fragment, such as a share link, is left for its own handler.
 */
export async function boot(
  store: { start(hash: string): Promise<void> },
  location: Pick<Location, 'hash' | 'pathname' | 'search'>,
  history: Pick<History, 'replaceState'>,
): Promise<void> {
  const hash = location.hash;
  if (isOAuthResponse(hash)) {
    history.replaceState(null, '', `${location.pathname}${location.search}`);
  }
  await store.start(hash);
}
