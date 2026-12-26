import { mount } from 'svelte';
import App from './App.svelte';
import './app.css';
import { beginLogin } from './lib/auth/oauth';
import { readClientId } from './lib/config/config';
import { Sample } from './lib/sample/sample.svelte';
import { createAppStore } from './lib/state/app.svelte';
import { openStorage } from './lib/state/browser';
import { boot, shareLinkArrived } from './lib/state/boot';
import { clearFlowHistory } from './lib/state/flow-history';
import { openInNewTab } from './lib/state/links';
import { createYnabClient } from './lib/ynab/client';

const FORGET_CHANNEL = 'budget-balancer';
/** What a tab tells the others after its deletion: that it finished, or that it did not. */
const FORGET_MESSAGE = 'forget';
const FORGET_UNFINISHED_MESSAGE = 'forget-unfinished';

const target = document.getElementById('app');
if (!target) {
  throw new Error('Missing #app mount element in index.html');
}

function startApp(app: HTMLElement): ReturnType<typeof mount> | null {
  const storages = openStorage(window);
  if (storages === null) {
    app.textContent =
      'Budget Balancer needs storage for this site. Allow site data in your browser settings, then reload the page.';
    return null;
  }
  const { storage, session } = storages;
  const clientId = readClientId(import.meta.env);
  // Deleting this device's data in one tab deletes it in the others too, so none of them keeps
  // the sign-in or writes the setup back (spec §5.11).
  const tabs = 'BroadcastChannel' in window ? new BroadcastChannel(FORGET_CHANNEL) : null;
  const store = createAppStore({
    storage,
    session,
    client: (token) => createYnabClient(token),
    now: () => Date.now(),
    beginLogin:
      clientId === null
        ? null
        : () => {
            beginLogin(session, window.location, clientId);
          },
    ...(tabs === null
      ? {}
      : {
          announceForget: (finished) => {
            tabs.postMessage(finished ? FORGET_MESSAGE : FORGET_UNFINISHED_MESSAGE);
          },
        }),
  });
  tabs?.addEventListener('message', (event: MessageEvent) => {
    if (event.data === FORGET_MESSAGE) store.forgetDevice('other-tab');
    if (event.data === FORGET_UNFINISHED_MESSAGE) store.forgetDevice('other-tab-unfinished');
  });
  // The store turns every expected failure into state the user sees; a rejection here is a bug,
  // already shown as "Something went wrong", and left for the browser to report in the console.
  void boot(store, window.location, window.history);
  window.addEventListener('hashchange', () => {
    void shareLinkArrived(store, window.location, window.history);
  });
  // Here and not in a component, because the browser can arrive on an entry of the flow while any
  // screen shows, also while the plan loads.
  window.addEventListener('popstate', () => {
    clearFlowHistory(window.history);
  });
  const sample = new Sample(() => Date.now());
  // On the document, because the footer is not part of the app (ADR 0010). The answers in the sample are
  // in memory only, as a change that is not saved is (ADR 0025).
  document.addEventListener('click', (event) => {
    if (sample.store !== null || store.hasUnsavedChanges) openInNewTab(event);
  });
  return mount(App, { target: app, props: { store, sample } });
}

export default startApp(target);
