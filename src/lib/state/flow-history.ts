/**
 * The steps of the flow in the browser's history, so that the browser's Back goes back one step
 * (ADR 0021). A depth is an index in the list of steps that `Flow.svelte` holds.
 *
 * The state of an entry is `{ flow: position }` and nothing else. The position is how many entries
 * are between this one and the first one of the flow. The first entry has no state: it was there
 * before the flow, and Back leaves the app from it. A position is not a depth, because a link can add
 * an entry and a long flow has more steps than entries.
 */
import * as v from 'valibot';

export interface FlowHistory {
  /** Adds the step at the next depth. The browser drops the entries after the open one. */
  push(): void;
  /**
   * Goes to the step at `depth`. Calls `onmove` when the browser is there, or at once if that entry is
   * open now. Does nothing while the browser still moves.
   */
  go(depth: number): void;
  /** Goes back over all entries of the flow and stops listening. Calls `onmove` no more. */
  close(): void;
}

/**
 * The most entries that the steps of a flow add. Chromium and Firefox keep 50 entries for a tab, drop
 * the oldest ones and ignore a move to one that is gone. This limit keeps the first entry of the flow,
 * and leaves room for the entries of links.
 */
const MAX_ENTRIES = 40;

/** The browser gives the state back as unknown data. */
const EntryState = v.object({ flow: v.pipe(v.number(), v.integer(), v.minValue(1)) });

/** The position of an entry with this state, or `null` if the flow did not mark the entry. */
function positionOf(state: unknown): number | null {
  const entry = v.safeParse(EntryState, state);
  return entry.success ? entry.output.flow : null;
}

/** Whether a flow is open. It then answers `popstate` itself. */
let flowIsOpen = false;

/**
 * Starts at depth 0, on the entry that is open now. Close it before the next one opens.
 *
 * @param onmove - Called with the new depth after the browser went to another entry.
 */
export function openFlowHistory(
  win: Pick<Window, 'history' | 'location' | 'addEventListener' | 'removeEventListener'>,
  onmove: (depth: number) => void,
): FlowHistory {
  const { history, location } = win;
  const { hash } = location;
  /** The position of the open entry. */
  let at = 0;
  /** The depth of the step that each entry shows, by position. */
  let depths: readonly number[] = [0];
  /** The depth of the open step. */
  let depth = 0;
  /** Whether a move that this module asked for is not done yet. A second one could leave the app. */
  let moving = false;

  function onpopstate(): void {
    moving = false;
    const marked = positionOf(history.state);
    // A link that opens in this tab, such as a share link, adds an entry with no state. It is not
    // the first entry: that one has the fragment that the page had at the start. The step stays.
    if (marked === null && location.hash !== hash) {
      at += 1;
      depths = [...depths.slice(0, at), depth];
      history.replaceState({ flow: at }, '');
      history.scrollRestoration = 'manual';
      return;
    }
    const position = marked ?? 0;
    const to = depths[position];
    if (to === undefined) {
      // An earlier flow added this entry, and it stays until this flow adds one.
      moving = true;
      history.go(at - position);
      return;
    }
    at = position;
    depth = to;
    onmove(to);
  }

  flowIsOpen = true;
  win.addEventListener('popstate', onpopstate);
  if (positionOf(history.state) !== null) history.replaceState(null, '');
  // Each step scrolls to its own start. After Back, the browser would scroll to where the page was
  // before. The entries that `push` adds get this value too.
  history.scrollRestoration = 'manual';

  return {
    push() {
      moving = false;
      depth += 1;
      if (at < MAX_ENTRIES) {
        at += 1;
        depths = [...depths.slice(0, at), depth];
        history.pushState({ flow: at }, '');
      } else {
        // Each entry takes the step after its own, and the first step of the list has no entry then.
        depths = [...depths.slice(1, at + 1), depth];
      }
    },
    go(to) {
      if (moving) return;
      let position = depths.lastIndexOf(to);
      if (position === -1) {
        // The step has no entry. The first entry takes it, and each other one takes a step as near.
        const [first = 0] = depths;
        depths = depths.map((d) => d - first + to);
        position = 0;
      }
      if (position === at) {
        depth = to;
        onmove(to);
      } else {
        moving = true;
        history.go(position - at);
      }
    },
    close() {
      flowIsOpen = false;
      win.removeEventListener('popstate', onpopstate);
      // If the browser still moves, the listener in `main.ts` does the rest when it arrives.
      if (!moving) clearFlowHistory(history);
    },
  };
}

/**
 * Goes back over the entries of a flow that is not open now: when it closes, after a reload, or when
 * the browser's Forward opens one of them. On any other entry, lets the browser keep the scroll
 * position again. Call it when the page loads and for each `popstate`. An open flow answers that event
 * itself, so this does nothing then.
 */
export function clearFlowHistory(
  history: Pick<History, 'state' | 'go' | 'scrollRestoration'>,
): void {
  if (flowIsOpen) return;
  const position = positionOf(history.state);
  if (position !== null) {
    history.go(-position);
    return;
  }
  // Later, because the browser scrolls after `popstate`.
  setTimeout(() => {
    if (!flowIsOpen) history.scrollRestoration = 'auto';
  });
}
