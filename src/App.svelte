<script lang="ts">
  import ConnectScreen from './components/ConnectScreen.svelte';
  import PlanPicker from './components/PlanPicker.svelte';
  import Workspace from './components/Workspace.svelte';
  import type { AppStore } from './lib/state/app.svelte';
  import { ynabErrorMessage } from './lib/state/messages';

  interface Props {
    store: AppStore;
    /** Starts the YNAB login; `null` when this build has no OAuth client ID. */
    connect: (() => void) | null;
  }

  let { store, connect }: Props = $props();

  let authError = $derived(store.error?.source === 'auth' ? store.error.reason : null);
</script>

<header class="app-header">
  <h1>Budget Balancer</h1>
</header>

<main>
  {#if store.phase === 'signed-out'}
    <ConnectScreen {connect} error={authError} expired={false} />
  {:else if store.phase === 'choosing-plan'}
    <PlanPicker
      plans={store.plans}
      current={store.planId}
      choose={(id: string) => {
        void store.choosePlan(id);
      }}
    />
  {:else if store.phase === 'error'}
    <section class="failure">
      <p role="alert">
        {store.error?.source === 'ynab'
          ? ynabErrorMessage(store.error.error)
          : 'Something went wrong.'}
      </p>
      <button
        type="button"
        class="primary"
        onclick={() => {
          void store.retry();
        }}
      >
        Try again
      </button>
    </section>
  {:else if store.planId !== null}
    <Workspace {store} {connect} />
  {:else if store.phase === 'expired'}
    <ConnectScreen {connect} error={null} expired={true} />
  {:else}
    <p role="status">Connecting to YNAB…</p>
  {/if}
</main>
