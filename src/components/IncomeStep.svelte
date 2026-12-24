<!-- The income of the plan as a step of the flow (spec §5.4, §5.10). Each valid edit is saved at once,
     so both buttons only go on. -->
<script lang="ts">
  import type { IncomeSource } from '../lib/domain/types';
  import IncomeCalculator from './IncomeCalculator.svelte';
  import { createTapGuard } from './tap-guard.svelte';

  interface Props {
    sources: readonly IncomeSource[];
    onchange: (sources: IncomeSource[]) => void;
    onnext: () => void;
  }

  let { sources, onchange, onnext }: Props = $props();

  // The second tap of a double tap on the step before must not press anything here.
  const guard = createTapGuard();
  guard.start();
</script>

<div class="step">
  <h3
    tabindex="-1"
    {@attach (node: HTMLElement) => {
      node.focus();
    }}
  >
    What is your income?
  </h3>
  <div class="step" inert={!guard.ready}>
    <p>The app compares your goals with this amount.</p>
    <IncomeCalculator {sources} {onchange} />
    <div class="buttons">
      <button type="button" onclick={onnext}>Skip</button>
      <button type="button" class="primary" onclick={onnext}>Show my split</button>
    </div>
  </div>
</div>

<style>
  .step {
    display: grid;
    gap: var(--space-3);
  }

  h3,
  p {
    margin: 0;
  }

  h3 {
    font-size: 1.5rem;
    line-height: 1.25;
  }

  p {
    color: var(--muted);
  }

  .buttons {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    gap: var(--space-2);
  }
</style>
