import { mount } from 'svelte';
import App from './App.svelte';
import './app.css';
import { beginLogin } from './lib/auth/oauth';
import { readClientId } from './lib/config/config';
import { createAppStore } from './lib/state/app.svelte';
import { openStorage } from './lib/state/browser';
import { boot, shareLinkArrived } from './lib/state/boot';
import { createYnabClient } from './lib/ynab/client';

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
  });
  // The store turns every expected failure into state the user sees; a rejection here is a bug,
  // already shown as "Something went wrong", and left for the browser to report in the console.
  void boot(store, window.location, window.history);
  window.addEventListener('hashchange', () => {
    void shareLinkArrived(store, window.location, window.history);
  });
  return mount(App, { target: app, props: { store } });
}

export default startApp(target);
