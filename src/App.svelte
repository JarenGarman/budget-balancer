<script lang="ts">
  import ConnectScreen from './components/ConnectScreen.svelte';
  import ForgetDevice from './components/ForgetDevice.svelte';
  import PlanPicker from './components/PlanPicker.svelte';
  import Workspace from './components/Workspace.svelte';
  import type { AppStore } from './lib/state/app.svelte';
  import { appErrorMessage } from './lib/state/messages';

  interface Props {
    store: AppStore;
  }

  let { store }: Props = $props();

  let authError = $derived(store.error?.source === 'auth' ? store.error.reason : null);
  const forget = (): void => {
    store.forgetDevice();
  };
  let connect = $derived(
    store.canConnect
      ? () => {
          store.connect();
        }
      : null,
  );

  let failureNote = $state<HTMLParagraphElement>();

  // The Delete button may have just left the page with the focus, so move the focus to the outcome.
  // Each failed deletion sets a new error object, so this also runs when the message stays the same.
  $effect(() => {
    if (store.error?.source === 'forget') failureNote?.focus();
  });
</script>

<header class="app-header">
  <h1>Budget Balancer</h1>
</header>

<main>
  {#if store.phase === 'signed-out'}
    <ConnectScreen
      {connect}
      error={authError}
      expired={false}
      forgotten={store.forgotten}
      linkWaiting={store.linkWaiting}
      {forget}
    />
  {:else if store.phase === 'choosing-plan'}
    <PlanPicker
      plans={store.plans}
      current={store.planId}
      choose={(id: string) => {
        void store.choosePlan(id);
      }}
    />
  {:else if store.planId !== null}
    <!-- An open plan stays on screen through expiry and errors, so Switch plan stays reachable. -->
    <Workspace {store} />
  {:else if store.phase === 'error' && store.error !== null}
    <section class="failure">
      <p role="alert" tabindex="-1" bind:this={failureNote}>{appErrorMessage(store.error)}</p>
      {#if store.error.source === 'ynab'}
        <button
          type="button"
          class="primary"
          onclick={() => {
            void store.retry();
          }}
        >
          Try again
        </button>
      {:else if store.error.source === 'forget'}
        <ForgetDevice {forget} />
      {/if}
    </section>
  {:else if store.phase === 'expired'}
    <ConnectScreen
      {connect}
      error={null}
      expired={true}
      forgotten={false}
      linkWaiting={store.linkWaiting}
      {forget}
    />
  {:else}
    <p role="status">Connecting to YNAB…</p>
  {/if}
</main>
