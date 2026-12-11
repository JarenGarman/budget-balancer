/** Shared test data for the setup modules. Not imported by app code. */
import type { IncomeSource, Setup } from '../domain/types';
import { milli } from '../money';

/** An income source that uses every field. */
export function fullIncomeSource(): IncomeSource {
  return {
    id: 'src-1',
    name: 'Teacher salary',
    netPerPaycheck: milli(2_100_000),
    paychecksPerYear: 20,
    smoothingSetAsidePerPaycheck: milli(300_000),
    retirementPerPaycheck: milli(150_000),
  };
}

/** A setup that uses every field, for round trips. */
export function fullSetup(planId = 'plan-1'): Setup {
  return {
    version: 1,
    planId,
    categories: {
      rent: { tag: 'need', tier: 'S', locked: true, minimumPerPeriod: milli(1_500_000) },
      dining: { tag: 'want', tier: 'D', locked: false, minimumPerPeriod: milli(0) },
      roth: { tag: 'savings', tier: 'A', locked: false, minimumPerPeriod: milli(50_000) },
      summer: { tag: 'excluded', tier: 'B', locked: false, minimumPerPeriod: milli(0) },
      car: {
        tier: 'C',
        locked: false,
        minimumPerPeriod: milli(0),
        planningMonthly: milli(200_000),
      },
    },
    incomeSources: [fullIncomeSource()],
    weights: { S: 0, A: 3, B: 4, C: 8, D: 16 },
    shares: { need: 55, want: 25, savings: 20 },
    roundingUnit: 5000,
  };
}
