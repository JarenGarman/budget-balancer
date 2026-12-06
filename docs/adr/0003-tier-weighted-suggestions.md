# ADR 0003: Tier-weighted suggestions with a weighted spread

- Status: accepted
- Date: 2026-12-06

## Context

When a group (Needs, Wants or Savings) is over or under its share of planning income, the app
suggests goal changes that close the gap. It needs two things from the user: how willing they
are to change each goal, and a rule that turns that willingness into amounts. The household
has about 15 goals per group and sets this up once, on a phone.

## Decision

- **Ranking:** each goal gets a tier, S, A, B, C or D (default B). Each tier has a weight,
  editable in settings, default S=1, A=2, B=4, C=8, D=16: each tier is twice as flexible as
  the one before.
- **Spreading:** a cut is spread over every unlocked goal in proportion to its weight
  (water-filling). A goal whose share would take it below its minimum is held at its minimum,
  and what it could not give is spread again over the others, round by round. A boost uses
  the mirrored weights (S=16 … D=1), so priority goals grow most, with no upper cap. Only
  positive weights are mirrored: a tier weighted 0 stays 0 on a boost, and the other tiers
  swap weights in reverse order among themselves (with S=0, a boost uses A=16, B=8, C=4,
  D=2).
- **Shortfall:** what locks, minimums or zero weights leave unmet is returned as a shortfall,
  never forced onto a locked goal or below a minimum. A group with no movable goal returns
  its whole gap as the shortfall; nothing divides by zero.
- Amounts are integer milliunits, split with largest-remainder, so when there is no
  shortfall the suggested amounts sum exactly to the target.

## Alternatives

- **Tiers with + and − (15 levels):** false precision; nobody can tell B+ from A−.
- **Head-to-head ranking (Beli-style):** gives an exact order but takes about 50 comparisons
  for 15 goals, and an order still needs an arbitrary rule to become weights.
- **Bottom-up cuts (cut the least important goal to its floor, then the next):** simple to
  explain, but one goal takes the whole cut while near-equals are untouched. The weighted
  spread changes many goals a little, which is the "gentlest" change the spec asks for.

## Consequences

- Ties are honest: two goals in the same tier move by the same amount, to within one
  milliunit of rounding (largest-remainder gives the spare unit to the earlier goal), unless
  a minimum holds one of them back.
- When a group is off target, every unlocked goal whose tier weighs more than 0 moves, except
  a goal a cut cannot take lower (at or below its minimum) and a goal whose rounded share
  is 0. The user locks a goal, or sets its tier weight to 0, to keep it still.
- A weight of 0 means "never move this tier"; if every movable goal has weight 0, the whole
  gap is a shortfall.
