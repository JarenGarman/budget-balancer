<script lang="ts">
  import type { PlanSummary } from '../lib/ynab/schemas';

  interface Props {
    plans: readonly PlanSummary[];
    /** ID of the plan that is open, if any. */
    current: string | null;
    choose: (id: string) => void;
  }

  let { plans, current, choose }: Props = $props();
</script>

<section class="picker" aria-labelledby="picker-heading">
  <h2 id="picker-heading">Choose a plan</h2>
  {#if plans.length === 0}
    <p>No plans found in your YNAB account. Create one in YNAB, then reload this page.</p>
  {:else}
    <ul>
      {#each plans as plan (plan.id)}
        <li>
          <button
            type="button"
            aria-current={plan.id === current ? 'true' : undefined}
            onclick={() => {
              choose(plan.id);
            }}
          >
            {plan.name}
          </button>
        </li>
      {/each}
    </ul>
  {/if}
</section>

<style>
  .picker {
    max-width: 36rem;
    margin-inline: auto;
  }
  ul {
    list-style: none;
    padding: 0;
    display: grid;
    gap: 0.5rem;
  }
  button {
    width: 100%;
    text-align: start;
  }
  button[aria-current='true'] {
    font-weight: 700;
    border-width: 2px;
    border-color: var(--accent);
  }
</style>
