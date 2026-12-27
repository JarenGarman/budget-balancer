<script lang="ts">
  import { tick, untrack } from 'svelte';
  import { MediaQuery } from 'svelte/reactivity';
  import {
    categoryRows,
    currentSplit,
    isGroup,
    withCategory,
    type CategoryPatch,
    type Place,
  } from '../lib/domain/categorize';
  import { buildChangeList, toggleDone } from '../lib/domain/changes';
  import { opensByItself, startRun, type FlowItems } from '../lib/domain/flow';
  import { isChangeable } from '../lib/domain/goals';
  import { planningIncome } from '../lib/domain/income';
  import { handEdit, previewRows, shortfallMessage, suggest } from '../lib/domain/preview';
  import type { Split } from '../lib/domain/split';
  import {
    DEFAULT_ROUNDING_UNIT,
    DEFAULT_WEIGHTS,
    GROUP_LABELS,
    GROUPS,
    TAG_LABELS,
    type Group,
    type IncomeSource,
    type Milli,
  } from '../lib/domain/types';
  import { emptyPreview } from '../lib/setup/storage';
  import { formatMoney, milli } from '../lib/money';
  import type { AppStore } from '../lib/state/app.svelte';
  import Board from './Board.svelte';
  import ChangeList from './ChangeList.svelte';
  import { scrollAbove, scrollBelow } from './dock';
  import Flow from './Flow.svelte';
  import PreviewControls from './PreviewControls.svelte';
  import IncomeCalculator from './IncomeCalculator.svelte';
  import ForgetDevice from './ForgetDevice.svelte';
  import ImportPrompt from './ImportPrompt.svelte';
  import ItemButton from './ItemButton.svelte';
  import ItemPanel from './ItemPanel.svelte';
  import LeaveQuestion from './LeaveQuestion.svelte';
  import Settings from './Settings.svelte';
  import ShareSetup from './ShareSetup.svelte';
  import type { SettingsPatch } from '../lib/domain/settings';
  import SummaryBar from './SummaryBar.svelte';
  import { createTapGuard } from './tap-guard.svelte';
  import TutorialNote from './TutorialNote.svelte';
  import {
    appErrorMessage,
    leaveQuestion,
    loadProblemMessage,
    notSavedMessages,
    skippedCategoriesMessage,
    SPLIT_TOO_LARGE,
  } from '../lib/state/messages';

  interface Props {
    store: AppStore;
    /**
     * The plan is the sample (ADR 0025). It then has no controls to share the setup, because it is not a plan
     * in YNAB, or to delete the data on this device, because the sample saves none.
     */
    sample?: boolean;
  }

  let { store, sample = false }: Props = $props();

  /**
   * Below 768 px the groups show one at a time behind tabs (spec §5.10, iPhone). From 768 px
   * they sit side by side; from 1024 px the summary and changes move to a side panel (desktop).
   */
  const wide = new MediaQuery('min-width: 768px');

  let selected = $state<Group>('need');

  /**
   * A screen that is high enough to leave room for the page next to a part that stays in view. The
   * height is in rem, so large text counts too.
   */
  const HIGH_SCREEN = '(min-height: 37.5rem)';
  const high = new MediaQuery(HIGH_SCREEN);

  /** Below 1024 px the item panel is docked to the bottom of a high screen. */
  const docked = new MediaQuery(`(max-width: 1023.98px) and ${HIGH_SCREEN}`);

  /** The items that the flow goes through, or `null` while the main screen shows. */
  let flow = $state<FlowItems | null>(null);

  let notSaved = $derived(notSavedMessages(store.unsaved, store.paused));

  let summaryHeight = $state(0);
  let messageHeight = $state(0);
  /**
   * On phones the summary is pinned to the top of a high screen, but the "not saved" message takes its
   * place. On a low screen, for example at 400% zoom, a pinned summary would cover the page (WCAG 2.2
   * SC 1.4.10).
   */
  let summaryPinned = $derived(
    !wide.current && high.current && flow === null && notSaved.length === 0,
  );
  /** The height of what is pinned to the top of the screen, in pixels. */
  let pinnedHeight = $derived(
    notSaved.length > 0 ? messageHeight : summaryPinned ? summaryHeight : 0,
  );

  // `bind:this` sets these to null when the element goes away, for example when the panel closes.
  let message = $state<HTMLElement | null>(null);
  let summary = $state<HTMLElement | null>(null);
  let dock = $state<HTMLElement | null>(null);
  let sections = $state<HTMLElement | null>(null);

  /**
   * Keeps focused controls from scrolling under what is pinned to the top (WCAG 2.2 SC 2.4.11): pads
   * the page's scroll area by its height. Set through the CSSOM, which a strict CSP allows, unlike an
   * inline style attribute. The docked item panel gets no padding: the padding would also apply to the
   * panel's own controls, and each focus move there would scroll the page.
   */
  $effect(() => {
    const root = document.documentElement.style;
    root.scrollPaddingTop = pinnedHeight > 0 ? `${String(pinnedHeight)}px` : '';
    return () => {
      root.scrollPaddingTop = '';
    };
  });

  /** Where the part that is pinned to the top ends, in pixels from the top of the screen. */
  function pinnedEdge(): number {
    const pinned = notSaved.length > 0 ? message : summaryPinned ? summary : null;
    return pinned?.getBoundingClientRect().bottom ?? 0;
  }

  /**
   * Scrolls a focused control out from under the docked item panel, then out from under what is pinned
   * to the top: WebKit does not always honour `scroll-padding` (it leaves a control that is partly
   * visible where it is). The top goes last: if a control does not fit between them, its start stays
   * in view.
   */
  function uncover(target: Element): void {
    if (summaryPinned && summary?.contains(target) === true) return;
    if (docked.current && dock !== null) {
      if (dock.contains(target)) return;
      scrollAbove(target, dock);
    }
    const edge = pinnedEdge();
    if (edge > 0) scrollBelow(target, edge);
  }

  // What is pinned can change while a control has the focus: the message appears, the higher summary
  // comes back in its place or on a higher screen, or one of them grows.
  $effect(() => {
    if (pinnedHeight === 0) return;
    const focused = document.activeElement;
    // Not for a control that was pressed: see `onFocusIn`.
    if (focused?.matches(':focus-visible') !== true) return;
    untrack(() => {
      uncover(focused);
    });
  });

  /**
   * Not for a press on a button, which gets the focus before the release: a scroll at that moment
   * would move the button away from the pointer, and the press would do nothing. A text field
   * matches `:focus-visible` on a press too, and can scroll: it has the focus already.
   */
  function onFocusIn(event: FocusEvent): void {
    const { target } = event;
    if (target instanceof Element && target.matches(':focus-visible')) uncover(target);
  }
  const tabs: Partial<Record<Group, HTMLButtonElement>> = {};

  let problems = $derived(
    (['setup', 'preview'] as const).flatMap((what) => {
      const problem = store.loadProblems[what];
      return problem === null ? [] : [loadProblemMessage(what, problem)];
    }),
  );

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

  /** The Setup section (settings, sharing and the review) starts closed: it is set up once and left. */
  let setupOpen = $state(false);

  function updateSettings(patch: SettingsPatch): void {
    store.updateSetup((s) => ({ ...s, ...patch }));
  }

  function updateIncome(incomeSources: IncomeSource[]): void {
    store.updateSetup((s) => ({ ...s, incomeSources }));
  }

  /**
   * How many times the flow changed the income. The hidden calculator of the main screen is new each
   * time. If not, it would save an amount that it refused before, when the new income allows it.
   */
  let flowIncomes = $state(0);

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

  /** The items with a proposed goal that YNAB does not have yet. */
  let changedIds = $derived(
    new Set(changes.filter((c) => c.status !== 'inYnab').map((c) => c.categoryId)),
  );

  /** The item whose controls are open. */
  let selectedId = $state<string | null>(null);
  let selectedRow = $derived(
    rows.find((r) => r.id === selectedId && r.place !== 'untagged') ?? null,
  );
  let itemPanel = $state<{ focusName: () => void; canLeave: () => boolean }>();
  let flowView = $state<{ canLeave: () => boolean }>();

  // A reload or an import can take the selected item away. Forget it then, so that the panel does
  // not open by itself if the item comes back.
  $effect(() => {
    if (selectedRow === null) selectedId = null;
  });

  /** How many items a run of the flow would ask for now. */
  let unsorted = $derived({
    goals: startRun(rows, 'goals').firstPass,
    noGoals: startRun(rows, 'no-goals').firstPass,
  });
  let canReview = $derived(startRun(rows, 'review').firstPass > 0);
  const inPlace = (place: Place) => rows.filter((r) => r.place === place);

  /**
   * Read out when an item is sorted, moves or is placed: the change shows on a board, away from the
   * focus.
   */
  let announcement = $state('');

  /** Saves a change to an item, says what occurred, and opens the tab that a moved item is in. */
  function update(id: string, patch: CategoryPatch): void {
    const row = rows.find((r) => r.id === id);
    if (row === undefined) throw new RangeError(`no category ${id}`);
    store.updateSetup((s) => withCategory(s, id, patch));
    if (patch.tag !== undefined) {
      announcement = `${row.name} moved to ${TAG_LABELS[patch.tag]}.`;
      if (isGroup(patch.tag)) selected = patch.tag;
    } else if (patch.tier !== undefined) {
      announcement = `${row.name} placed in ${patch.tier}.`;
    } else if (patch.locked === true) {
      announcement = `${row.name} locked.`;
    }
  }

  /** Opens the tab of the item, so that its button can take the focus on a phone. */
  function openTabOf(id: string): void {
    const place = rows.find((r) => r.id === id)?.place;
    if (place !== undefined && isGroup(place)) selected = place;
  }

  /** Moves the focus to the item's button on its board or in the Excluded row. */
  async function focusItem(id: string): Promise<void> {
    openTabOf(id);
    await tick();
    // Not a selector with the ID in it: an ID from YNAB would need `CSS.escape` there.
    const items = sections?.querySelectorAll<HTMLElement>('[data-item]') ?? [];
    const item = [...items].find((e) => e.dataset.item === id);
    if (item === undefined) return;
    item.focus();
    uncover(item);
  }

  /**
   * Opens the item panel, with the focus on the item's name. If the panel of another item has a
   * refused amount, the first press shows that error instead (see `canLeave`).
   */
  async function select(id: string): Promise<void> {
    if (id !== selectedId && itemPanel?.canLeave() === false) return;
    selectedId = id;
    openTabOf(id);
    await tick();
    itemPanel?.focusName();
  }

  function closePanel(id: string): void {
    selectedId = null;
    void focusItem(id);
  }

  let planName = $state<HTMLElement | null>(null);
  let switchButton = $state<HTMLElement | null>(null);
  let reconnectButton = $state<HTMLElement | null>(null);
  let question = $state<{ focusStay: () => void } | null>(null);

  /** Whether the item panel or the flow can go away: see `trackRefusedAmount`. */
  const canLeave = () => itemPanel?.canLeave() !== false && flowView?.canLeave() !== false;

  /** For a focus that moves after a press: `onFocusIn` does not scroll then. */
  function uncoverFocused(): void {
    if (document.activeElement !== null) uncover(document.activeElement);
  }

  /** Leaves the plan or the page. If the store asks first, the focus moves to the question. */
  async function leave(action: () => void): Promise<void> {
    action();
    await tick();
    if (question === null) return;
    question.focusStay();
    uncoverFocused();
  }

  // What is below a question moves up when it closes. The second tap of a double tap on "Stay" could
  // then press "Replace saved data" or answer a card. After the answer to a setup file, the question
  // about a link can open in the same place, and the second tap would answer it. The class stops
  // presses and not the focus, which `inert` would.
  const answerGuard = createTapGuard();

  /** Closes the question, with the focus on the button that opened it. */
  async function stay(): Promise<void> {
    const opener = store.leaving === 'reconnect' ? reconnectButton : switchButton;
    answerGuard.start();
    store.stay();
    await tick();
    opener?.focus();
    uncoverFocused();
  }

  /**
   * Ignores presses after an answer about a shared setup. It starts the wait again when the question
   * about a link opens next: the app reads the link first, which can take most of the wait.
   */
  async function guardAnswer(answered: Promise<void>): Promise<void> {
    answerGuard.start();
    await answered;
    if (store.pendingImport !== null) answerGuard.start();
  }

  // The main screen opens where the flow was, so the second tap of a double tap would press what is
  // there now.
  const mainGuard = createTapGuard();

  /** Opens the flow in place of the main screen. The item panel closes, as with "Close". */
  function openFlow(what: FlowItems): void {
    if (itemPanel?.canLeave() === false) return;
    selectedId = null;
    flow = what;
  }

  /**
   * Opens the main screen again, with the focus on its first heading. Not on a "Sort" button: an
   * Enter key that is held down on "Finish later" would open the flow again. If a question about a
   * shared setup opens at the same time, the question takes the focus.
   */
  async function closeFlow(): Promise<void> {
    const asked = store.pendingImport;
    flow = null;
    mainGuard.start();
    await tick();
    // A question that was open before, and stays open, does not take the focus again.
    if (planName === null || store.pendingImport !== asked) return;
    planName.focus();
    uncover(planName);
  }

  /**
   * The flow opens by itself while no item is sorted (spec §5.10), at most one time for each plan
   * that opens. It never opens by itself after an item is sorted or after the user opened it.
   * `mayOpen` is a plain variable on purpose: only the effect reads it.
   */
  let mayOpen = true;
  $effect(() => {
    if (!mayOpen) return;
    if (flow !== null || rows.some((r) => r.place !== 'untagged')) {
      mayOpen = false;
    } else if (
      opensByItself(rows, {
        categoriesLoaded: store.categoriesLoaded,
        setupReadable: store.loadProblems.setup === null,
        setupWaiting: store.setupWaiting,
      })
    ) {
      // The effect then runs again, and clears `mayOpen`.
      flow = 'goals';
    }
  });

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

{#if notSaved.length > 0}
  <div role="alert" class="banner not-saved" bind:this={message} bind:offsetHeight={messageHeight}>
    {#each notSaved as text (text)}
      <p>{text}</p>
    {/each}
  </div>
{/if}

<div
  class={['workspace', { main: flow === null, 'no-presses': !answerGuard.ready }]}
  style:--pinned="{String(pinnedHeight)}px"
  onfocusin={onFocusIn}
>
  <header class="plan-bar">
    <h2 tabindex="-1" bind:this={planName}>{store.plan?.name ?? 'Plan'}</h2>
    {#if store.plans.length > 1}
      <button
        type="button"
        bind:this={switchButton}
        onclick={() => {
          if (!canLeave()) return;
          void leave(() => {
            store.switchPlan();
          });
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
          bind:this={reconnectButton}
          onclick={() => {
            void leave(() => {
              store.connect();
            });
          }}
        >
          Reconnect YNAB
        </button>
      </div>
    {/if}

    {#if store.leaving !== null}
      <!-- After "Reconnect YNAB", so that this button does not move away from the finger. -->
      <LeaveQuestion
        bind:this={question}
        question={leaveQuestion(store.leaving, store.unsaved, store.paused)}
        onconfirm={() => {
          if (canLeave()) store.confirmLeave();
        }}
        onstay={() => {
          void stay();
        }}
      />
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
            void guardAnswer(store.confirmImport());
            // The flow goes through the items of the setup that is now replaced.
            if (flow !== null) void closeFlow();
          }}
          ondismiss={() => {
            void guardAnswer(store.dismissImport());
          }}
        />
      {/key}
    {/if}

    {#if skipped !== null}
      <!-- Read out by the status line above, which stays mounted so the change is announced. -->
      <p class="banner" aria-hidden="true">{skipped}</p>
    {/if}
  </div>

  <!-- Outside the flow and the main screen, so that the last answer is still read out. -->
  <p class="visually-hidden" aria-live="polite">{announcement}</p>

  {#if flow !== null && store.setup !== null && split !== null}
    <Flow
      bind:this={flowView}
      {store}
      setup={store.setup}
      {rows}
      {split}
      {monthlyIncome}
      what={flow}
      {pinnedEdge}
      onincome={(sources: IncomeSource[]) => {
        flowIncomes += 1;
        updateIncome(sources);
      }}
      announce={(text: string) => {
        announcement = text;
      }}
      onclose={() => {
        void closeFlow();
      }}
    />
  {/if}

  <!-- Hidden and not removed while the flow shows: Income and Setup hold text that is not saved yet,
       and the reason why. -->
  <div class="sections" hidden={flow !== null} inert={!mainGuard.ready} bind:this={sections}>
    <section
      class={['summary', { pinned: summaryPinned }]}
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
        <p role="alert" class="banner">{SPLIT_TOO_LARGE}</p>
      {:else if split !== null && store.setup !== null}
        <SummaryBar
          {split}
          preview={previewSplit === 'too-large' ? undefined : previewSplit}
          shares={store.setup.shares}
          untaggedGoals={unsorted.goals}
        />
        {#if previewSplit === 'too-large'}
          <p role="alert" class="banner">
            The proposed goals are too large to add up, so the preview split cannot be shown.
          </p>
        {/if}
      {/if}
    </section>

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
          {#key flowIncomes}
            <IncomeCalculator sources={store.setup.incomeSources} onchange={updateIncome} />
          {/key}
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
            <span class="total">
              {sample ? 'settings, review all' : 'settings, sharing, review all'}
            </span>
          </button>
        </h3>
        <div id="setup-body" hidden={!setupOpen}>
          {#if canReview}
            <p>
              <button
                type="button"
                onclick={() => {
                  openFlow('review');
                }}
              >
                Review all items
              </button>
            </p>
          {/if}
          <Settings
            weights={store.setup.weights}
            shares={store.setup.shares}
            roundingUnit={store.setup.roundingUnit}
            onchange={updateSettings}
          />
          {#if !sample}
            <h4>Share with another device</h4>
            <ShareSetup
              setup={store.setup}
              canImport={store.canImport}
              onimport={(text: string) => {
                store.importFileText(text);
              }}
            />
            <h4>Your data</h4>
          {/if}
          <p><a href="/privacy.html">Privacy policy</a></p>
          <TutorialNote />
          {#if !sample}
            <ForgetDevice
              forget={() => {
                store.forgetDevice();
              }}
            />
          {/if}
        </div>
      </section>
    {/if}

    <div class="boards">
      {#if unsorted.goals + unsorted.noGoals > 0}
        <div class="sort">
          {#if unsorted.goals > 0}
            <button
              type="button"
              class="primary"
              onclick={() => {
                openFlow('goals');
              }}
            >
              Sort {unsorted.goals === 1 ? '1 item' : `${String(unsorted.goals)} items`}
            </button>
          {/if}
          {#if unsorted.noGoals > 0}
            <button
              type="button"
              onclick={() => {
                openFlow('no-goals');
              }}
            >
              Sort {unsorted.noGoals === 1 ? '1 item' : `${String(unsorted.noGoals)} items`} with no goal
            </button>
          {/if}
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

      {#snippet board(group: Group)}
        <Board
          {group}
          {rows}
          weights={store.setup?.weights ?? DEFAULT_WEIGHTS}
          {selectedId}
          {changedIds}
          onselect={(id: string) => {
            void select(id);
          }}
          onupdate={update}
        />
      {/snippet}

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
              {@render board(group)}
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
              {@render board(group)}
            </div>
          {/if}
        {/each}
      </div>

      {#if inPlace('excluded').length > 0}
        <section class="excluded" aria-labelledby="excluded-heading">
          <h3 id="excluded-heading">Excluded</h3>
          <p>Listed here, but left out of the percentages.</p>
          <ul>
            {#each inPlace('excluded') as row (row.id)}
              <li>
                <ItemButton
                  {row}
                  selected={row.id === selectedId}
                  onselect={() => {
                    void select(row.id);
                  }}
                />
              </li>
            {/each}
          </ul>
        </section>
      {/if}
    </div>

    <div class="side">
      {#if selectedRow !== null}
        {const row = $derived(selectedRow)}
        <div class={['item-panel', { docked: docked.current }]} bind:this={dock}>
          <!-- Keyed, so that no typed text and no open "Move to…" goes over to the next item. -->
          {#key row.id}
            <ItemPanel
              bind:this={itemPanel}
              {row}
              preview={{
                proposal: Object.hasOwn(store.preview.proposed, row.id)
                  ? store.preview.proposed[row.id]
                  : undefined,
                unit,
                onchange: (value: Milli) => {
                  editPreview(row.id, value);
                },
              }}
              onupdate={(patch: CategoryPatch) => {
                update(row.id, patch);
              }}
              onclose={() => {
                closePanel(row.id);
              }}
            />
          {/key}
        </div>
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
        <ChangeList
          {changes}
          ontoggle={onToggle}
          onedit={(id: string) => {
            void select(id);
          }}
        />
      </section>
    </div>
  </div>
</div>

<style>
  /* Pinned under the top safe area, over the boards and the docked controls. */
  .not-saved {
    position: sticky;
    top: env(safe-area-inset-top, 0);
    z-index: 2;
    margin-block-end: var(--space-3);
  }

  .not-saved p {
    margin: 0;
  }

  .not-saved p + p {
    margin-block-start: var(--space-2);
  }

  /* Phone order: plan, banners, pinned summary, income, setup, sort buttons, tabs, group,
     excluded, changes, docked item panel. The flow shows in place of all after the banners. */
  .workspace {
    display: grid;
    gap: var(--space-3);
  }

  .no-presses {
    pointer-events: none;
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

  .summary {
    /* Panel colour, not the page's: the group labels' colours reach 4.5:1 only on panels. */
    background: var(--surface);
    /* The stronger border shows where the pinned summary ends and the page scrolls under it. */
    border-block-end: 1px solid var(--border);
    padding-block: var(--space-2);
  }

  /* Under the top safe area, so the split stays in view while scrolling. */
  .pinned {
    position: sticky;
    top: env(safe-area-inset-top, 0);
    z-index: 1;
  }

  .sort {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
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
  .item-panel,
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

  .excluded ul {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-1);
    list-style: none;
    margin: 0;
    padding: 0;
  }

  .excluded li {
    max-inline-size: 100%;
  }

  /* No boxes of their own below 1024 px, so that the docked panel can come last and stay in view for
     the whole page. */
  .sections:not([hidden]),
  .boards,
  .side {
    display: contents;
  }

  /* Edge to edge at the bottom of the screen. It comes last, so it covers nothing at the end of the
     page. It takes at most half of the screen, and leaves 8rem below what is pinned to the top: room
     for an item with a long name, which the panel must not cover (WCAG 2.2 SC 2.4.11). */
  .docked {
    position: sticky;
    inset-block-end: 0;
    z-index: 1;
    order: 1;
    max-block-size: min(50dvh, 100dvh - env(safe-area-inset-top, 0px) - var(--pinned) - 8rem);
    overflow-y: auto;
    margin-inline: calc(-1 * max(var(--space-3), env(safe-area-inset-left)))
      calc(-1 * max(var(--space-3), env(safe-area-inset-right)));
    padding-block: var(--space-2) max(var(--space-2), env(safe-area-inset-bottom));
    border-color: var(--border);
    border-inline: 0;
    border-block-end: 0;
    border-radius: 0;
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
    /* The boards go next to the end of the summary and to the changes. The summary ends in row 5,
       which has no other item of its own. The first four rows cannot grow past their content. Thus
       a tall summary makes only row 5 taller, with no gap between the sections next to it. */
    .main {
      grid-template-columns: minmax(0, 1fr) 20rem;
      grid-template-rows: repeat(4, minmax(min-content, 0)) auto 1fr;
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

    .boards {
      grid-area: 5 / 1 / 7 / 2;
    }

    .summary {
      grid-area: 1 / 2 / 6 / 3;
      background: var(--surface);
      border: 1px solid var(--surface-raised);
      border-radius: var(--radius);
      padding: var(--space-3);
    }

    .side {
      grid-area: 6 / 2 / 7 / 3;
    }

    .boards,
    .side {
      display: grid;
      gap: var(--space-3);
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
