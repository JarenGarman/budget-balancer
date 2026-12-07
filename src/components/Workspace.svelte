<script lang="ts">
  import { MediaQuery } from 'svelte/reactivity';
  import type { Group } from '../lib/domain/types';
  import type { AppStore } from '../lib/state/app.svelte';
  import { loadProblemMessage } from '../lib/state/messages';

  interface Props {
    store: AppStore;
    /** Starts the YNAB login again; `null` when this build has no OAuth client ID. */
    connect: (() => void) | null;
  }

  let { store, connect }: Props = $props();

  const GROUPS: readonly { id: Group; label: string }[] = [
    { id: 'need', label: 'Needs' },
    { id: 'want', label: 'Wants' },
    { id: 'savings', label: 'Savings' },
  ];

  /** At 768 px and up the groups sit side by side; below, one at a time behind tabs (spec §5.10). */
  const wide = new MediaQuery('min-width: 768px');

  let selected = $state<Group>('need');
  const tabs: Partial<Record<Group, HTMLButtonElement>> = {};

  let problems = $derived(
    (['setup', 'preview'] as const).flatMap((what) => {
      const problem = store.loadProblems[what];
      return problem === null ? [] : [loadProblemMessage(what, problem)];
    }),
  );

  /** Arrow keys, Home and End move between tabs and select them (WAI-ARIA tabs pattern). */
  function onTabKey(event: KeyboardEvent, index: number): void {
    const last = GROUPS.length - 1;
    const next = {
      ArrowRight: index === last ? 0 : index + 1,
      ArrowLeft: index === 0 ? last : index - 1,
      Home: 0,
      End: last,
    }[event.key];
    const group = next === undefined ? undefined : GROUPS[next];
    if (group === undefined) return;
    event.preventDefault();
    selected = group.id;
    tabs[group.id]?.focus();
  }
</script>

<div class="workspace">
  <div class="main">
    <header class="plan-bar">
      <h2>{store.plan?.name ?? 'Plan'}</h2>
      {#if store.plans.length > 1}
        <button
          type="button"
          onclick={() => {
            store.switchPlan();
          }}
        >
          Switch plan
        </button>
      {/if}
    </header>

    {#if store.phase === 'expired'}
      <div role="alert" class="banner">
        <p>Your connection to YNAB has expired. Your setup and preview are saved on this device.</p>
        <button
          type="button"
          class="primary"
          disabled={connect === null}
          onclick={() => connect?.()}
        >
          Reconnect YNAB
        </button>
      </div>
    {/if}

    {#if problems.length > 0}
      <div role="alert" class="banner">
        {#each problems as text (text)}
          <p>{text}</p>
        {/each}
        <p>Your changes stay on screen but are not saved until you replace the saved data.</p>
        <button
          type="button"
          onclick={() => {
            store.replaceSavedData();
          }}
        >
          Replace saved data
        </button>
      </div>
    {/if}

    {#if store.saveFailed}
      <p role="alert" class="banner">
        Your last change could not be saved on this device. It stays on screen until you reload.
      </p>
    {/if}

    <section class="summary" aria-labelledby="summary-heading">
      <h3 id="summary-heading" class="visually-hidden">Summary</h3>
      {#if store.phase === 'loading'}
        <p role="status">Loading categories…</p>
      {:else}
        <p>{store.categories.length} categories loaded</p>
      {/if}
    </section>

    {#if !wide.current}
      <div class="tabs" role="tablist" aria-label="Groups">
        {#each GROUPS as group, index (group.id)}
          <button
            type="button"
            role="tab"
            id="tab-{group.id}"
            aria-selected={selected === group.id}
            aria-controls="panel-{group.id}"
            tabindex={selected === group.id ? 0 : -1}
            bind:this={tabs[group.id]}
            onclick={() => {
              selected = group.id;
            }}
            onkeydown={(event) => {
              onTabKey(event, index);
            }}
          >
            {group.label}
          </button>
        {/each}
      </div>
    {/if}

    <div class="groups">
      {#each GROUPS as group (group.id)}
        {#if wide.current}
          <section class="group" id="panel-{group.id}" aria-labelledby="heading-{group.id}">
            <h3 id="heading-{group.id}">{group.label}</h3>
            <p class="empty">No categories in {group.label} yet.</p>
          </section>
        {:else}
          <div
            class="group"
            id="panel-{group.id}"
            role="tabpanel"
            aria-labelledby="tab-{group.id}"
            hidden={selected !== group.id}
            tabindex="0"
          >
            <p class="empty">No categories in {group.label} yet.</p>
          </div>
        {/if}
      {/each}
    </div>
  </div>

  <section class="changes" aria-labelledby="changes-heading">
    <h3 id="changes-heading">Changes</h3>
    <p class="empty">No goal changes yet.</p>
  </section>
</div>

<style>
  .workspace,
  .main {
    display: grid;
    gap: var(--space-3);
  }

  .plan-bar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-2);
  }

  .plan-bar h2 {
    margin: 0;
  }

  /* Pinned under the top safe area on phones, so the split stays in view while scrolling. */
  .summary {
    position: sticky;
    top: env(safe-area-inset-top, 0);
    z-index: 1;
    background: var(--surface);
    border-block-end: 1px solid var(--border);
    padding-block: var(--space-2);
  }

  .tabs {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: var(--space-1);
  }

  .tabs [role='tab'][aria-selected='true'] {
    background: var(--accent);
    color: var(--on-accent);
    font-weight: 700;
  }

  .group,
  .changes {
    border: 1px solid var(--border);
    border-radius: var(--radius);
    padding: var(--space-3);
  }

  .group h3,
  .changes h3 {
    margin-block-start: 0;
  }

  .empty {
    color: var(--muted);
  }

  @media (min-width: 768px) {
    .summary {
      position: static;
    }

    .groups {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: var(--space-3);
    }
  }

  /* Desktop: the groups take the main area and the changes sit in a side panel (spec §5.10). */
  @media (min-width: 1024px) {
    .workspace {
      grid-template-columns: minmax(0, 1fr) 20rem;
      align-items: start;
    }

    .changes {
      position: sticky;
      top: var(--space-3);
    }
  }
</style>
