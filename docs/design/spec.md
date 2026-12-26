# Budget Balancer 50/30/20: Design

Status: approved · 2026-12-05

## 1. Intent

A personal web app that reads a household's YNAB plan (read-only) and shows how the
**goals (targets)** on its categories split across **Needs / Wants / Savings**, compared
with the 50/30/20 rule. The user previews goal changes inside the tool, gets weighted
suggestions that move each group toward its share, and leaves with a checklist of goal
changes to make by hand in YNAB.

Users: the owner and their spouse, on their own phones (iPhone 17 Pro Max, iPhone 17)
and on desktop. They set it up together once and keep the setup mostly fixed.

The question it answers: "If YNAB fully funded every goal, would our plan follow
50/30/20 — and what is the gentlest set of goal changes that gets us closer?"
It deliberately ignores what is assigned this month.

## 2. Goals, non-goals, anti-goals

**Goals**

- Connect to YNAB with a token that YNAB itself restricts to read-only.
- Tag each category Need, Want, Savings or Excluded.
- Calculate a monthly "planning income" from paychecks, with the household's exceptions.
- Show the current goal split against 50/30/20.
- Preview goal edits; suggest changes ranked by tier, never touching locked goals.
- Produce a change list in YNAB's own terms (amount and cadence), ticked off by hand.
- Work fully on iPhone and fully on desktop; meet WCAG 2.2 AA.
- Share the setup to the second phone by link or file.

**Non-goals**

- Writing anything to YNAB.
- A backend, accounts, or live sync between devices.
- Spending/transaction analysis, history or trends.
- Employer retirement match.
- An order inside a tier, or one answer for a full YNAB category group.
- Drag and drop (ADR 0019).
- Support for users outside this household.

**Anti-goals (a failure even if it works)**

- Any code path that could modify YNAB data.
- Financial data reaching any host other than YNAB (no analytics, no third-party
  scripts, fonts or CDNs).
- A suggestion that changes a locked goal or pushes a goal below its minimum.
- A category with a goal that silently drops out of the math, or that no screen shows.
- One tap or one key press that answers for two items.

## 3. Constraints (verified against YNAB API spec v1.95.0, 2026-12-05)

- **Auth:** OAuth _implicit grant_ with `scope=read-only`. YNAB returns 403 on any write
  with such a token. Tokens last 2 hours; the user re-connects after that. Personal
  access tokens are not used: they cannot be limited to read-only.
- **OAuth app:** registered once by the owner in YNAB developer settings. Redirect URIs:
  the production URL and the local dev URL. A new OAuth app is in YNAB's "restricted
  mode" until reviewed, limited to 25 access tokens for users other than the owner. Each
  2-hour reconnect uses one, so the second user may reach the limit (see ADR 0002). The client ID is public
  in an implicit grant but is still supplied by build-time env var (`.env.example`).
- **CORS:** supported, so the browser calls `https://api.ynab.com` directly.
- **Rate limit:** 200 requests/hour/token. One fetch of all categories per plan load;
  no polling.
- **Money:** integer milliunits (1000 = 1 currency unit). All math in integer
  milliunits; convert only for display. In code, amounts have the branded type `Milli`
  (ADR 0015).
- **Endpoints used (GET only):** list plans, and list categories of a plan (gives goal
  fields and this month's `budgeted`). The API now names budgets "plans".
- **Stack (approved):** TypeScript strict, Svelte 5, Vite, Vitest, Playwright (WebKit at
  iPhone 17 and 17 Pro Max viewports, plus desktop), pnpm, ESLint `strictTypeChecked`,
  Prettier. Plain `fetch` + a validation library at the API boundary instead of the YNAB
  SDK. Runtime dependencies to approve in the plan: Svelte, a validation library
  (Valibot or Zod).
- **Hosting:** static site on Cloudflare Workers static assets (chosen over Pages after
  checking current docs; see ADR 0008) at a subdomain of the owner's Cloudflare-managed
  domain. Deploys need the owner's go-ahead. The HTML pages have `Cache-Control: no-transform`, so that
  Cloudflare adds no script to them (ADR 0027).
- **Engineering standards:** the owner's global rules apply, with the essentials in `CLAUDE.md` (TDD, 80% line
  coverage, CI in GitHub Actions with weekly dependency scans, ADRs, Conventional
  Commits).

## 4. Approaches considered

UI layer (all share TypeScript + Vite + plain `fetch`):

| Option                   | Trade-off                                                                                                              |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------------- |
| **A. Svelte 5 — chosen** | Small phone bundle; built-in reactivity makes "edit one goal, everything recalculates" little code. Smaller ecosystem. |
| B. React                 | Largest ecosystem; more boilerplate and a heavier bundle for a few screens.                                            |
| C. Plain TypeScript      | No UI dependency; the live preview would need a hand-built reactive layer.                                             |

Ranking method for suggestions:

| Option                       | Trade-off                                                                                                |
| ---------------------------- | -------------------------------------------------------------------------------------------------------- |
| **Tiers S/A/B/C/D — chosen** | Maps straight to weights, honest ties, one tap per goal.                                                 |
| Tiers with +/-               | 15 levels of false precision.                                                                            |
| Head-to-head (Beli-style)    | Exact order but ~50 comparisons for 15 goals, and order still needs an arbitrary rule to become weights. |

Spreading changes: **weighted spread** (every unlocked goal moves by weight) — chosen —
over bottom-up (cut lowest first to its floor).

Setup sync without a backend: **share link + setup file** — chosen — over storing tags in
YNAB category notes (more manual, and the income setup would still need a file).

Sorting and ranking: **a flow of cards, and tier boards that the flow and the main screen
share** — chosen — over a flow in front of long rows (two different screens edit the same
settings) and boards with drag and drop (they also need controls without a drag). See ADR 0019 and
ADR 0020. The next card opens by itself. Section 4 of the
[sort-and-rank design](2026-12-23-sort-and-rank-design.md) gives the evidence for that.

## 5. Design

### 5.1 Connecting

1. "Connect YNAB" redirects to YNAB's authorize URL (implicit grant, read-only scope,
   random `state` checked on return).
2. On return, read the token from the URL fragment, then remove it from the URL with
   `history.replaceState`.
3. Keep the token in memory and `sessionStorage` only (never `localStorage`). Track its
   expiry; on expiry or 401, show "Reconnect" without losing preview state.
4. Plan picker if the user has more than one plan; remember the last used plan (its ID in
   `localStorage`) and open it directly on the next connect or page load if it still exists.

**Sample plan** (ADR 0025): "Try a sample plan", below "Connect YNAB", opens an invented household with no
item sorted. It needs no YNAB account and no client ID.

- The plan is part of the app. The app sends no request for it and uses no token.
- The sample is in memory only. It does not read or change the saved setup, the saved preview or the token.
  A reload or "Leave sample" ends it, and its answers are lost.
- "Leave sample" opens the Connect screen, and the focus moves to its heading.
- The app counts the date of a goal in the sample from the current month in UTC. Thus the number of months left
  is always the same, and the amounts of the tutorial are always correct.
- The goals of the sample do not change. Thus no change shows "Done in YNAB" there (§5.8).

### 5.2 Categories and tags

- Each category gets one tag: **Need, Want, Savings, Excluded**, or is **Untagged**.
- The screens for sorting and ranking call a category an **item**. An item is **sorted** if it has a
  tag. Messages about data from YNAB, or about a setup, keep the word "category".
- Tags, tiers, locks and minimums are stored per plan, keyed by category ID (renames are
  safe).
- Hidden and deleted categories are ignored. _(Builder's call: the "Credit Card
  Payments" group and the internal "Inflow: Ready to Assign" category are skipped.)_ A
  group is never skipped for its `internal` flag: YNAB sets it on ordinary groups. A
  category is skipped when the category itself is marked `internal`.
- A category YNAB sends malformed is left out of the totals, and a notice names it and
  the field that failed, so no goal drops silently. Its settings are kept, including when a
  setup is imported. The rest of the plan still loads. A malformed response outside the categories
  still fails the load.
- Untagged categories that have a goal appear in an **Untagged** slice of the summary (with
  their count, even when they total $0), highlighted until tagged. They never disappear from
  the math.
- Excluded categories (for example the summer-pay smoothing fund) are listed but left
  out of the percentages.
- The user tags untagged categories on sort cards, one at a time. "Move to…" in the item panel
  changes the tag of a tagged category (both in §5.10). It offers the other groups and Excluded, but
  not Untagged.

### 5.3 Goal → monthly amount

Every goal is converted to a **monthly equivalent** in milliunits:

| YNAB goal                                                                | Monthly equivalent                                                                                                                                                                                                                               |
| ------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| NEED / MF / DEBT, monthly every N months (`goal_cadence` 1, frequency N) | target ÷ N                                                                                                                                                                                                                                       |
| Weekly every N weeks (cadence 2)                                         | target × 52 ÷ 12 ÷ N                                                                                                                                                                                                                             |
| Yearly every N years (cadence 13)                                        | target ÷ 12 ÷ N                                                                                                                                                                                                                                  |
| Every 2–11 months (cadence 3–12)                                         | target ÷ (cadence − 1)                                                                                                                                                                                                                           |
| Every 2 years (cadence 14)                                               | target ÷ 24                                                                                                                                                                                                                                      |
| TBD, or NEED with a target date and no repeat                            | (`goal_target` − funded before this month) ÷ `goal_months_to_budget`, never below 0, where funded before this month = `goal_overall_funded` − this month's `budgeted`, never below 0 — this month's requirement, independent of what is assigned |
| TB (balance, no date)                                                    | no natural monthly rate: counts as $0, with a flag, until the user enters a planning monthly amount                                                                                                                                              |
| No goal                                                                  | $0, listed                                                                                                                                                                                                                                       |

- Snoozed goals count normally. The sort card and the item panel (§5.10) show a "Snoozed" badge;
  the boards do not.
- A goal whose data cannot be read (no target amount, a negative target, a TBD with no date,
  or a dated goal with no months left) is treated like a TB goal and flagged with the reason.
  It is never given a guessed amount.
- Rounding happens only at display and in the change list.

### 5.4 Income calculator

- **Income sources:** each has a name, net amount per paycheck, and paychecks per year
  (default 26; any value allowed, for example a school-year salary).
- **Summer-pay smoothing set-aside:** amount per paycheck on a source; **subtracted**
  from income (that money is spent later as income).
- **Pre-paycheck retirement contributions:** amount per paycheck on a source; **added**
  to income and counted as a **locked Savings row** in the split.
- Monthly planning income = Σ over sources of (net − set-aside + retirement) × paychecks
  ÷ 12.
- Planning income is the 100% for the split. The summary also shows the unplanned
  remainder (income − all goals except Excluded ones; Untagged goals count, so they
  never drop out of the math), or the overcommitment.
- The calculator is in the Income section of the main screen, and is a step of the flow (§5.10) if the
  planning income is 0. Each valid edit is saved at once. The user can skip the step.
- If the user changes the income in the flow, the Income section drops an amount that it refused before.
  If it did not, it could save that amount later, when the new income allows it.

### 5.5 Split and targets

- Target shares default to 50/30/20 and are editable: whole percentages that must total 100%.
- For each group: current monthly total, % of planning income, target amount, and the
  gap. Each bar goes from 0 to 100%, and a mark on it shows the target. The mark is hidden from screen
  readers, because the text gives them the target too, at each screen width.
- If the goals are too large to add up, a message shows in place of the split, and suggestions are
  off.
- The flow (§5.10) shows the split only on its last step. If the user could see it while they sort, it
  could push them to give answers that reach the targets.

### 5.6 Tiers, locks, minimums

- Each goal has a tier **S, A, B, C, D** (default B), a **lock** flag, and a **minimum**
  (default $0). Only goals the suggestion engine can change (repeating and dated goals) have
  them; target-balance goals and categories with no goal do not.
- Flexibility weights, editable in settings: S=1, A=2, B=4, C=8, D=16.
- Locked goals never move, whatever their tier.
- The setup can mark an item as **unranked**: the user has not chosen its tier. While the mark is
  present, the tier is B, so suggestions use B. A tier choice removes the mark. A lock does not, but
  a locked item is in the lane for locked items and not in "To rank". A category with no mark counts
  as ranked (ADR 0018).
- An item becomes unranked when its tag changes, because a tier compares it with the others of its
  group. The lock, the minimum and the planning amount stay.
- Each group shows its items on a **tier board** (ADR 0019): a lane for locked items, a lane for each
  tier, and "To rank" for unranked items. Items that suggestions cannot change are below, in "No tier
  needed". The planning amount of a target-balance goal (§5.7) is there too, with the reason that the
  goal has no monthly amount. Its field is empty until the user enters an amount, and $0 is an amount.
  A board with no item says so.
- A letter or a lock icon names each lane. The label of a tier has the colour of its group, strongest
  at S and weakest at D. The colour only supports the letter. A screen reader reads the label as text,
  "Tier S" or "Locked", before the items of the lane.
- The board says how many of the items in its lanes and in "To rank" can change. An item cannot change
  if it is locked or its tier has weight 0.
- The tier and lock buttons are in the item panel, and below the board in the flow (§5.10). A tier
  choice also removes the lock. They are plain buttons and not a radio group, where each press on an
  arrow key would move the item (ADR 0019).

### 5.7 Suggestion engine (pure function, heavily unit-tested)

Input: the goals of one group with current monthly amounts, weights, locks and minimums,
and the group's target. Output: a suggested monthly amount per goal, plus any shortfall.

- **Over target (cut):** distribute the cut over unlocked goals in proportion to
  weight. A goal that would fall below its minimum is held at its minimum, and its
  leftover is redistributed among the others (water-filling). If every goal hits its
  floor first, report the shortfall ("can't reach 50% without unlocking or lowering
  minimums").
- **Under target (boost):** same, using inverted weights (S=16 … D=1), so priority goals
  get the most. No upper cap. Only positive weights are inverted: a tier weighted 0 is
  never boosted, and the other tiers swap weights in reverse order among themselves.
- Each group is solved independently against its own target. Excluded and Untagged
  categories are not changed.
- **Only existing goals are changed.** A tagged category with no goal is never given
  one. If a group cannot reach its target, the shortfall message says so (for example
  "Savings is $180 short — add goals in YNAB to more savings categories").
- **Dated goals** (TBD, or NEED with a target date and no repeat) are in the engine.
  Their date is kept and the **target total** changes: new total = new monthly amount ×
  `goal_months_to_budget` + amount already funded before this month. Change list:
  "$1,200 by Jun 2027 → $1,000 by Jun 2027".
- **Target-balance goals with no date** (TB) are **not** in the engine. They count only
  through an optional planning amount the user enters, and never appear in the change
  list.
- Suggested monthly amounts are converted back into each goal's own cadence (a weekly
  goal stays weekly) and rounded to a whole number of the setup's rounding unit ($0.01, $1,
  $5 or $10; default $1). Rounding never takes a goal below its minimum;
  it rounds up one unit instead.
- "Apply suggestions" copies them into the preview, starting each run from the current YNAB
  goals. It is off while there is no planning income. The user can then edit any goal by
  hand; hand edits win over later suggestion runs until reset.

### 5.8 Preview and change list

- Preview edits change the goal **amount only**; goal type and cadence stay as in YNAB.
  _(Designer's call: keeps the preview a simple map from category to amount; changing
  type or cadence is done in YNAB.)_ Minimums are entered in the goal's own cadence
  (for example $40/week) and converted to monthly for the engine.
- Hand edits are typed in the goal's own terms (an amount per period, or a dated goal's
  target total) and must be a whole number of rounding units. The preview stores each proposal
  in YNAB's terms, so it does not change as a dated goal's months pass.
- The preview holds a proposed goal per category. The summary shows current vs preview side
  by side. "Reset preview" clears the whole preview.
- **Change list:** category, current goal → new goal in YNAB's terms (for example
  "$60/week → $50/week"), for categories in a group. Each item has a checkbox, which counts
  only while YNAB still has the goal the change started from. On the next connect, an item
  whose YNAB goal now matches stays in the list, marked "Done in YNAB" with no checkbox. It also
  stays when suggestions run again, unless they give it a different amount (see ADR 0006). Each
  other item has an "Edit" button, which opens the item panel (§5.10).
- On a board of the main screen, an item in the change list that YNAB does not have yet has the word
  "changed".
- The preview and change list persist locally per plan, so the user can finish applying
  changes later.

### 5.9 Setup sharing

- **Setup** = tags, tiers, unranked marks, locks, minimums, weights, target shares, rounding
  unit, income sources (not the token, not the preview).
- **Share link:** setup JSON, compressed (`CompressionStream`), base64url-encoded, in
  the URL **fragment** (never sent to the server). Opening it strips the fragment from the
  URL at once and holds the link in `sessionStorage`, so it survives connecting to YNAB
  (see ADR 0007). Once a plan's categories have loaded, the app shows a summary and asks
  "Replace this device's setup?"; either answer, or dismissing a link that cannot be read,
  forgets the link. The flow (§5.10) does not open by itself before that. A link opened
  while an earlier link's question is showing replaces it. While the device is signed out,
  or its connection has expired, the Connect screen says that a shared setup is waiting and
  will be shown after connecting. The sample plan (§5.1) does not use the link. While the sample is open,
  its header says that a shared setup is waiting.
- **Setup file:** export/import the same JSON as a `.json` file (iOS share sheet,
  AirDrop, iCloud Drive). Also serves as the backup. Importing one shows the same summary
  and question as a link. If a link opens while that question shows, the app asks about the link
  after the answer to the file. The page ignores presses for 200 ms after each answer, and for 200 ms
  after the question about the link opens, so that a double tap does not answer that question.
- The setup JSON carries a schema version and is validated on import; invalid input is
  rejected with a clear message.

### 5.10 Layout

- **iPhone:** one column; Needs/Wants/Savings tabs below 768 px; the summary bar is pinned to the
  top and shows each group's percent and gap, and a mark for the target (the text of the monthly
  totals and targets shows from 768 px wide); a focused control scrolls clear of it;
  thumb-sized controls; respects safe areas.
- **Low screens:** below 768 px wide, the summary bar is pinned only if the viewport is at least 600 px
  high. If not, it scrolls with the page. At 400% zoom, a window of 1280 × 1024 px is 320 × 256 CSS px,
  and a pinned summary would cover all of it (WCAG 2.2 SC 1.4.10 and SC 2.4.11).
- **Desktop:** three group columns side by side from 768 px; summary and change list in a side
  panel from 1024 px; full keyboard operation (tab through items and controls, type amounts).
- **"Not saved" message:** while a change is not saved (§5.11), a message is pinned to the top of the
  screen, above the plan name, in the flow and on the main screen (ADR 0022). It stays in view at each
  scroll position. On phones it takes the place of the pinned summary, which then scrolls with the page.
- The message has a text for each cause. If a save failed, it says that a reload loses the change. If the
  saved data could not be read, it says to choose "Replace saved data" at the top of the page. That text
  shows from the first change that is not saved. If "Replace saved data" fails, both texts show. The
  message goes away when the changes are saved.
- The message does not cover a control with keyboard focus, also when the message appears. The summary
  does not cover it when it comes back. The page does not scroll for a press on a button, so the message
  can cover that button. The docked controls leave room for the message and an item.
- **Question before a change is lost:** if a save failed, or if a change waits for "Replace saved data",
  "Switch plan" and "Reconnect YNAB" ask the user to confirm first. If not, the app does not ask, also if
  a field has text that the user did not save, such as new target shares. The question says if the setup,
  the preview or both are not saved. It is below the plan name and the message about the expired
  connection, in the flow and on the main screen. "Stay" keeps the plan and its changes.
- When the question opens, the focus moves to "Stay". "Stay" and Escape move the focus back to the button
  that opened the question. The page scrolls if the item panel or a pinned part covers the new focus. The
  question ignores its buttons for the first 200 ms, and ignores an Enter key that is held down. After
  "Stay" or Escape, the page ignores presses for 200 ms, because the parts below move up. The question
  goes away when all changes are saved.
- **Sample plan:** while the sample (§5.1) is open, a bar below the name of the app shows "Sample plan" and
  the button "Leave sample" on each screen. Setup then has no "Share with another device" and no "Delete my
  data on this device".
- **Tutorial:** on the Connect screen and in Setup, a text below "Privacy policy" says "New here? A
  step-by-step tutorial is available in the GitHub repo." It links to the tutorial of the user guide
  (ADR 0024) and to the repo.
- **Links:** while a change is not saved, the links in Setup and in the footer open in a new tab,
  so that the change stays (ADR 0023). When all changes are saved, they open in the same tab. They also do so in
  the plan picker, because the user agreed to lose the changes there. While the sample plan is open, the links
  always open in a new tab, because its answers are in memory only.
- In the app, all links ignore presses for 200 ms after each press, also those in the footer (ADR 0026). A
  press can make the page shorter, and a link can then move under the finger. Thus the second tap of a double
  tap does not open it. A press that starts in that time starts the 200 ms again. The keyboard still opens the
  links. A link under a mouse pointer loses its hover look for that time.
- **The flow** goes from the first card to the split, in place of the main screen (ADR 0020). Its steps
  are the sort cards, a board for each group, the income and the result. The plan name and the other
  messages stay above the step.
- Each step shows its position: "Item 6 of 17", "Decide later: 1 of 2", "Needs, board 1 of 3",
  "Income" or "Result". The number of boards counts each group that has an item with a goal, also if
  the flow does not show its board. A card also has a progress bar.
- The flow opens by itself if the categories have loaded, an item has a goal and no item is sorted. It
  then goes through the items with a goal. It opens by itself at most one time each time that a plan
  opens. It stays closed if the saved setup could not be read, and while a shared setup waits for an
  answer.
- The user can also open the flow. The main screen has the button "Sort 12 items" for the untagged items
  with a goal, and "Sort 5 items with no goal" for the others. Each button shows only if it has items.
  "Review all items", in Setup, goes through each item with a goal again, and through each board that has
  one.
- "Back" opens the step before, and erases nothing. It is not on the first step. "Finish later" opens
  the main screen from each step. The flow does not save its position: after a reload, the main screen
  opens, or the first card if no item is sorted. The main screen keeps text that the user did not save,
  with its error. The flow closes if the user accepts a shared setup.
- The browser's Back does the same as "Back" (ADR 0021). One card is one step, and one board is one
  step. On the first step, the browser's Back leaves the app. The browser's Forward opens the next step
  again, until the user gives an answer. The browser's Back goes back at most 40 steps, and then leaves
  the app. "Back" goes back to the first step. When the flow closes, and after a reload, the app goes back
  over the steps in the browser's history. The next browser Back then leaves the app at once.
- A share link that opens during the flow adds one entry to the browser's history. The step stays, and
  the next Back shows it one more time. This also occurs if YNAB no longer sends any earlier item.
- **Sort cards:** there is one card for each item, in the order that YNAB sends. A card shows the YNAB
  group, the name, the goal and the "Snoozed" badge. It shows a monthly amount only if the item has one
  and its goal is not a monthly goal.
- The answers are Need, Want, Savings and Excluded, each with a short explanation. An answer saves the
  tag at once and opens the next card. "Decide later" saves nothing and puts the item at the end, one
  time. If the user chooses it again for the same item, the item stays untagged.
- "Back" shows the saved answer of a card, with a wider border and the text "Your answer". The answer
  that an item already has changes neither its tier nor its lock. An item that YNAB no longer sends is
  skipped. If no item of the run is left, the main screen opens.
- **Rank step:** the flow shows the board of a group (§5.6) if it has an unranked item, or a balance goal
  with no planning amount. The controls below the board are for the selected item: the tier and lock
  buttons and "Move to…". They have only "Move to…" for an item that suggestions cannot change. The
  first unranked item is selected when the board opens, and a placement or a move selects the next
  one. The user can also select an item and place it again. "Next" always works, and the step says how
  many items are not ranked.
- The controls are docked to the bottom of the screen if the viewport is at least 600 px high, and take
  at most half of it. An item with keyboard focus scrolls clear of them.
- When the user selects or moves an item on the board, the focus moves to the name in the controls.
  After a placement, it stays on the button for the next item. When the last item is ranked, it moves
  to the text "All ranked".
- **Income step:** the calculator of §5.4. The flow shows it only if the planning income is 0.
- **Result step:** the split, or "Add income" if there is no income. Below it is a list of what is not
  finished, and each line has a button. For each group, the list has the unranked items and the balance
  goals with no planning amount. Then it has the items not sorted, and the items with no goal. A balance
  goal with no planning amount counts as $0 in the split. An amount of $0 that the user entered is an
  answer, so the list does not have that goal. "Open main screen" closes the flow.
- When a step opens, the focus moves to its heading, and the page scrolls so that the position and
  "Back" are in view. If the "not saved" message shows, they are below it. A live region says each
  answer, placement and move, and says when YNAB no longer has the items. When the flow closes, the
  focus moves to the plan name, or to a question about a shared setup (§5.9) that opens at that time.
- Each step ignores its buttons for the first 200 ms, but not "Back" and "Finish later". A tier board
  does so again after each press that changes its controls: a selected item, a placement, a move and a
  cancelled move. The places of "Move to…" do so when they open, also in the item panel. A card and a
  tier button ignore an Enter key that is held down. Thus a double tap acts on one item only. The
  buttons do not change their look for that time. The main screen also ignores input for the first
  200 ms after the flow closes.
- An amount that a step refuses does not go away without a message. If the press that leaves the step is
  what shows the error, the step stays open. The next press drops the amount. "Switch plan" and the
  browser's Back do the same. If "Switch plan" asks first, "Stay" keeps the amount, and the button that
  confirms follows this rule too.
- A card moves in for 200 ms, but not with `prefers-reduced-motion: reduce`.
- **Item panel:** an item on a board, or in the Excluded row, is a button that opens the panel. The
  panel has the goal, the tier and lock buttons, "New goal", "Minimum", "Move to…" and "Close". For an
  excluded item, or one that suggestions cannot change, it has only the goal, "Move to…" and "Close".
- From 1024 px, the panel is between the summary and the change list. Below that, it is docked to the
  bottom of the screen if the viewport is at least 600 px high. If not, it is in the page, above the
  change list.
- The docked panel takes at most half of the screen, and leaves room for an item below what is pinned
  to the top: the summary or the "not saved" message. It scrolls if its controls do not fit. An item with
  keyboard focus scrolls clear of the panel and of what is pinned.
- After a move, the panel stays open, so that the user can rank the item in its new group. On a phone,
  the tab of that group opens.
- When the panel opens, and after a move, the focus moves to the item's name. "Close" moves the focus
  back to the item. A live region says each move, tier and lock.
- An amount that the panel refuses does not go away without a message. If a press on "Close" or on
  another item is what shows the error, the panel stays open. The next press drops the amount. "Switch
  plan" and its question do the same as in the flow.
- WCAG 2.2 AA: colour is never the only signal (bars carry labels and percentages),
  focus visible, 24×24 px minimum targets, works with VoiceOver. Buttons are at least 44×44 px, and no
  action needs a drag or a shortcut key. When a message gives the result of a deletion (§5.11), the
  focus moves to that message.
- **Footer:** every page (the app's screens and the privacy policy) ends with the same
  static footer (ADR 0010): the privacy policy link and YNAB's required attribution, word for
  word, after the content in normal flow, so it never covers the pinned summary or the desktop
  side panel. The attribution text is required by YNAB's API Terms ("Attribution &
  Intellectual Property"). In UI text, YNAB's plan is a "plan", never a "budget", as YNAB's
  OAuth app review form asks and as YNAB itself renamed budgets to plans. No YNAB logo or
  artwork is used; the Terms allow the "Works with YNAB" image, but it needs the owner's
  approval and must be self-hosted for the CSP.

### 5.11 Storage and privacy

- `localStorage`: setup (§5.9) and preview per plan, and the ID of the last used plan.
  `sessionStorage`: token, OAuth login state, and a share link waiting for a plan to open.
  Nothing else.
- The sample plan (§5.1) saves nothing in either storage. Its setup and preview are in memory only.
- If the browser does not save a change, the change stays on screen. A message says that a reload loses
  it, and stays in view (§5.10).
- "Switch plan" and "Reconnect YNAB" drop a change that is not saved, because the app then reads the saved
  data again. They do this only after the user confirms (§5.10). A reload of the page does not ask.
- Except in the plan picker, a link does not drop a change that is not saved, because the link then opens in
  a new tab (§5.10). The new tab does not get the token.
- If the saved setup or preview could not be read, the app does not save over it until the user chooses
  "Replace saved data". An import that the user confirms also replaces the setup. From the first change
  until then, the same message says that the changes are not saved.
- The tab's history: a number for each entry that the flow adds (§5.10), and no plan data (ADR 0021).
- No analytics, cookies, third-party requests or remote fonts. A strict
  Content-Security-Policy via Cloudflare headers, with `connect-src` limited to
  `api.ynab.com`.
- No financial data or tokens in logs.
- A privacy policy at `/privacy.html` (static, no script; ADR 0009), linked on the Connect
  screen before sign-in, in Setup and in the footer of every page, states what is read, where
  it is kept and for how long, that it reaches no third party, how to delete it, and a contact.
  Update it, and its "Last updated" date, whenever this section changes; a new kind of data
  needs the user's consent before it is read (YNAB OAuth requirements).
- "Delete my data on this device", on the Connect screen and in Setup, asks to confirm, then
  removes every key of the app (`bb.*`, `bb:*`) from both storages (the token's first, trying
  both even if one fails), cancels any YNAB request and signs out. The app's other open tabs
  are told over a `BroadcastChannel`, even if the deletion did not finish, and do the same. The
  Connect screen then says the data was deleted, but not in a tab that was told of a deletion that
  did not finish. If a storage fails, because the browser refuses or because of a bug, the app says
  the deletion did not finish and offers it again (ADR 0017). The numbers in the tab's history are
  not deleted.

## 6. Left to the builder

- Exact screen and component structure, styling and visual design.
- Choice between Valibot and Zod, and of Cloudflare Pages versus Workers static assets,
  after checking current docs (decided: Workers static assets, ADR 0008).
- Error-state wording, empty states, loading states.
- Project layout, ADR topics (at least: OAuth implicit grant, tier weighting, setup
  sharing).

## 7. Decided after review

- License: **MIT**, declared in `package.json` and a `LICENSE` file.
- Status: **approved by the owner, 2026-12-05.**
