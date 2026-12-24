/**
 * The steps of the flow in the browser's history, so that the browser's Back goes back one step
 * (ADR 0021). A depth is an index in the list of steps that `Flow.svelte` holds.
 *
 * The state of an entry is `{ flow: depth }` and nothing else. The entry of the first step has no
 * state: it was there before the flow, and Back leaves the app from it.
 */
import * as v from 'valibot';

export interface FlowHistory {
  /** Adds an entry for the step at the next depth. The browser drops the entries after this one. */
  push(): void;
  /**
   * Goes to the entry at `depth`. `onmove` then reports it, or a depth on the way there if a share
   * link added an entry. Does nothing while the browser still moves.
   */
  go(depth: number): void;
  /** Goes back over all entries of the flow and stops listening. Calls `onmove` no more. */
  close(): void;
}

/** The browser gives the state back as unknown data. */
const EntryState = v.object({ flow: v.pipe(v.number(), v.integer(), v.minValue(1)) });

/** The depth of an entry with this state, or 0 if the flow did not add the entry. */
function depthOf(state: unknown): number {
  const entry = v.safeParse(EntryState, state);
  return entry.success ? entry.output.flow : 0;
}

/**
 * Starts at depth 0, on the entry that is open now.
 *
 * @param onmove - Called with the new depth after the browser went to another entry.
 */
export function openFlowHistory(
  win: Pick<Window, 'history' | 'location' | 'addEventListener' | 'removeEventListener'>,
  onmove: (depth: number) => void,
): FlowHistory {
  const { history, location } = win;
  const { hash } = location;
  let depth = 0;
  /**
   * The lowest depth that still has an entry. A browser drops the oldest entries of a long history
   * (Chromium keeps 50), and ignores a move to an entry that is gone.
   */
  let oldest = 0;
  /** Whether a move that `go` asked for is not done yet. A second one could leave the app. */
  let moving = false;

  function onpopstate(): void {
    const to = depthOf(history.state);
    // A link that opens in this tab, such as a share link, adds an entry with no state. It is not
    // the entry of the first step: that one has the fragment that the page had at the start.
    if (to === 0 && location.hash !== hash) {
      if (depth > 0) history.replaceState({ flow: depth }, '');
      return;
    }
    moving = false;
    depth = to;
    onmove(to);
  }
  win.addEventListener('popstate', onpopstate);
  // Each step scrolls to its own start. After Back, the browser would scroll to where the page was
  // before. The entries that `push` adds get this value too.
  history.scrollRestoration = 'manual';

  return {
    push() {
      moving = false;
      depth += 1;
      history.pushState({ flow: depth }, '');
      oldest = Math.max(oldest, depth - (history.length - 1));
    },
    go(to) {
      if (moving) return;
      const delta = Math.max(to, oldest) - depth;
      if (delta !== 0) {
        moving = true;
        history.go(delta);
      } else if (to < depth) {
        // The entry of that step is gone. The oldest entry that is left takes its place.
        depth = to;
        oldest = to;
        history.replaceState(to === 0 ? null : { flow: to }, '');
        onmove(to);
      }
    },
    close() {
      win.removeEventListener('popstate', onpopstate);
      // If the browser still moves, `clearFlowHistory` does the rest when it arrives.
      if (moving) return;
      if (depth > oldest) history.go(oldest - depth);
      else history.scrollRestoration = 'auto';
    },
  };
}

/**
 * Goes back over the entries of a flow that is not open now: after a reload, or when the browser's
 * Forward opens one of them. On any other entry, lets the browser keep the scroll position again.
 * Call it when the page loads and for each `popstate` while no flow is open.
 */
export function clearFlowHistory(
  history: Pick<History, 'state' | 'length' | 'go' | 'scrollRestoration'>,
): void {
  const depth = depthOf(history.state);
  if (depth === 0) {
    // Later, because the browser scrolls after `popstate`.
    setTimeout(() => {
      history.scrollRestoration = 'auto';
    });
    return;
  }
  const back = Math.min(depth, history.length - 1);
  // `go(0)` would load the page again.
  if (back > 0) history.go(-back);
}
