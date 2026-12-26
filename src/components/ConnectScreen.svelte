<script lang="ts">
  import type { AuthError } from '../lib/auth/oauth';
  import { authErrorMessage } from '../lib/state/messages';
  import ForgetDevice from './ForgetDevice.svelte';
  import TutorialNote from './TutorialNote.svelte';

  interface Props {
    /** Starts the YNAB login; `null` when this build has no OAuth client ID. */
    connect: (() => void) | null;
    /** Why the last sign-in failed, if it did. */
    error: AuthError | null;
    /** The connection expired, so this is a reconnect. */
    expired: boolean;
    /** This device's data was just deleted. */
    forgotten: boolean;
    /**
     * A share link is held in `sessionStorage`, to be offered once a plan's categories load
     * (spec §5.9).
     */
    linkWaiting: boolean;
    /** Deletes this app's data from the browser and signs out. */
    forget: () => void;
    /** Opens the sample plan. */
    trySample: () => void;
  }

  let { connect, error, expired, forgotten, linkWaiting, forget, trySample }: Props = $props();

  let heading = $state<HTMLHeadingElement>();
  let deletedNote = $state<HTMLParagraphElement>();

  // The control that deleted the data may have just left the page, so move focus to the outcome.
  $effect(() => {
    if (forgotten) deletedNote?.focus();
  });

  /**
   * Moves the focus to the heading. Call it after another screen goes away. If the data was deleted, the
   * focus stays on that message.
   */
  export function focusHeading(): void {
    if (!forgotten) heading?.focus();
  }
</script>

<section class="connect" aria-labelledby="connect-heading">
  <h2 id="connect-heading" tabindex="-1" bind:this={heading}>
    {expired ? 'Reconnect to YNAB' : 'Connect to YNAB'}
  </h2>
  {#if expired}
    <p>Your connection to YNAB has expired. Reconnect to keep working.</p>
  {:else}
    <p>
      Budget Balancer reads your plan's goals with a read-only token. It never changes anything in
      YNAB.
    </p>
  {/if}
  <!-- Always on the page and filled when a link is held: screen readers announce what is added to
       a status, not a status added with its text in place. Empty, it takes no space. -->
  <div role="status">
    {#if linkWaiting}
      <p>A shared setup is waiting. It will be shown after you connect and open a plan.</p>
    {/if}
  </div>
  {#if forgotten}
    <p role="status" tabindex="-1" bind:this={deletedNote}>
      Your data on this device has been deleted.
    </p>
  {/if}
  <p><a href="/privacy.html">Privacy policy</a></p>
  <TutorialNote />
  {#if error !== null}
    <p role="alert" class="error">{authErrorMessage(error)}</p>
  {/if}
  <button type="button" class="primary" disabled={connect === null} onclick={() => connect?.()}>
    {expired ? 'Reconnect YNAB' : 'Connect YNAB'}
  </button>
  {#if connect === null}
    <p class="note">
      This build has no YNAB client ID. Set <code>VITE_YNAB_CLIENT_ID</code> in <code>.env</code> and
      rebuild.
    </p>
  {/if}
  <!-- It needs no client ID, so it also works in a build that cannot connect. -->
  <div class="sample">
    <button type="button" onclick={trySample}>Try a sample plan</button>
    <p>
      The sample shows an invented household. You need no YNAB account for it, and the app saves
      nothing that you do there.
    </p>
  </div>
  <h3>Your data</h3>
  <ForgetDevice {forget} />
</section>

<style>
  .connect {
    max-width: 36rem;
    margin-inline: auto;
    padding: var(--space-4);
    background: var(--surface);
    border: 1px solid var(--surface-raised);
    border-radius: var(--radius);
  }

  .sample {
    margin-block-start: var(--space-3);
  }
</style>
