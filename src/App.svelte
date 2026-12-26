<script lang="ts">
  import { tick } from 'svelte';
  import ConnectScreen from './components/ConnectScreen.svelte';
  import ForgetDevice from './components/ForgetDevice.svelte';
  import PlanPicker from './components/PlanPicker.svelte';
  import SampleBar from './components/SampleBar.svelte';
  import { createTapGuard } from './components/tap-guard.svelte';
  import Workspace from './components/Workspace.svelte';
  import type { Sample } from './lib/sample/sample.svelte';
  import type { AppStore } from './lib/state/app.svelte';
  import { appErrorMessage } from './lib/state/messages';

  interface Props {
    store: AppStore;
    /** The sample plan. While it is open, it shows in place of the screens of `store`. */
    sample: Sample;
  }

  let { store, sample }: Props = $props();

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

  const trySample = (): void => {
    void sample.open();
  };

  let connectScreen = $state<{ focusHeading: () => void }>();

  /** The button goes away with the sample, so the focus moves to the start of the screen that opens. */
  async function leaveSample(): Promise<void> {
    sample.leave();
    await tick();
    connectScreen?.focusHeading();
  }

  // A press can make the page shorter, and a link can then move under the finger. The second tap of a
  // double tap would open it, and the user would leave the app (ADR 0026). The class is on the body,
  // because the footer is not part of the app (ADR 0010).
  const linkGuard = createTapGuard();
  $effect(() => {
    document.body.classList.toggle('no-link-presses', !linkGuard.ready);
  });

  let failureNote = $state<HTMLParagraphElement>();

  // The Delete button may have just left the page with the focus, so move the focus to the outcome.
  // Each failed deletion sets a new error object, so this also runs when the message stays the same.
  $effect(() => {
    if (store.error?.source === 'forget') failureNote?.focus();
  });
</script>

<!-- A touch presses what is under the finger when it lifts. Thus a second tap that starts in the wait
     starts the wait again. -->
<svelte:document
  onclick={() => {
    linkGuard.start();
  }}
  onpointerdown={() => {
    if (!linkGuard.ready) linkGuard.start();
  }}
/>

<header class="app-header">
  <h1>Budget Balancer</h1>
  {#if sample.store !== null}
    <SampleBar linkWaiting={store.linkWaiting} leave={() => void leaveSample()} />
  {/if}
</header>

<main>
  {#if sample.store !== null}
    <Workspace store={sample.store} sample />
  {:else if store.phase === 'signed-out'}
    <ConnectScreen
      bind:this={connectScreen}
      {connect}
      error={authError}
      expired={false}
      forgotten={store.forgotten}
      linkWaiting={store.linkWaiting}
      {forget}
      {trySample}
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
      bind:this={connectScreen}
      {connect}
      error={null}
      expired={true}
      forgotten={false}
      linkWaiting={store.linkWaiting}
      {forget}
      {trySample}
    />
  {:else}
    <p role="status">Connecting to YNAB…</p>
  {/if}
</main>
