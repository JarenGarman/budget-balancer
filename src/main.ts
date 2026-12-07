import { mount } from 'svelte';
import App from './App.svelte';
import './app.css';
import { beginLogin } from './lib/auth/oauth';
import { readClientId } from './lib/config/config';
import { createAppStore } from './lib/state/app.svelte';
import { boot } from './lib/state/boot';
import { createYnabClient } from './lib/ynab/client';

const target = document.getElementById('app');
if (!target) {
  throw new Error('Missing #app mount element in index.html');
}

const store = createAppStore({
  storage: localStorage,
  session: sessionStorage,
  client: (token) => createYnabClient(token),
  now: () => Date.now(),
});

const clientId = readClientId(import.meta.env);
const connect =
  clientId === null
    ? null
    : () => {
        beginLogin(sessionStorage, window.location, clientId);
      };

void boot(store, window.location, window.history);

export default mount(App, { target, props: { store, connect } });
