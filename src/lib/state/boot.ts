/** What runs once when the page loads. */
import { isOAuthResponse } from '../auth/oauth';
import { isShareLink } from '../setup/share';
import { clearFlowHistory } from './flow-history';

/**
 * Starts the store with the URL fragment. An OAuth fragment holds the token and a share link
 * holds the household's setup, so either is removed from the URL (and so from history and
 * bookmarks) before anything else runs (spec §5.1, §5.9). Any other fragment is left alone.
 *
 * A reload during the flow leaves the entries of its steps in the history. They are of no use after
 * it, so the browser goes back over them (ADR 0021).
 */
export async function boot(
  store: { start(hash: string): Promise<void> },
  location: Pick<Location, 'hash' | 'pathname' | 'search'>,
  history: Pick<History, 'replaceState' | 'state' | 'length' | 'go' | 'scrollRestoration'>,
): Promise<void> {
  const hash = location.hash;
  if (isOAuthResponse(hash) || isShareLink(hash)) {
    history.replaceState(null, '', `${location.pathname}${location.search}`);
  } else {
    clearFlowHistory(history);
  }
  await store.start(hash);
}

/**
 * Runs when the URL fragment changes after load, as when a share link is opened in a tab that
 * already has the app. A share link is removed from the URL and handed to the store; anything
 * else is ignored. The state of the entry stays: an open flow has its step there (ADR 0021).
 */
export async function shareLinkArrived(
  store: { openShareLink(hash: string): Promise<void> },
  location: Pick<Location, 'hash' | 'pathname' | 'search'>,
  history: Pick<History, 'replaceState' | 'state'>,
): Promise<void> {
  const hash = location.hash;
  if (!isShareLink(hash)) return;
  history.replaceState(history.state, '', `${location.pathname}${location.search}`);
  await store.openShareLink(hash);
}
