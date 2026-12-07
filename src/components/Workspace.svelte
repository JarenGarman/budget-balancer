<script lang="ts">
  import { tick } from 'svelte';
  import { MediaQuery } from 'svelte/reactivity';
  import {
    categoryRows,
    currentSplit,
    withCategory,
    type CategoryPatch,
    type Place,
  } from '../lib/domain/categorize';
  import { buildChangeList, DEFAULT_ROUNDING_UNIT, relist } from '../lib/domain/changes';
  import { planningIncome } from '../lib/domain/income';
  import { handEdit, previewRows, shortfallMessage, suggest } from '../lib/domain/preview';
  import type { Split } from '../lib/domain/split';
  import type { Group, IncomeSource, Milli } from '../lib/domain/types';
  import { emptyPreview, type Preview } from '../lib/setup/storage';
  import { formatMoney } from '../lib/money';
  import type { AppStore } from '../lib/state/app.svelte';
  import ChangeList from './ChangeList.svelte';
  import GroupPanel from './GroupPanel.svelte';
  import PreviewControls from './PreviewControls.svelte';
  import IncomeCalculator from './IncomeCalculator.svelte';
  import SummaryBar from './SummaryBar.svelte';
  import UntaggedList from './UntaggedList.svelte';
  import { appErrorMessage, loadProblemMessage, unsavedMessage } from '../lib/state/messages';

  interface Props {
    store: AppStore;
  }

  let { store }: Props = $props();

  const GROUPS: readonly { id: Group; label: string }[] = [
    { id: 'need', label: 'Needs' },
    { id: 'want', label: 'Wants' },
    { id: 'savings', label: 'Savings' },
  ];

  /**
   * Below 768 px the groups show one at a time behind tabs (spec §5.10, iPhone). From 768 px
   * they sit side by side; from 1024 px the summary and changes move to a side panel (desktop).
   */
  const wide = new MediaQuery('min-width: 768px');

  let selected = $state<Group>('need');

  /**
   * On phones the summary is pinned to the top, so keep focused controls from scrolling under it
   * (WCAG 2.2 SC 2.4.11): pad the page's scroll area by the summary's height. Set through the
   * CSSOM, which a strict CSP allows, unlike inline style attributes.
   */
  let summaryHeight = $state(0);
  let summary = $state<HTMLElement>();
  $effect(() => {
    const root = document.documentElement.style;
    root.scrollPaddingTop = wide.current ? '' : `${String(summaryHeight)}px`;
    return () => {
      root.scrollPaddingTop = '';
    };
  });

  /** Gap kept between the pinned summary and a control scrolled out from under it. */
  const FOCUS_GAP = 8;

  /**
   * WebKit does not always honour `scroll-padding-top` when it scrolls a focused control into
   * view (a control that is partly visible is left where it is), so scroll it out from under the
   * pinned summary here too.
   */
  function onFocusIn(event: FocusEvent): void {
    if (wide.current || summary === undefined || !(event.target instanceof Element)) return;
    if (summary.contains(event.target)) return;
    const pinned = summary.getBoundingClientRect();
    const top = event.target.getBoundingClientRect().top;
    if (top < pinned.bottom) window.scrollBy(0, top - pinned.bottom - FOCUS_GAP);
  }
  const tabs: Partial<Record<Group, HTMLButtonElement>> = {};

  let problems = $derived(
    (['setup', 'preview'] as const).flatMap((what) => {
      const problem = store.loadProblems[what];
      return problem === null ? [] : [loadProblemMessage(what, problem)];
    }),
  );

  let unsaved = $derived(unsavedMessage(store.unsaved));

  // Read only inside the `store.setup !== null` block below.
  let monthlyIncome = $derived(planningIncome(store.setup?.incomeSources ?? []).monthly);

  /**
   * The Income section starts open when a plan opens with no income yet, so the "Enter your
   * income" notice has somewhere to point; after that it stays as the user leaves it. Reset each
   * time a different plan opens (not derived, so adding the first source does not close it
   * mid-edit). `incomeOpenFor` is a plain variable on purpose: only the effect reads it, and it
   * must not re-run the effect.
   */
  let incomeOpen = $state(false);
  let incomeOpenFor: string | null = null;
  $effect(() => {
    if (store.setup === null || incomeOpenFor === store.setup.planId) return;
    incomeOpenFor = store.setup.planId;
    incomeOpen = store.setup.incomeSources.length === 0;
  });

  function updateIncome(incomeSources: IncomeSource[]): void {
    store.updateSetup((s) => ({ ...s, incomeSources }));
  }

  let rows = $derived(store.setup === null ? [] : categoryRows(store.categories, store.setup));
  /**
   * The current split, or `too-large` when YNAB's goal amounts total past the safe integer range
   * (YNAB bounds each amount only to a safe integer). Caught here so the plan still shows.
   */
  let split = $derived.by((): Split | 'too-large' | null => {
    if (store.setup === null) return null;
    try {
      return currentSplit(rows, store.setup);
    } catch (error) {
      if (error instanceof RangeError) return 'too-large';
      throw error;
    }
  });
  /** Proposed goals are rounded to this; Task 14 makes it a setting. */
  const unit: Milli = DEFAULT_ROUNDING_UNIT;

  let hasPreview = $derived(
    Object.keys(store.preview.amounts).length > 0 || store.preview.handEdited.length > 0,
  );
  /** The split with the preview's amounts, or `null` with no preview or when it is too large. */
  let previewSplit = $derived.by((): Split | null => {
    if (store.setup === null || split === null || split === 'too-large') return null;
    if (Object.keys(store.preview.amounts).length === 0) return null;
    try {
      return currentSplit(previewRows(rows, store.preview), store.setup);
    } catch (error) {
      if (error instanceof RangeError) return null;
      throw error;
    }
  });
  let changes = $derived(buildChangeList(store.categories, store.preview, unit));

  /** What the last preview action did, and what suggestions could not reach; not saved. */
  let previewStatus = $state('');
  let shortfalls = $state<string[]>([]);

  /** Changes the preview, keeping the change list's record of where each item started in step. */
  function changePreview(fn: (p: Preview) => Preview): void {
    store.updatePreview((p) => relist(p, fn(p), store.categories, unit));
  }

  function applySuggestions(): void {
    const setup = store.setup;
    if (setup === null) return;
    let result: ReturnType<typeof suggest>;
    try {
      result = suggest(rows, setup, store.preview, unit);
    } catch (error) {
      // Goal amounts past the safe integer range; the summary already says so.
      if (!(error instanceof RangeError)) throw error;
      previewStatus = 'Suggestions could not be worked out for these goals.';
      shortfalls = [];
      return;
    }
    changePreview(() => result.preview);
    previewStatus = 'Suggestions applied.';
    shortfalls = result.shortfalls.map((s) => shortfallMessage(s, setup.shares[s.group]));
  }

  function resetPreview(): void {
    changePreview(emptyPreview);
    previewStatus = 'Preview reset.';
    shortfalls = [];
  }

  function editPreview(id: string, value: Milli): void {
    const row = rows.find((r) => r.id === id);
    if (row === undefined) throw new RangeError(`no category ${id}`);
    changePreview((p) => handEdit(p, id, row.goal, value));
  }

  function toggleDone(id: string, done: boolean): void {
    store.updatePreview((p) => ({
      ...p,
      done: done ? [...p.done.filter((d) => d !== id), id] : p.done.filter((d) => d !== id),
    }));
  }

  let groupPreview = $derived({ amounts: store.preview.amounts, unit, onchange: editPreview });

  let untaggedGoals = $derived(
    rows.filter((r) => r.place === 'untagged' && r.goal.kind !== 'none').length,
  );
  const inPlace = (place: Place) => rows.filter((r) => r.place === place);

  const PLACE_LABELS: Record<Place, string> = {
    need: 'Needs',
    want: 'Wants',
    savings: 'Savings',
    excluded: 'Excluded',
    untagged: 'Untagged',
  };

  /**
   * Read out when a category moves. Its row is rebuilt in another list, so its controls are new
   * elements; the announcement says where it went.
   */
  let announcement = $state('');

  async function update(id: string, patch: CategoryPatch): Promise<void> {
    const row = rows.find((r) => r.id === id);
    if (row === undefined) throw new RangeError(`no category ${id}`);
    store.updateSetup((s) => withCategory(s, id, patch));
    if (patch.tag === undefined) return;
    const place: Place = patch.tag ?? 'untagged';
    announcement = `${row.name} moved to ${PLACE_LABELS[place]}.`;
    // Keep keyboard users on the select they used (a closed select's arrow keys fire `change`,
    // so they can keep choosing): open the tab the row moved to, then focus its new select.
    if (place !== 'untagged' && place !== 'excluded') selected = place;
    await tick();
    document.getElementById(`tag-${id}`)?.focus();
  }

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

<div class="workspace" onfocusin={onFocusIn}>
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

  <div class="banners">
    {#if store.phase === 'expired'}
      <div role="alert" class="banner">
        <p>Your connection to YNAB has expired. Reconnect to keep working with this plan.</p>
        <button
          type="button"
          class="primary"
          disabled={!store.canConnect}
          onclick={() => {
            store.connect();
          }}
        >
          Reconnect YNAB
        </button>
      </div>
    {/if}

    {#if store.phase === 'error' && store.error !== null}
      <div role="alert" class="banner">
        <p>{appErrorMessage(store.error)}</p>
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
        {/if}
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

    {#if unsaved !== null}
      <p role="alert" class="banner">
        {unsaved} It stays on screen, but reloading the page will lose it.
      </p>
    {/if}
  </div>

  <section
    class="summary"
    aria-labelledby="summary-heading"
    bind:this={summary}
    bind:offsetHeight={summaryHeight}
  >
    <h3 id="summary-heading" class="visually-hidden">Summary</h3>
    {#if store.phase === 'loading'}
      <p role="status">Loading categories…</p>
    {:else}
      <p class="count">{store.categories.length} categories loaded</p>
    {/if}
    {#if split === 'too-large'}
      <p role="alert" class="banner">
        These goals are too large to add up, so the split cannot be shown. Check the goal amounts in
        YNAB.
      </p>
    {:else if split !== null && store.setup !== null}
      <SummaryBar {split} preview={previewSplit} shares={store.setup.shares} {untaggedGoals} />
    {/if}
  </section>

  <p class="visually-hidden" aria-live="polite">{announcement}</p>

  {#if store.setup !== null}
    <!-- A heading that holds a disclosure button (WAI-ARIA accordion pattern), so the heading
         stays in screen readers' heading lists, which a <summary> may hide. -->
    <section class="income" aria-labelledby="income-title">
      <h3>
        <button
          type="button"
          class="disclosure"
          aria-expanded={incomeOpen}
          aria-controls="income-body"
          onclick={() => {
            incomeOpen = !incomeOpen;
          }}
        >
          <span class="marker" aria-hidden="true"></span>
          <span id="income-title">Income</span>
          <span class="total">{formatMoney(monthlyIncome)} a month</span>
        </button>
      </h3>
      <div id="income-body" hidden={!incomeOpen}>
        <IncomeCalculator sources={store.setup.incomeSources} onchange={updateIncome} />
      </div>
    </section>
  {/if}

  {#if store.categories.length > 0}
    <div class="untagged">
      <UntaggedList rows={inPlace('untagged')} onupdate={update} />
    </div>
  {/if}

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
          <GroupPanel
            label={group.label}
            rows={inPlace(group.id)}
            onupdate={update}
            preview={groupPreview}
          />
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
          <GroupPanel
            label={group.label}
            rows={inPlace(group.id)}
            onupdate={update}
            preview={groupPreview}
          />
        </div>
      {/if}
    {/each}
  </div>

  {#if inPlace('excluded').length > 0}
    <section class="excluded" aria-labelledby="excluded-heading">
      <h3 id="excluded-heading">Excluded</h3>
      <p>Listed here, but left out of the percentages.</p>
      <GroupPanel label="Excluded" rows={inPlace('excluded')} onupdate={update} />
    </section>
  {/if}

  <section class="changes" aria-labelledby="changes-heading">
    <h3 id="changes-heading">Changes</h3>
    {#if store.setup !== null}
      <PreviewControls
        canSuggest={monthlyIncome > 0 && split !== 'too-large'}
        {hasPreview}
        status={previewStatus}
        messages={shortfalls}
        onapply={applySuggestions}
        onreset={resetPreview}
      />
    {/if}
    <ChangeList {changes} ontoggle={toggleDone} />
  </section>
</div>

<style>
  /* Phone order: plan, banners, pinned summary, income, untagged, tabs, group, excluded,
     changes. */
  .workspace {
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

  .banners {
    display: grid;
    gap: var(--space-2);
  }

  .banners:empty {
    display: none;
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
  .excluded,
  .income,
  .changes {
    border: 1px solid var(--border);
    border-radius: var(--radius);
    padding: var(--space-3);
  }

  .group h3,
  .excluded h3,
  .changes h3 {
    margin-block-start: 0;
  }

  .income h3 {
    margin: 0;
  }

  .disclosure {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: var(--space-2);
    inline-size: 100%;
    border: 0;
    padding-inline: 0;
    font-weight: inherit;
    text-align: start;
  }

  .disclosure .total {
    font-size: 1rem;
    font-weight: 400;
  }

  /* The open or closed state in shape as well as in aria-expanded: ▸ closed, ▾ open. */
  .disclosure .marker::before {
    content: '▸';
  }

  .disclosure[aria-expanded='true'] .marker::before {
    content: '▾';
  }

  #income-body {
    margin-block-start: var(--space-3);
  }

  .count {
    color: var(--muted);
  }

  .count {
    margin-block-start: 0;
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

  /* Desktop: groups in the main column; summary and changes in a side panel (spec §5.10). */
  @media (min-width: 1024px) {
    .workspace {
      grid-template-columns: minmax(0, 1fr) 20rem;
      grid-template-rows: auto auto auto auto auto 1fr;
      align-content: start;
      align-items: start;
    }

    .plan-bar {
      grid-area: 1 / 1;
    }

    .banners {
      grid-area: 2 / 1;
    }

    .income {
      grid-area: 3 / 1;
    }

    .untagged {
      grid-area: 4 / 1;
    }

    .groups {
      grid-area: 5 / 1;
    }

    .excluded {
      grid-area: 6 / 1;
    }

    /* Spanning the Income and Untagged rows too, so a tall summary never stretches the plan bar. */
    .summary {
      grid-area: 1 / 2 / 5 / 3;
      border: 1px solid var(--border);
      border-radius: var(--radius);
      padding: var(--space-3);
    }

    .changes {
      grid-area: 5 / 2 / 7 / 3;
    }
  }
</style>
