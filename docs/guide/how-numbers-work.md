# How the numbers work

This page explains how Budget Balancer calculates your split and its suggestions. The examples are from Sam
and Robin, the household of the [tutorial](tutorial.md).

The app asks one question: if you put the full amount in each goal, does your plan follow the 50/30/20 rule?
Thus it ignores the money that you assigned or spent this month.

## Monthly amounts

Your goals have different periods, so the app changes each one to an amount for one month.

| Goal in YNAB           | Monthly amount                                                                 | Example                            |
| ---------------------- | ------------------------------------------------------------------------------ | ---------------------------------- |
| Each month             | The amount                                                                     | Rent: $1,800                       |
| Each week              | The amount × 52 ÷ 12                                                           | Groceries: $150 × 52 ÷ 12 = $650   |
| Every few months       | The amount ÷ the number of months                                              | Car insurance: $600 ÷ 6 = $100     |
| Each year              | The amount ÷ 12                                                                | Gifts: $1,200 ÷ 12 = $100          |
| By a date              | (The target − the money that you assigned before this month) ÷ the months left | Summer vacation: $3,000 ÷ 6 = $500 |
| A balance with no date | Your planning amount, or $0 if you do not enter one                            | Emergency fund: $300               |
| No goal                | $0                                                                             |                                    |

The months left include this month. A goal that you snoozed in YNAB counts as usual. The app does not use hidden
categories or the group Credit Card Payments.

## Planning income

The planning income is the 100% of the split. For each income source, the app uses this calculation:

(net pay − summer set-aside + retirement) × paychecks per year ÷ 12

Sam gets $1,800 and Robin gets $1,200, each 24 times a year. Thus their planning income is
($1,800 + $1,200) × 24 ÷ 12 = $6,000 a month.

Two fields are for special conditions:

- **Summer set-aside** is for a person who gets no pay in the summer and saves for it from each paycheck. The
  app subtracts the amount, because you spend that money later.
- **Retirement** is for money that your employer takes from your pay before you get it. The app adds the amount
  to your income and to Savings. Suggestions never change it.

## The split

The app adds the monthly amounts of each group and divides the total by the planning income.

| Group   | Monthly total | Percent | Target       | Difference |
| ------- | ------------- | ------- | ------------ | ---------- |
| Needs   | $3,240        | 54%     | 50% ($3,000) | $240 over  |
| Wants   | $2,040        | 34%     | 30% ($1,800) | $240 over  |
| Savings | $720          | 12%     | 20% ($1,200) | $480 under |

**Unplanned** is your income minus your goals, but the app does not subtract the goals of excluded items. If the
result is below $0, the app shows **Overcommitted by** and the amount.

Some items are not in a group:

- An **untagged** item is one that you did not sort. No percentage includes it, but the app subtracts its goal
  from the unplanned amount.
- An **excluded** item is one that you keep out of the percentages. The app does not subtract its goal, so that
  money still shows as unplanned.

You can use other targets than 50/30/20:

1. Open **Setup**.
2. Change the target shares. The total must be 100%.
3. Select **Save shares**.

## Tiers

A group that is over its target needs a cut: its goals become smaller. A group that is under its target needs a
raise: its goals become larger. The tier of an item sets its part of that change. Each tier has a weight:

| Tier               | S   | A   | B   | C   | D   |
| ------------------ | --- | --- | --- | --- | --- |
| Weight for a cut   | 1   | 2   | 4   | 8   | 16  |
| Weight for a raise | 16  | 8   | 4   | 2   | 1   |

Thus a goal in S gets the smallest cut and the largest raise. An item that you did not rank counts as B.

You can change the weights in **Setup**. The app reverses them for raises. A tier with the weight 0 never
changes.

## Locks and minimums

A locked goal never changes, but it counts in the total of its group. A goal with a minimum can become smaller,
but suggestions do not take it below the minimum.

Each minimum is for the period of the goal. For example, a weekly goal has a minimum for one week. If the goal has a
date, the minimum is for one month.

## An example: the Needs of Sam and Robin

Needs is $240 a month over its target. Rent, Car payment and Car insurance are locked, so four goals can change.

1. The weights are 2 for Electric and water, 4 for Phone, 4 for Gas and 8 for Groceries. The total is 18.
2. The part of Phone is $240 × 4 ÷ 18 = $53.33. That is too much, because Phone has a minimum of $70. Thus
   Phone goes from $100 to $70, which is a cut of $30.
3. A cut of $210 remains for the other three goals. Their total weight is 14, so each unit of weight is $15.

| Item               | Weight | Cut each month | New monthly amount | New goal   |
| ------------------ | ------ | -------------- | ------------------ | ---------- |
| Electric and water | 2      | $30            | $160               | $160/month |
| Phone              | 4      | $30 (minimum)  | $70                | $70/month  |
| Gas                | 4      | $60            | $100               | $100/month |
| Groceries          | 8      | $120           | $530               | $122/week  |

The app calculates each group separately. Money does not move from one group to a different one.

## Rounding

The app changes each new amount back to the period of the goal, and then rounds it. For Groceries, $530 a month is
$122.31 a week, so the new goal is $122 a week.

Because of the rounding, a preview can be some dollars away from the target. The Needs of Sam and Robin become
$2,998.67 a month, which is $1.33 less than the target. The rounding does not take a goal below its minimum.

The app rounds to $1. To change this, open **Setup** and use **Round goals to**.

## If a group cannot reach its target

Suggestions cannot change a locked goal, a goal that you edited by hand, or a goal in a tier with the weight 0. They
also cannot take a goal below its minimum. If this stops a group before its target, a message below **Apply
suggestions** gives the amount that remains:

- If the group is over its target, unlock a goal or make a minimum smaller.
- If the group is under its target, unlock a goal or add a goal in YNAB to a category of that group.

The app never adds a goal to an item that has none. It also never changes a goal that is a balance with no date.
