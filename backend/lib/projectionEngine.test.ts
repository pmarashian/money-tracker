import { describe, it, expect } from 'vitest';
import {
  computeProjection,
  nextMondayOnOrAfter,
  schoolTransferAmount,
  schoolTransfersThrough,
  utilityAmountFromHistory,
  utilityBillingMonthKey,
  projectionToMoneySnapshot,
} from './projectionEngine';
import {
  billDates,
  lastDateBeforeNext,
  recurringToProjectionBill,
  runProjection,
} from './projectionCore';
import type { RecurringPattern } from './recurring';
import {
  DEC29_AS_OF,
  DEC29_PAYCHECK_ANCHOR,
  DEC29_PROJECTION_INPUTS,
  DEC29_RECURRING,
  DEC29_SETTINGS,
  DEC29_START_BALANCE,
  DEC29_TODAY,
} from './fixtures/dec29ProjectionFixture';

function dec29Projection() {
  return computeProjection({
    today: DEC29_TODAY,
    asOf: DEC29_AS_OF,
    startBalance: DEC29_START_BALANCE,
    settings: DEC29_SETTINGS,
    recurring: DEC29_RECURRING,
    projectionInputs: DEC29_PROJECTION_INPUTS,
    paycheckAnchorFriday: DEC29_PAYCHECK_ANCHOR,
  });
}

function flowsOn(result: ReturnType<typeof computeProjection>, date: string) {
  return result.daily.find((d) => d.date === date)?.flows ?? [];
}

describe('date-based projection rules', () => {
  it('treats a past nextDate as paid and projects only the next future cycle', () => {
    const pattern: RecurringPattern = {
      name: 'Spectrum',
      amount: 50,
      frequency: 'monthly',
      typicalDayOfMonth: 28,
      nextDate: '2026-12-28',
    };
    const bill = recurringToProjectionBill(
      { ...pattern, nextDate: undefined },
      '2026-12-29'
    );
    bill.lastDate = '2026-12-28';
    const dates = billDates(bill, '2026-12-29', '2027-02-28');
    expect(dates[0]).toBe('2027-01-28');
    expect(dates).not.toContain('2026-12-28');
  });

  it('schedules rent on the last calendar day using stored nextDate (no weekend roll)', () => {
    const pattern: RecurringPattern = {
      name: 'Rent (Zelle to Sacha)',
      amount: 3700,
      frequency: 'monthly',
      typicalDayOfMonth: 31,
      nextDate: '2026-12-31',
    };
    expect(lastDateBeforeNext('2026-12-31', 'monthly', true)).toBe('2026-11-30');
    const bill = recurringToProjectionBill(pattern, '2026-12-29');
    const dates = billDates(bill, '2026-12-29', '2027-04-01');
    expect(dates).toEqual(['2026-12-31', '2027-01-31', '2027-02-28', '2027-03-31']);
  });

  it('pins Elvia to Mondays from today forward (no owed-weeks carry)', () => {
    expect(nextMondayOnOrAfter('2026-12-29')).toBe('2027-01-04');
    const result = dec29Projection();
    const elviaDates = result.daily
      .filter((d) => d.flows.some((f) => /elvia/i.test(f.name)))
      .map((d) => d.date);
    expect(elviaDates.every((d) => new Date(`${d}T00:00:00Z`).getUTCDay() === 1)).toBe(true);
    expect(elviaDates[0]).toBe('2027-01-04');
    expect(result.owed).toEqual([]);
    // No Dec 21 / Dec 28 owed dumps on today
    const todayFlows = flowsOn(result, '2026-12-29');
    expect(todayFlows.every((f) => !/elvia/i.test(f.name))).toBe(true);
  });

  it('prices utilities from the same billing month last year', () => {
    expect(utilityBillingMonthKey('2026-12-29')).toBe('2026-12');
    expect(
      utilityAmountFromHistory(
        DEC29_PROJECTION_INPUTS.utility_history,
        'City of Clearwater (water/utilities)',
        '2026-12-29',
        500
      )
    ).toBe(619.51);
    expect(
      utilityAmountFromHistory(
        DEC29_PROJECTION_INPUTS.utility_history,
        'Duke Energy',
        '2027-01-25',
        350
      )
    ).toBe(363.63);
  });

  it('computes monthly school transfers and Monday counts', () => {
    expect(schoolTransferAmount(2027, 1)).toBe(1178);
    expect(schoolTransferAmount(2027, 2)).toBe(1178);
    expect(schoolTransferAmount(2027, 3)).toBe(1383);
    expect(schoolTransferAmount(2027, 4)).toBe(1178);
    const transfers = schoolTransfersThrough('2026-12-29', '2027-04-30');
    expect(transfers).toEqual([
      { date: '2027-01-04', amount: 1178 },
      { date: '2027-02-01', amount: 1178 },
      { date: '2027-03-01', amount: 1383 },
      { date: '2027-04-01', amount: 1178 },
    ]);
  });

  it('sets topoff deadline to the day before the first day under the floor', () => {
    // Big debit on Dec 30; bonus on Dec 31; no 2027 school transfers in-window.
    const result = runProjection({
      today: '2026-12-29',
      startBalance: 600,
      nextBonusDate: '2026-12-31',
      followingBonusDate: '2027-03-31',
      paycheckAmount: 0,
      paycheckAnchorFriday: DEC29_PAYCHECK_ANCHOR,
      bills: [
        {
          name: 'One-time hit',
          amount: 3700,
          frequency: 'monthly',
          typicalDom: 30,
          lastDate: '2026-11-30',
          isRent: false,
          nextDate: '2026-12-30',
        },
      ],
      minBalance: 500,
      topoffRoundUp: 100,
    });
    expect(result.low1Raw).toMatchObject({ date: '2026-12-30', balance: 600 - 3700 });
    // First day below $500 is Dec 30 → deadline Dec 29
    expect(result.nowBy).toBe('2026-12-29');
    expect(result.nowTopExact).toBe(3600);
    expect(result.nowTop).toBe(3600);
  });
});

describe('acceptance: Dec 29 2026 baseline (date-based)', () => {
  const result = dec29Projection();

  it('1. returns the Dec 29 projection numbers', () => {
    // Water on today from last-year December
    expect(flowsOn(result, '2026-12-29')).toEqual([
      { name: 'City of Clearwater (water/utilities)', amount: -619.51 },
    ]);
    // Rent + paycheck on Dec 31
    const dec31 = flowsOn(result, '2026-12-31');
    expect(dec31).toContainEqual({ name: 'Rent (Zelle to Sacha)', amount: -3700 });
    expect(dec31).toContainEqual({ name: 'Paycheck', amount: 2350 });
    // School transfer Jan 4 (Jan 1 holiday → next business day)
    expect(flowsOn(result, '2027-01-04')).toContainEqual({
      name: 'School transfer (Chase → Ally)',
      amount: -1178,
    });
    // Duke from last-year January
    expect(flowsOn(result, '2027-01-25')).toContainEqual({
      name: 'Duke Energy',
      amount: -363.63,
    });
    // No Elvia owed weeks
    expect(result.owed).toEqual([]);
    // Low / topoff under date-based rules with the full Dec 29 bill list
    expect(result.low_before_next_bonus).toEqual({ amount: 537.78, date: '2027-01-28' });
    expect(result.topoff_needed_now).toBe(0);
    expect(result.topoff_needed_now_exact).toBe(0);
    expect(result.topoff_needed_now_by).toBeNull();
    expect(result.status).toBe('on_track');
    expect(result.next_bonus_date).toBe('2027-01-29');
    expect(result.following_bonus_date).toBe('2027-04-23');
    expect(result.paycheck_amount).toBe(2350);
    expect(result.start_available_balance).toBe(5338.91);
  });

  it('2. Home snapshot mapping matches projection low/topoff/deadline/bills', () => {
    const snap = projectionToMoneySnapshot(result, {
      as_of: DEC29_AS_OF,
      current_available_balance: DEC29_START_BALANCE,
      projection_inputs: DEC29_PROJECTION_INPUTS,
      paycheck_anchor_friday: DEC29_PAYCHECK_ANCHOR,
    });
    expect(snap.projected_low_to_bonus).toEqual(result.low_before_next_bonus);
    expect(snap.topoff_needed_now).toBe(result.topoff_needed_now);
    expect(snap.topoff_needed_now_by).toBe(result.topoff_needed_now_by);
    expect(snap.bills).toEqual(result.bills);
    expect(snap.status).toBe(result.status);
    expect(snap.source).toBe('app-recompute');
  });

  it('3. rent appears on month-ends Dec 31 / Jan 31 / Feb 28 / Mar 31', () => {
    for (const date of ['2026-12-31', '2027-01-31', '2027-02-28', '2027-03-31']) {
      expect(flowsOn(result, date)).toContainEqual({
        name: 'Rent (Zelle to Sacha)',
        amount: -3700,
      });
    }
  });

  it('4. Elvia appears on Mondays only', () => {
    const elviaDates = result.daily
      .filter((d) => d.flows.some((f) => /elvia/i.test(f.name)))
      .map((d) => d.date);
    expect(elviaDates.length).toBeGreaterThan(0);
    for (const d of elviaDates) {
      expect(new Date(`${d}T00:00:00Z`).getUTCDay()).toBe(1);
    }
  });

  it('5. no Vivian/Washburn individual charges; school transfers match Monday counts', () => {
    const names = result.daily.flatMap((d) => d.flows.map((f) => f.name));
    expect(names.some((n) => /vivian/i.test(n))).toBe(false);
    expect(names.some((n) => /washburn/i.test(n))).toBe(false);
    expect(flowsOn(result, '2027-01-04')).toContainEqual({
      name: 'School transfer (Chase → Ally)',
      amount: -1178,
    });
    expect(flowsOn(result, '2027-02-01')).toContainEqual({
      name: 'School transfer (Chase → Ally)',
      amount: -1178,
    });
    expect(flowsOn(result, '2027-03-01')).toContainEqual({
      name: 'School transfer (Chase → Ally)',
      amount: -1383,
    });
    expect(flowsOn(result, '2027-04-01')).toContainEqual({
      name: 'School transfer (Chase → Ally)',
      amount: -1178,
    });
  });

  it('6. pending Spectrum / one-time US IAS are not double-counted in December', () => {
    const decFlows = result.daily
      .filter((d) => d.date.startsWith('2026-12'))
      .flatMap((d) => d.flows);
    expect(decFlows.some((f) => /spectrum/i.test(f.name))).toBe(false);
    expect(decFlows.some((f) => /usias|us ias/i.test(f.name) && Math.abs(f.amount) === 380)).toBe(
      false
    );
    // Monthly US IAS $50 still projects in January
    expect(flowsOn(result, '2027-01-28')).toContainEqual({
      name: 'US IAS Membership',
      amount: -50,
    });
  });

  it('7. Pilates and X ai excluded; Hiya, Unity, GitHub, cards included', () => {
    const names = result.daily.flatMap((d) => d.flows.map((f) => f.name));
    expect(names.some((n) => /pilates/i.test(n))).toBe(false);
    expect(names.some((n) => /^x\s*ai$/i.test(n) || /^xai$/i.test(n))).toBe(false);
    expect(names.some((n) => /hiya/i.test(n))).toBe(true);
    expect(names.some((n) => /unity/i.test(n))).toBe(true);
    expect(names.some((n) => /github/i.test(n))).toBe(true);
    expect(names.some((n) => /capital one/i.test(n))).toBe(true);
    expect(names.some((n) => /wells fargo/i.test(n))).toBe(true);
    expect(names.some((n) => /trump/i.test(n))).toBe(true);
    expect(names.some((n) => /discover/i.test(n))).toBe(true);
  });
});

describe('existing synthetic fixture still projects', () => {
  it('Utilities $200 DOM 15 scenario remains on_track', () => {
    const result = runProjection({
      today: '2026-10-09',
      startBalance: 3000,
      nextBonusDate: '2026-10-31',
      followingBonusDate: '2027-01-29',
      paycheckAmount: 1000,
      paycheckAnchorFriday: '2026-10-10',
      bills: [
        {
          name: 'Utilities',
          amount: 200,
          frequency: 'monthly',
          typicalDom: 15,
          lastDate: '2026-09-15',
          isRent: false,
        },
      ],
      minBalance: 500,
      topoffRoundUp: 100,
    });
    expect(result.low1Raw.balance).toBe(3800);
    expect(result.nowTop).toBe(0);
  });
});
