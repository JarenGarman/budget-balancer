# Sort and Rank: Design

> **Archived 2026-12-24.** All parts of this design are built. Do not add to this file.
> [spec.md](spec.md) describes the app. If this file differs from the spec or from ADRs 0018 to 0021,
> the spec and the ADRs are right. For example, the browser history holds the position of an entry and
> not a step number (ADR 0021).

Status: approved by the owner, 2026-12-23. The spec has the parts that are built.

This document describes a change. [spec.md](spec.md) describes the app as it is now. Each pull request
of the [plan](2026-12-23-sort-and-rank-plan.md) moves its part of this design into the spec.

Clickable mockups: [Sort and rank redesign](https://claude.ai/artifact/BHnns6rcgrG6Rsoyt5kEvg) (a
private page of the owner). If this document and the mockups differ, this document is correct.
Section 13 lists the differences.

## 1. Intent

A new user sorts each item one time, with one question on screen. The user then ranks the items of
each group on a tier board. The same boards replace the long lists on the main screen.

Today, all items and all their controls are on one page. With the 14 test items of
`tests/fixtures/categories.json`, that page is 5,929 px tall at 402 × 874 px. That is almost 7
screens, and 12 of the 14 rows have 8 controls.

## 2. Goals, non-goals, anti-goals

**Goals**

- Sort each item as a need, a want, savings or excluded. One tap answers and opens the next item.
- Go back one step from each step, with the earlier answer marked.
- Rank Needs, then Wants, then Savings on tier boards. Change the group of an item there.
- Use one board component in the flow and on the main screen.

**Non-goals**

- Order inside a tier. Suggestions use one weight for each tier (ADR 0003).
- Drag and drop.
- One answer for a full YNAB group. At about 15 goals in each group, one pass is about 45 taps.
- A change to the suggestion engine, the income calculation or the change list rules.

**Anti-goals (a failure even if it works)**

- One tap or one key press that answers for two items.
- An item with a goal that no screen shows.
- A saved setup or a share link of today that the new app cannot read, or the reverse.

## 3. Words

| Word        | Meaning                                                                     |
| ----------- | --------------------------------------------------------------------------- |
| Item        | A YNAB category. The code calls it a category.                              |
| YNAB group  | The category group in YNAB, for example "Bills".                            |
| Group       | Needs, Wants or Savings.                                                    |
| Sort        | Give an item a group, or exclude it. The code calls the result a tag.       |
| Rank        | Put an item in a tier, or lock it.                                          |
| Unranked    | The item is in a group, has no tier that the user chose, and is not locked. |
| Rankable    | The item has a repeating or a dated goal, so suggestions can change it.     |
| Review      | A run of the flow through all items with a goal, sorted or not.             |
| Main screen | The screen after setup (`Workspace.svelte`).                                |

New screens use the word "item". Messages about data from YNAB keep the word "category", for example
"14 categories loaded".

## 4. Approaches

| Approach                                              | Trade-off                                                                                                                                                                                          |
| ----------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Boards in the flow and on the main screen: chosen** | One component to learn, and one place for each setting. It replaces the most code.                                                                                                                 |
| The flow in front of today's main screen              | The smallest change. The long rows stay, and two different screens edit the same settings.                                                                                                         |
| Boards with drag and drop                             | The usual form of a tier list. [WCAG 2.5.7](https://www.w3.org/WAI/WCAG22/Understanding/dragging-movements.html) [official guidance] also requires controls without a drag, so the app needs both. |

The next item opens by itself because of this evidence:

- In a randomized study of 806 people, surveys with a Next button took about 50% longer. Data
  quality was the same. The authors recommend automatic advance with a Back button
  ([Hays et al. 2010](https://escholarship.org/uc/item/3557w1mn) [peer-reviewed]).
- A later study found that extra navigation removed much of the time saved
  ([Bakker et al. 2022](https://www.ssoar.info/ssoar/bitstream/document/77289/1/ssoar-mda-2022-1-bakker_et_al-Testing_the_Effects_of_Automated.pdf)
  [peer-reviewed]).

Confidence is medium. Both studies are about surveys, and the author of this document read search
summaries, not the full papers.

## 5. The flow

The steps are: sort, rank (one step for each group), income, result. Each answer is saved at once with
`store.updateSetup`. The position in the flow is not saved.

The app header, the plan name, the messages (reconnect, storage, import) and the footer stay on each
step. "Finish later" is on each step and opens the main screen.

### 5.1 Sort

```
Back            Item 6 of 17      Finish later
[=======--------------------------------]

Everyday
Groceries
$150/week
$650.00 a month

[ Need       You must pay it             ]
[ Want       You could live without it   ]
[ Savings    Money for later             ]
[ Excluded   Left out of the percentages ]
              Decide later
```

- The items are in the order that YNAB sends. The first pass has only items with a goal.
- The card shows the YNAB group, the name, the goal and the "Snoozed" badge. It shows the monthly
  amount only if the goal is not a monthly goal.
- An answer saves the group and opens the next item. The saved answer of an item is marked with a
  border and the text "Your answer".
- "Decide later" saves nothing and puts the item at the end, one time. The step then says "Decide
  later: 1 of 2". If the user selects it again, the item stays untagged.
- If the user gives an item the group that it already has, its tier and its lock do not change.

### 5.2 Rank

```
Back          Needs, board 1 of 3   Finish later
Which would you protect most?
S gets the smallest cut and the largest raise.
Locked items never change. 6 of 7 can change.

 lock | Rent
 S    | Insurance
 A    |
 B    |
 C    |
 D    |
 To rank (5): [Phone] Water  Car loan  Groceries  Fuel
------------------------------------------------
Phone                                  $80/month
[ S ][ A ][ B ][ C ][ D ][ lock ]
[ Move to… ]                      [ Next: Wants ]
5 not ranked. Each counts as B.
```

- The first unranked item is selected when the board opens. A tier button or the lock button places
  the selected item and selects the next unranked item.
- The user can select each item on the board and place it again. A tier button also unlocks a locked
  item.
- "Move to…" shows the other groups and Excluded. The item goes to its new group unranked. A locked
  item stays locked, and a minimum stays. The board stays open and selects the next unranked item.
- "Next" always works. Unranked items count as B for suggestions, and the board says how many.
- Items that are not rankable are in a separate part, "No tier needed". If the user selects one,
  the controls show only "Move to…". A balance goal has a "Planning
  amount" field there, with the reason that it has no monthly amount. Without that amount, Savings
  looks too low.
- "6 of 7 can change" counts the rankable items that are not locked and whose tier has a weight above 0.

The flow shows a board if it has a rankable item that is unranked, or a balance goal with no planning
amount. A review shows each board that has an item with a goal. "Board 1 of 3" counts the groups that have
an item with a goal.

### 5.3 Income

This step is `IncomeCalculator` with the heading "What is your income?". The flow shows it only if the
planning income is 0. The user can skip it.

### 5.4 Result

- The split shows here for the first time in the flow. If the user could see it while they sort, it
  could push them to give answers that reach 50/30/20.
- With no income, the step says "Add your income to see the split" and links to the income step.
- Below the split, the step lists what is not finished, each with a button: unranked items of each
  group ("Rank"), items not sorted ("Sort"), and items with no goal ("Sort").
- "Open main screen" closes the flow.

### 5.5 When the flow opens

The flow opens by itself when all of these are true. The app checks them until the flow opens or an
item is sorted. It opens the flow at most one time each time that a plan opens.

- The categories of the plan have loaded, and at least one item has a goal.
- No item is in a group or excluded.
- The saved setup was readable. If it was not, the app cannot save new answers.
- No shared setup waits for an answer. This includes a link that the app still reads.

The user can also open the flow from the main screen:

- "Sort 12 items" (primary button): the items with a goal that are not sorted.
- "Sort 5 items with no goal" (secondary button): the items with no goal that are not sorted.
- "Review all items" (in Setup): a review.

## 6. The main screen

- The split, Income, Setup and Changes stay where they are.
- Boards replace the three group lists: side by side from 768 px, one at a time behind the tabs on a
  phone. An item with a proposed goal has the word "changed" on it.
- The two "Sort" buttons replace the Untagged list. The summary keeps its Untagged line.
- Excluded items show as a row of item buttons.
- If the user selects an item, the item panel opens. It has the goal, the tier and lock buttons, "New
  goal", "Minimum", "Move to…" and "Close". The panel is at the bottom of the screen below 1024 px,
  and between the summary and Changes from 1024 px. For an excluded item, it has only the goal, "Move
  to…" and "Close".
- After "Move to…", the panel stays open so that the user can rank the item. On a phone, the tab of
  the new group opens, as it does today.
- Each entry in Changes that is not done in YNAB keeps its checkbox and gets an "Edit" button that opens
  the item panel.
- An item cannot go back to Untagged.

## 7. Data

`CategorySetup` gets one optional field, `unranked?: true`. The setup stays at version 1.

- While `unranked` is present, `tier` is `B`. The suggestion engine needs no change.
- A change of group sets `tier: 'B'` and `unranked: true`. A tier choice removes `unranked`. A lock
  leaves it.
- An item that was saved before this change has no `unranked` field, so it counts as ranked. The app
  cannot tell a B that the user chose from the default B.
- An old copy of the app drops the field and reads the item as B. This was tested with `parseSetup` on
  commit `fc5d123`. Without a `tier`, the same function rejects the setup.

There is no new storage key. The browser history holds a step number and no other data (section 8).

## 8. Back

- "Back" on the screen and the browser's Back do the same thing: they go back one step. One card is one
  step, and one board is one step. A placement on a board is not a step.
- "Back" is hidden on the first step. There, the browser's Back leaves the app, as it does today.
- When the flow closes, the app also goes back over the steps that it added to the browser history. The
  next browser Back then leaves the app at once.
- After a reload, the app shows the main screen, or the first card if no item is sorted.
- A share link that opens during the flow adds one entry to the history. The step stays, and the next
  Back shows the same step one more time.

## 9. Accessibility

The target stays WCAG 2.2 AA.

- Each action is a button. No action needs a drag or a shortcut key.
- Tiers become plain buttons with `aria-pressed`. In today's radio group, an arrow key selects a tier at
  once. With automatic advance, that would place an item on each key press.
- When a step opens, the focus moves to its heading. On a card, the heading is the item name.
- When the user selects an item, the focus moves to the item name in the controls. "Close" moves it
  back to the item.
- When the last item is ranked, the focus moves to the text "All ranked".
- A polite live region says what occurred, for example "Phone placed in B. Water selected."
- Answer and tier buttons ignore input for 200 ms after an answer, and ignore a key that is held down.
  They have `aria-disabled="true"` for that time and do not change their look.
- The letter, the lock icon with hidden text, and the position show the tier. Colour only supports
  them.
- Buttons are at least 44 px. The six buttons fit in one row at 320 px with a 4 px gap.
- The controls at the bottom are fixed only if the viewport is at least 600 px high. They never cover the
  focused control ([WCAG 2.4.11](https://www.w3.org/WAI/WCAG22/Understanding/focus-not-obscured-minimum.html)
  [official guidance]).
- Cards move for 200 ms. With `prefers-reduced-motion: reduce`, they do not move.

## 10. Tier colours

Each tier label uses the colour of its group (ADR 0013) at a different strength on `--surface`. S is
100% with `--on-accent` text. A is 30%, B 22%, C 14% and D 7%, with `--text` text. The locked row uses
`--surface-raised`.

At 30%, the lowest contrast is 5.16:1 (Savings, dark). The mockups use 38%, which gives 4.13:1 there.

## 11. Cases

| Case                                         | Behaviour                                                                                        |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| The user leaves before the end               | "Sort 12 items" on the main screen opens the first item that is not sorted.                      |
| YNAB has a new item with a goal              | The main screen shows "Sort 1 item". The item counts as Untagged until then.                     |
| A setup of today                             | Groups, tiers, locks and minimums stay. The flow does not open by itself.                        |
| A group has no item                          | The flow has no board for it. The main screen says "No items in Needs yet."                      |
| No item has a goal                           | The flow does not open by itself.                                                                |
| A shared link opens during the flow          | The question shows above the step. If the user accepts, the flow closes. If not, the step stays. |
| The YNAB connection expires                  | The user can continue. The reconnect message shows above the step.                               |
| An item disappears from YNAB during the flow | The flow skips it.                                                                               |
| The browser cannot save an answer            | The answer stays on screen. Today's message shows above the step.                                |
| The goals are too large to add up            | The result step shows today's message in place of the split.                                     |

## 12. Delivery

Each merge deploys, so each pull request leaves a complete app. The boards come before the flow because
the household uses the main screen on each visit and the flow about one time.

1. The unranked mark, with no change on screen.
2. Boards, the item panel and "Edit" on the main screen.
3. Sort cards in place of the Untagged list.
4. The guided flow: rank, income and result steps, and the first visit.
5. The browser's Back.

Many current tests use the controls of the long rows. The owner approved their replacement by tests of
the same behaviour on the boards. The plan lists each replaced test.

## 13. Decisions after the mockups

The owner made the decisions in sections 2, 4, 5 and 6. The author made these decisions after the
approval of the mockups, while reading the code. The owner approved them on 2026-12-23:

- Tiers are plain buttons, not a radio group (section 9). Arrow keys no longer change a tier.
- An item cannot go back to Untagged (section 6). The user moves it or excludes it.
- "Edit" is a separate button in Changes. In the mockup, a tap on the entry opens the item, but the entry
  already has a checkbox that a tap changes.
- After "Move to…" on the main screen, the item panel stays open. In the mockup, it closes.
- After a reload during the flow, the user continues with the "Sort" button (section 8).
- The tier colours are lighter than in the mockup (section 10).
- The bars of the split keep their 0 to 100% scale and get a mark at the target.

## 14. Left to the builder

- Exact spacing, sizes and icon drawing, with the tokens of `src/app.css`.
- Wording of labels for screen readers, where this document gives none.
