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
  import { buildChangeList, toggleDone } from '../lib/domain/changes';
  import { isChangeable } from '../lib/domain/goals';
  import { planningIncome } from '../lib/domain/income';
  import { handEdit, previewRows, shortfallMessage, suggest } from '../lib/domain/preview';
  import type { Split } from '../lib/domain/split';
  import {
    DEFAULT_ROUNDING_UNIT,
    GROUP_LABELS,
    GROUPS,
    type Group,
    type IncomeSource,
    type Milli,
  } from '../lib/domain/types';
  import { emptyPreview } from '../lib/setup/storage';
  import { formatMoney, milli } from '../lib/money';
  import type { AppStore } from '../lib/state/app.svelte';
  import ChangeList from './ChangeList.svelte';
  import GroupPanel from './GroupPanel.svelte';
  import PreviewControls from './PreviewControls.svelte';
  import IncomeCalculator from './IncomeCalculator.svelte';
  import ForgetDevice from './ForgetDevice.svelte';
  import ImportPrompt from './ImportPrompt.svelte';
  import Settings from './Settings.svelte';
  import ShareSetup from './ShareSetup.svelte';
  import type { SettingsPatch } from '../lib/domain/settings';
  import SummaryBar from './SummaryBar.svelte';
  import UntaggedList from './UntaggedList.svelte';
  import {
    appErrorMessage,
    loadProblemMessage,
    skippedCategoriesMessage,
    unsavedMessage,
  } from '../lib/state/messages';

  interface Props {
    store: AppStore;
  }

  let { store }: Props = $props();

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

  let skipped = $derived(skippedCategoriesMessage(store.skippedCategories));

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

  /** The Setup section (settings and sharing) starts closed: it is set up once and left. */
  let setupOpen = $state(false);

  function updateSettings(patch: SettingsPatch): void {
    store.updateSetup((s) => ({ ...s, ...patch }));
  }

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
  let unit = $derived<Milli>(milli(store.setup?.roundingUnit ?? DEFAULT_ROUNDING_UNIT));

  let hasPreview = $derived(
    Object.keys(store.preview.proposed).length > 0 || store.preview.handEdited.length > 0,
  );
  /**
   * The split with the preview's proposals: `undefined` with no proposals or no current split, and
   * `too-large` when the proposed goals total past the safe integer range.
   */
  let previewSplit = $derived.by((): Split | 'too-large' | undefined => {
    if (store.setup === null || split === null || split === 'too-large') return undefined;
    if (Object.keys(store.preview.proposed).length === 0) return undefined;
    try {
      return currentSplit(previewRows(rows, store.preview), store.setup);
    } catch (error) {
      if (error instanceof RangeError) return 'too-large';
      throw error;
    }
  });
  let changes = $derived(buildChangeList(rows, store.preview));

  /** Why Apply suggestions is off: no income (every target would be 0), or goals too large. */
  let blocked = $derived(
    split === 'too-large'
      ? ('too-large' as const)
      : monthlyIncome > 0
        ? null
        : ('no-income' as const),
  );

  /** What the last preview action did, and what suggestions could not reach; not saved. */
  let previewStatus = $state('');
  let shortfalls = $state<string[]>([]);

  /**
   * Only called while Apply is on, so the split adds up and `suggest` has nothing expected to
   * throw: anything it throws is a bug, and is left to reach the console.
   */
  function applySuggestions(): void {
    const setup = store.setup;
    if (setup === null) return;
    const result = suggest(rows, setup, store.preview, unit);
    store.updatePreview(() => result.preview);
    previewStatus = 'Suggestions applied.';
    shortfalls = result.shortfalls.map((s) => shortfallMessage(s, setup.shares[s.group]));
  }

  function resetPreview(): void {
    store.updatePreview(emptyPreview);
    previewStatus = 'Preview reset.';
    shortfalls = [];
  }

  function editPreview(id: string, value: Milli): void {
    const goal = rows.find((r) => r.id === id)?.goal;
    if (goal === undefined || !isChangeable(goal)) {
      throw new RangeError(`category ${id} has no goal to change`);
    }
    store.updatePreview((p) => handEdit(p, id, goal, value, unit));
  }

  function onToggle(id: string, done: boolean): void {
    store.updatePreview((p) => toggleDone(p, id, done));
  }

  let groupPreview = $derived({ proposed: store.preview.proposed, unit, onchange: editPreview });

  let untaggedGoals = $derived(
    rows.filter((r) => r.place === 'untagged' && r.goal.kind !== 'none').length,
  );
  const inPlace = (place: Place) => rows.filter((r) => r.place === place);

  const PLACE_LABELS: Record<Place, string> = {
    ...GROUP_LABELS,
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
    selected = group;
    tabs[group]?.focus();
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

  <!-- Always mounted (and out of the layout), so screen readers announce a new notice. -->
  <p role="status" class="visually-hidden">{skipped ?? ''}</p>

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

    {#if store.pendingImport !== null}
      <!-- Keyed, so a new question (a later link replacing an earlier one) mounts afresh and takes
           focus, as the first one did. -->
      {#key store.pendingImport}
        <ImportPrompt
          pending={store.pendingImport}
          onconfirm={() => {
            store.confirmImport();
          }}
          ondismiss={() => {
            store.dismissImport();
          }}
        />
      {/key}
    {/if}

    {#if skipped !== null}
      <!-- Read out by the status line above, which stays mounted so the change is announced. -->
      <p class="banner" aria-hidden="true">{skipped}</p>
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
      <SummaryBar
        {split}
        preview={previewSplit === 'too-large' ? undefined : previewSplit}
        shares={store.setup.shares}
        {untaggedGoals}
      />
      {#if previewSplit === 'too-large'}
        <p role="alert" class="banner">
          The proposed goals are too large to add up, so the preview split cannot be shown.
        </p>
      {/if}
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

  {#if store.setup !== null}
    <section class="setup" aria-labelledby="setup-title">
      <h3>
        <button
          type="button"
          class="disclosure"
          aria-expanded={setupOpen}
          aria-controls="setup-body"
          onclick={() => {
            setupOpen = !setupOpen;
          }}
        >
          <span class="marker" aria-hidden="true"></span>
          <span id="setup-title">Setup</span>
          <span class="total">settings and sharing</span>
        </button>
      </h3>
      <div id="setup-body" hidden={!setupOpen}>
        <Settings
          weights={store.setup.weights}
          shares={store.setup.shares}
          roundingUnit={store.setup.roundingUnit}
          onchange={updateSettings}
        />
        <h4>Share with another device</h4>
        <ShareSetup
          setup={store.setup}
          canImport={store.canImport}
          onimport={(text: string) => {
            store.importFileText(text);
          }}
        />
        <h4>Your data</h4>
        <p><a href="/privacy.html">Privacy policy</a></p>
        <ForgetDevice
          forget={() => {
            store.forgetDevice();
          }}
        />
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
      {#each GROUPS as group, index (group)}
        <button
          type="button"
          role="tab"
          id="tab-{group}"
          data-group={group}
          aria-selected={selected === group}
          aria-controls="panel-{group}"
          tabindex={selected === group ? 0 : -1}
          bind:this={tabs[group]}
          onclick={() => {
            selected = group;
          }}
          onkeydown={(event) => {
            onTabKey(event, index);
          }}
        >
          {GROUP_LABELS[group]}
        </button>
      {/each}
    </div>
  {/if}

  <div class="groups">
    {#each GROUPS as group (group)}
      {#if wide.current}
        <section
          class="group"
          id="panel-{group}"
          aria-labelledby="heading-{group}"
          data-group={group}
        >
          <h3 id="heading-{group}">{GROUP_LABELS[group]}</h3>
          <GroupPanel
            label={GROUP_LABELS[group]}
            rows={inPlace(group)}
            onupdate={update}
            preview={groupPreview}
          />
        </section>
      {:else}
        <div
          class="group"
          id="panel-{group}"
          data-group={group}
          role="tabpanel"
          aria-labelledby="tab-{group}"
          hidden={selected !== group}
          tabindex="0"
        >
          <GroupPanel
            label={GROUP_LABELS[group]}
            rows={inPlace(group)}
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
        {blocked}
        {hasPreview}
        status={previewStatus}
        messages={shortfalls}
        onapply={applySuggestions}
        onreset={resetPreview}
      />
    {/if}
    <ChangeList {changes} ontoggle={onToggle} />
  </section>
</div>

<style>
  /* Phone order: plan, banners, pinned summary, income, setup, untagged, tabs, group,
     excluded, changes. */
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
    /* Panel colour, not the page's: the group labels' colours reach 4.5:1 only on panels. */
    background: var(--surface);
    /* The stronger border shows where the pinned summary ends and the page scrolls under it. */
    border-block-end: 1px solid var(--border);
    padding-block: var(--space-2);
  }

  .tabs {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: var(--space-1);
  }

  /* Each tab is underlined in its group's colour. The selected one is filled with the accent, the
     colour of a selection, and its underline is the accent too: a group colour is only about 1.1:1
     on that fill. The border keeps its width, so the tabs do not move. */
  .tabs [role='tab'] {
    background: var(--surface);
    border-color: var(--surface-raised);
    border-block-end: 3px solid var(--group);
    font-weight: 600;
  }

  .tabs [role='tab']:hover:not([aria-selected='true']) {
    background: var(--surface-raised);
  }

  .tabs [role='tab'][aria-selected='true'] {
    background: var(--accent);
    border-block-end-color: var(--accent);
    color: var(--on-accent);
    font-weight: 700;
  }

  .group,
  .excluded,
  .income,
  .setup,
  .changes {
    background: var(--surface);
    border: 1px solid var(--surface-raised);
    border-radius: var(--radius);
    padding: var(--space-3);
  }

  .group {
    border-block-start: 4px solid var(--group);
  }

  .group h3 {
    color: var(--group);
  }

  .group h3,
  .excluded h3,
  .changes h3 {
    margin-block-start: 0;
  }

  .income h3,
  .setup h3 {
    margin: 0;
  }

  .setup h4 {
    margin-block: var(--space-3) var(--space-2);
  }

  .disclosure {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: var(--space-2);
    /* The hover fill reaches past the text on both sides, and the text stays in line with the
       panel's content. */
    inline-size: calc(100% + 2 * var(--space-2));
    margin-inline: calc(-1 * var(--space-2));
    border: 0;
    padding-inline: var(--space-2);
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

  #income-body,
  #setup-body {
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
      border-block-end-color: var(--surface-raised);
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
      grid-template-rows: auto auto auto auto auto auto 1fr;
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

    .setup {
      grid-area: 4 / 1;
    }

    .untagged {
      grid-area: 5 / 1;
    }

    .groups {
      grid-area: 6 / 1;
    }

    .excluded {
      grid-area: 7 / 1;
    }

    /* Spanning the Income, Setup and Untagged rows too, so a tall summary never stretches the
       plan bar. */
    .summary {
      grid-area: 1 / 2 / 6 / 3;
      background: var(--surface);
      border: 1px solid var(--surface-raised);
      border-radius: var(--radius);
      padding: var(--space-3);
    }

    .changes {
      grid-area: 6 / 2 / 8 / 3;
    }
  }
  /* Forced colours (Windows High Contrast) drop the Mauve fill, so the selection would look like
     the rest. Fill it with the user's own Highlight colours instead. An outline would hide the
     focus ring, which sits on the selected tab. */
  @media (forced-colors: active) {
    .tabs [role='tab'][aria-selected='true'] {
      forced-color-adjust: none;
      background: Highlight;
      border-color: Highlight;
      color: HighlightText;
    }

    .tabs [role='tab'][aria-selected='true']:focus-visible {
      outline-color: CanvasText;
    }
  }
</style>
