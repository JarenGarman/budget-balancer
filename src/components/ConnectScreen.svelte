<script lang="ts">
  import type { AuthError } from '../lib/auth/oauth';
  import { authErrorMessage } from '../lib/state/messages';

  interface Props {
    /** Starts the YNAB login; `null` when this build has no OAuth client ID. */
    connect: (() => void) | null;
    /** Why the last sign-in failed, if it did. */
    error: AuthError | null;
    /** The connection expired, so this is a reconnect. */
    expired: boolean;
  }

  let { connect, error, expired }: Props = $props();
</script>

<section class="connect" aria-labelledby="connect-heading">
  <h2 id="connect-heading">{expired ? 'Reconnect to YNAB' : 'Connect to YNAB'}</h2>
  {#if expired}
    <p>Your connection to YNAB has expired. Your setup and preview are saved on this device.</p>
  {:else}
    <p>
      Budget Balancer reads your plan's goals with a read-only token. It never changes anything in
      YNAB.
    </p>
  {/if}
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
</section>

<style>
  .connect {
    max-width: 36rem;
    margin-inline: auto;
  }
</style>
