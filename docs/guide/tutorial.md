# Tutorial: from your YNAB plan to a list of changes

In this tutorial, you sort your YNAB categories into needs, wants and savings. The app then compares them
with the 50/30/20 rule: 50% for needs, 30% for wants and 20% for savings. At the end, you have a list of
changes that you can make in YNAB.

Each step shows what Sam and Robin do. They are an invented household. Do the same step with your own plan.
Your items and numbers are different from theirs.

## Before you start

- You need a YNAB plan that has targets on its categories.
- You need the amount of each paycheck, and the number of paychecks in a year.

The app has its own names for two things in YNAB:

- An **item** is a category in your plan.
- A **goal** is the target of that category.

## 1. Connect to YNAB

1. Open <https://budget.garman.one/>.
2. Select **Connect YNAB**. A page of YNAB opens.
3. Sign in to YNAB.
4. Allow the access.
5. If the app shows **Choose a plan**, select your plan.

<img src="images/connect.png" width="300" alt="The Connect screen. The button Connect YNAB is below the text that says the app never changes anything in YNAB.">

YNAB limits the number of connections to this app. If YNAB does not permit a new connection, its page tells
you, and you cannot use the app at that time.

A connection stops after 2 hours. If this occurs, connect to YNAB again. The app keeps your answers.

## 2. Sort each item

The app shows one card for each item that has a goal. On each card, select one answer:

| Answer       | Use it for                                                                              |
| ------------ | --------------------------------------------------------------------------------------- |
| **Need**     | A cost that you must pay                                                                |
| **Want**     | A cost that you could live without                                                      |
| **Savings**  | Money for later                                                                         |
| **Excluded** | Money that you do not want in the percentages, such as pay that you hold for the summer |

The next card opens by itself.

- If you are not sure, select **Decide later**. The card comes back one time, after the last card.
- To correct an answer, select **Back**.
- To stop, select **Finish later**. The app keeps your answers. To continue, select the button that starts with
  **Sort** on the main screen.

Sam and Robin have 17 cards. On card 6, they select **Need** for Groceries.

<img src="images/sort-card.png" width="300" alt="Card 6 of 17, for Groceries. It shows the goal of $150 a week, which is $650 a month, and the answers Need, Want, Savings and Excluded.">

These are all their answers. The last column is for the next step.

| Item               | Goal in YNAB        | Answer  | Tier   |
| ------------------ | ------------------- | ------- | ------ |
| Rent               | $1,800/month        | Need    | Locked |
| Electric and water | $190/month          | Need    | A      |
| Phone              | $100/month          | Need    | B      |
| Car payment        | $240/month          | Need    | Locked |
| Car insurance      | $600 every 6 months | Need    | Locked |
| Groceries          | $150/week           | Need    | C      |
| Gas                | $160/month          | Need    | B      |
| Dining out         | $560/month          | Want    | D      |
| Clothes            | $280/month          | Want    | C      |
| Concerts           | $240/month          | Want    | C      |
| Hobbies            | $300/month          | Want    | B      |
| Streaming          | $60/month           | Want    | S      |
| Gifts              | $1,200/year         | Want    | A      |
| Summer vacation    | $3,000 by Jun 2027  | Want    | A      |
| Emergency fund     | $18,000 balance     | Savings | None   |
| Roth IRA           | $250/month          | Savings | S      |
| Next car           | $170/month          | Savings | B      |

## 3. Rank the items

After the last card, a board opens for each group: first Needs, then Wants, then Savings. Your ranks tell
the app which goals to protect.

The app selects the first item. Its name and its buttons are below the board.

1. Select a tier for the item. **S** has the most protection, and **D** has the least.
2. If the goal must not change, select the lock in place of a tier.
3. Do this again for each item. The app selects the next item by itself.
4. When the app shows **All ranked**, go to the next step. On the Needs board, select **Next: Wants**.

Sam and Robin lock Rent, because they cannot change it.

<img src="images/needs-board.png" width="300" alt="The Needs board. Rent is in the lane with the lock. Below the board, Electric and water is selected, with buttons for the tiers S, A, B, C and D and for the lock.">

On the Savings board, Emergency fund is below **No tier needed**. Its goal is a balance of $18,000 with no
date, so the app cannot calculate a monthly amount. Before they select **Next: Income**, Sam and Robin enter
`300` in **Planning amount**. The app then counts $300 a month.

If you have such a goal, enter the amount that you want to save for it each month.

## 4. Enter your income

1. Select **Add income source**.
2. In **Name**, enter a name for the income.
3. In **Net pay**, enter the amount that you get in one paycheck.
4. In **Paychecks per year**, enter the number. For example, enter `26` for a paycheck every two weeks.
5. If you have more income, do these steps again.
6. Select **Show my split**.

Keep **Summer set-aside** and **Retirement** at `0` in this tutorial. [How the numbers
work](how-numbers-work.md#planning-income) tells you when to use them.

Sam gets $1,800 and Robin gets $1,200 in each paycheck, 24 times a year. Their income is $6,000 a month.

<img src="images/income.png" width="300" alt="The Income step for Sam: Net pay is $1,800 per paycheck and Paychecks per year is 24. Summer set-aside and Retirement are 0.">

## 5. See your split

The app shows how much of your income goes to each group. The mark on each bar is the target.

Sam and Robin have 54% for Needs, 34% for Wants and 12% for Savings. Needs and Wants are each $240 a month
over the target. Savings is $480 a month under it.

<img src="images/result.png" width="300" alt="The Result step: Needs 54.0%, Wants 34.0% and Savings 12.0%. The button Open main screen is below the split.">

If something remains, the list **Not finished** is below the split. Each line has a button that opens the step. The
list also shows the categories that have no goal in YNAB. You do not have to sort those.

Select **Open main screen**.

## 6. Set a minimum

Some goals can become smaller, but not smaller than a known amount. A minimum tells the app that amount.

The cheapest phone plan for Sam and Robin is $70 a month. They do these steps:

1. On the Needs board, select **Phone**.
2. In **Minimum**, enter `70`.
3. Select **Close**.

Do the same for each of your goals that has a lowest possible amount.

## 7. Apply the suggestions

**Changes** is the last section on a phone. On a computer, it is on the right.

<img src="images/before-suggestions.png" width="300" alt="The section Changes, with the button Apply suggestions and the text No goal changes yet.">

1. In **Changes**, select **Apply suggestions**.
2. At the top of the screen, look at the percentages after **Preview**.

For Sam and Robin, the preview is 50% for Needs, 30% for Wants and 20% for Savings. The app made a list of 13
changes. For example, Groceries goes from $150 to $122 a week. Rent is not in the list, because it is locked.

<img src="images/after-suggestions.png" width="300" alt="After Apply suggestions, the preview shows 50.0%, 30.0% and 20.0%. The list has 13 changes. The first is Electric and water, from $190 to $160 a month.">

Nothing is different in YNAB. The list only tells you what you can change there.

## What to do next

You now have your own list of changes. [Preview and make changes](preview-changes.md) tells you how to edit a
change, make it in YNAB and tick it off.

- To know why the app suggests an amount, read [How the numbers work](how-numbers-work.md).
- To use your answers on a second device, read [Share or back up your setup](share-setup.md).
