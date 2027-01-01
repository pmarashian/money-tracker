import type { RecurringPattern } from './recurring';
import type { MoneySnapshot, SnapshotBill } from './snapshot';
import type { UserSettings } from './settings';
import type { ProjectionInputs } from './projectionInputs';
import {
  DEFAULT_MIN_BALANCE,
  DEFAULT_TOPOFF_ROUND_UP,
  ENGINE_VERSION,
  addDaysUtc,
  billDates,
  computeFollowingBonusDate,
  countMondaysInMonth,
  formatDateOnlyUtc,
  nextBillDate,
  parseDateOnlyUtc,
  paycheckAnchorFromNextActual,
  recurringToProjectionBill,
  rollForward,
  runProjection,
  type FlowEvent,
  type ProjectionBill,
} from './projectionCore';

export const ELVIA_WEEKLY_AMOUNT = 455;
export const SCHOOL_WEEKLY_AMOUNT = 205;
export const WASHBURN_MONTHLY_AMOUNT = 358;
export const SCHOOL_TRANSFER_START = '2027-01-01';

const EXCLUDED_NAME_RE = /^(x\s*ai|xai|pilates)\b/i;
const ELVIA_NAME_RE = /elvia/i;
const VIVIAN_SCHOOL_RE = /vivian.*school|school.*vivian/i;
const WASHBURN_RE = /washburn/i;
const DUKE_RE = /duke\s*energy/i;
const WATER_RE = /clearwater|water\/utilities|city of clearwater/i;

export interface ProjectionApiResult {
  today: string;
  as_of: string;
  start_available_balance: number;
  min_balance: number;
  next_bonus_date: string;
  following_bonus_date: string;
  paycheck_amount: number;
  low_before_next_bonus: { amount: number; date: string };
  topoff_needed_now: number;
  topoff_needed_now_exact: number;
  topoff_needed_now_by: string | null;
  dip_cause: { name: string; amount: number }[];
  topoff_needed_after_bonus: number;
  low_after_topoff: { amount: number; date: string };
  status: 'on_track' | 'needs_topoff';
  /** Always empty under the date-based rules (past-dated bills are assumed paid). */
  owed: never[];
  bills: SnapshotBill[];
  daily: { date: string; balance: number; flows: FlowEvent[] }[];
  engine_version: string;
  balance_before_next_bonus: { amount: number; date: string };
  topoff_needed_after_bonus_exact: number;
  topoff_round_up: number;
}

export interface ComputeProjectionArgs {
  today: string;
  asOf: string;
  startBalance: number;
  settings: UserSettings;
  recurring: RecurringPattern[];
  projectionInputs?: ProjectionInputs;
  paycheckAnchorFriday?: string;
  minBalance?: number;
  topoffRoundUp?: number;
}

function normalizeName(name: string): string {
  return name.toLowerCase().replace(/\s+/g, ' ').trim();
}

function namesMatch(a: string, b: string): boolean {
  const na = normalizeName(a);
  const nb = normalizeName(b);
  return na === nb || na.includes(nb) || nb.includes(na);
}

function isExcludedBill(pattern: RecurringPattern): boolean {
  if (pattern.inactive || pattern.paused) return true;
  if (EXCLUDED_NAME_RE.test(pattern.name.trim())) return true;
  return false;
}

function isSchoolPlaceholder(pattern: RecurringPattern): boolean {
  const n = pattern.name;
  return VIVIAN_SCHOOL_RE.test(n) || WASHBURN_RE.test(n);
}

function isUtilityBill(pattern: RecurringPattern): 'duke' | 'water' | null {
  if (DUKE_RE.test(pattern.name)) return 'duke';
  if (WATER_RE.test(pattern.name)) return 'water';
  return null;
}

function isElviaBill(pattern: RecurringPattern): boolean {
  return ELVIA_NAME_RE.test(pattern.name);
}

/** Billing month key YYYY-MM for a charge date (charge date minus 10 days). */
export function utilityBillingMonthKey(chargeDate: string): string {
  const d = addDaysUtc(parseDateOnlyUtc(chargeDate), -10);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

/** Same month last year from utility_history. */
export function utilityAmountFromHistory(
  history: Record<string, Record<string, number>> | undefined,
  payeeName: string,
  chargeDate: string,
  fallback: number
): number {
  if (!history) return fallback;
  const billingKey = utilityBillingMonthKey(chargeDate);
  const [yStr, mStr] = billingKey.split('-');
  const lastYearKey = `${Number(yStr) - 1}-${mStr}`;

  for (const [key, months] of Object.entries(history)) {
    if (!namesMatch(key, payeeName)) continue;
    if (typeof months[lastYearKey] === 'number') return months[lastYearKey];
    if (typeof months[billingKey] === 'number') return months[billingKey];
  }
  return fallback;
}

export function schoolTransferAmount(year: number, month: number): number {
  return countMondaysInMonth(year, month) * SCHOOL_WEEKLY_AMOUNT + WASHBURN_MONTHLY_AMOUNT;
}

export function schoolTransferDate(year: number, month: number): string {
  const first = new Date(Date.UTC(year, month - 1, 1));
  return formatDateOnlyUtc(rollForward(first));
}

/** One Chase→Ally school transfer per month from Jan 2027 through end. */
export function schoolTransfersThrough(
  today: string,
  end: string
): { date: string; amount: number }[] {
  if (end < SCHOOL_TRANSFER_START) return [];
  const out: { date: string; amount: number }[] = [];
  let y = 2027;
  let m = 1;
  for (let i = 0; i < 24; i += 1) {
    const transferDate = schoolTransferDate(y, m);
    if (transferDate > end) break;
    if (transferDate >= today && transferDate >= SCHOOL_TRANSFER_START) {
      out.push({ date: transferDate, amount: schoolTransferAmount(y, m) });
    }
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
  }
  return out;
}

function findHistoryPayee(
  history: Record<string, Record<string, number>> | undefined,
  pattern: RecurringPattern
): string {
  if (!history) return pattern.name;
  for (const key of Object.keys(history)) {
    if (namesMatch(key, pattern.name)) return key;
  }
  return pattern.name;
}

/**
 * Pending / paid_this_cycle matchers.
 * Pending amounts are already in available balance — skip projecting that occurrence again.
 */
function buildSkipMatchers(inputs?: ProjectionInputs): {
  pending: { date: string; name: string; amount: number; one_time: boolean }[];
  paid: { date: string; name: string }[];
} {
  const pending = (inputs?.pending ?? []).map((p) => ({
    date: p.date,
    name: p.name,
    amount: p.amount,
    one_time: p.one_time === true,
  }));
  const paid = (inputs?.paid_this_cycle ?? []).map((p) => ({
    date: p.date,
    name: p.name,
  }));
  return { pending, paid };
}

function shouldSkipOccurrence(
  billName: string,
  date: string,
  amount: number,
  skip: ReturnType<typeof buildSkipMatchers>
): boolean {
  for (const p of skip.paid) {
    if (
      namesMatch(p.name, billName) &&
      Math.abs(parseDateOnlyUtc(p.date).getTime() - parseDateOnlyUtc(date).getTime()) <=
        5 * 86400000
    ) {
      return true;
    }
  }
  for (const p of skip.pending) {
    if (!namesMatch(p.name, billName)) continue;
    const dateDiff = Math.abs(
      parseDateOnlyUtc(p.date).getTime() - parseDateOnlyUtc(date).getTime()
    );
    if (dateDiff > 5 * 86400000) continue;
    const pendingAbs = Math.abs(p.amount);
    // One-time pending (e.g. US IAS $380) must not suppress a different recurring amount ($50).
    if (p.one_time) {
      if (Math.abs(pendingAbs - amount) < 1) return true;
      continue;
    }
    if (Math.abs(pendingAbs - amount) < 1) return true;
  }
  return false;
}

/** Next Monday on or after today (UTC date-only). */
export function nextMondayOnOrAfter(today: string): string {
  let d = parseDateOnlyUtc(today);
  while (d.getUTCDay() !== 1) {
    d = addDaysUtc(d, 1);
  }
  return formatDateOnlyUtc(d);
}

/**
 * Compute the Chase bill-coverage projection (single source of truth).
 *
 * Rules (date-based):
 * - Start from the pushed available balance.
 * - Schedule every active bill on its next/subsequent dates from today forward.
 * - A bill whose next date is already before today is assumed paid (already in the
 *   balance) and is not projected again until its next future occurrence.
 * - No owed-weeks carry-forward and no past-due grace period.
 */
export function computeProjection(args: ComputeProjectionArgs): ProjectionApiResult {
  const { today, asOf, startBalance, settings, recurring, projectionInputs } = args;

  const minBalance =
    typeof args.minBalance === 'number' && Number.isFinite(args.minBalance)
      ? args.minBalance
      : typeof settings.minBalance === 'number' && Number.isFinite(settings.minBalance)
        ? settings.minBalance
        : DEFAULT_MIN_BALANCE;
  const topoffRoundUp =
    typeof args.topoffRoundUp === 'number' && Number.isFinite(args.topoffRoundUp)
      ? args.topoffRoundUp
      : DEFAULT_TOPOFF_ROUND_UP;

  const paycheckAnchor =
    (args.paycheckAnchorFriday && args.paycheckAnchorFriday.trim()) ||
    (settings.nextPaycheckDate
      ? paycheckAnchorFromNextActual(settings.nextPaycheckDate)
      : paycheckAnchorFromNextActual(today));

  const nextBonusDate = settings.nextBonusDate;
  const followingBonusDate = computeFollowingBonusDate(nextBonusDate, paycheckAnchor);
  const horizonEnd = formatDateOnlyUtc(
    addDaysUtc(parseDateOnlyUtc(followingBonusDate), 10)
  );

  const skip = buildSkipMatchers(projectionInputs);
  const extraFlows: Record<string, FlowEvent[]> = {};
  const addExtra = (date: string, flow: FlowEvent) => {
    const list = extraFlows[date] ?? [];
    list.push(flow);
    extraFlows[date] = list;
  };

  const projectionBills: ProjectionBill[] = [];
  const schoolTransfersActive = horizonEnd >= SCHOOL_TRANSFER_START;

  for (const pattern of recurring) {
    if (isExcludedBill(pattern)) continue;

    // Individual school payments replaced by monthly Chase→Ally transfer from 2027.
    if (schoolTransfersActive && isSchoolPlaceholder(pattern)) {
      continue;
    }

    // Elvia: $455 every Monday from today forward (explicit Monday pin).
    if (isElviaBill(pattern)) {
      const nextMon = nextMondayOnOrAfter(today);
      const bill = recurringToProjectionBill(
        {
          ...pattern,
          pinWeekday: typeof pattern.pinWeekday === 'number' ? pattern.pinWeekday : 1,
          nextDate: nextMon,
          amount: pattern.amount || ELVIA_WEEKLY_AMOUNT,
        },
        today
      );
      projectionBills.push(bill);
      continue;
    }

    // Utilities: last-year same-month amounts from utility_history.
    const utilityKind = isUtilityBill(pattern);
    if (utilityKind) {
      const base = recurringToProjectionBill(pattern, today);
      const dates = billDates(base, today, horizonEnd);
      const payee = findHistoryPayee(projectionInputs?.utility_history, pattern);
      for (const date of dates) {
        // Past-dated occurrences are not returned by billDates (date-based rule).
        const amount = utilityAmountFromHistory(
          projectionInputs?.utility_history,
          payee,
          date,
          pattern.amount
        );
        if (shouldSkipOccurrence(pattern.name, date, amount, skip)) continue;
        addExtra(date, { name: pattern.name, amount: -amount });
      }
      continue;
    }

    // If nextDate is before today, advance lastDate so only future occurrences project.
    // (Past-dated bills are assumed paid — already reflected in the starting balance.)
    let effective = pattern;
    if (pattern.nextDate && pattern.nextDate < today) {
      effective = {
        ...pattern,
        nextDate: undefined,
      };
      const advanced = recurringToProjectionBill(effective, today);
      // Seed lastDate at the past nextDate so the next cycle lands after today.
      advanced.lastDate = pattern.nextDate;
      const futureDates = billDates(advanced, today, horizonEnd);
      const needsFilter = futureDates.some((d) =>
        shouldSkipOccurrence(pattern.name, d, pattern.amount, skip)
      );
      if (needsFilter || futureDates.length === 0) {
        for (const d of futureDates) {
          if (shouldSkipOccurrence(pattern.name, d, pattern.amount, skip)) continue;
          addExtra(d, { name: pattern.name, amount: -pattern.amount });
        }
        continue;
      }
      projectionBills.push(advanced);
      continue;
    }

    const bill = recurringToProjectionBill(pattern, today);
    const dates = billDates(bill, today, horizonEnd);
    const needsFilter = dates.some((d) =>
      shouldSkipOccurrence(pattern.name, d, bill.amount, skip)
    );
    if (needsFilter) {
      for (const d of dates) {
        if (shouldSkipOccurrence(pattern.name, d, bill.amount, skip)) continue;
        addExtra(d, { name: bill.name, amount: -bill.amount });
      }
      continue;
    }

    projectionBills.push(bill);
  }

  // School transfers (one per month from Jan 2027)
  if (schoolTransfersActive) {
    for (const t of schoolTransfersThrough(today, horizonEnd)) {
      addExtra(t.date, {
        name: 'School transfer (Chase → Ally)',
        amount: -t.amount,
      });
    }
  }

  const scenario = runProjection({
    today,
    startBalance,
    nextBonusDate,
    followingBonusDate,
    paycheckAmount: settings.paycheckAmount,
    paycheckAnchorFriday: paycheckAnchor,
    bills: projectionBills,
    minBalance,
    topoffRoundUp,
    extraFlows,
  });

  const low1 = scenario.low1Raw;
  const status: 'on_track' | 'needs_topoff' =
    low1.balance >= minBalance && startBalance >= minBalance ? 'on_track' : 'needs_topoff';

  const dip_cause = (low1.flows ?? [])
    .filter((f) => f.amount < 0)
    .map((f) => ({ name: f.name, amount: f.amount }));

  const billSummaries: SnapshotBill[] = [];
  for (const b of projectionBills) {
    const next = nextBillDate(b, today);
    if (!next) continue;
    billSummaries.push({
      name: b.name,
      amount: b.amount,
      frequency: b.frequency,
      next_date: next,
    });
  }
  for (const [date, flows] of Object.entries(extraFlows)) {
    for (const f of flows) {
      if (f.amount >= 0) continue;
      const existing = billSummaries.find((b) => b.name === f.name);
      if (existing) {
        if (date < existing.next_date) existing.next_date = date;
        continue;
      }
      billSummaries.push({
        name: f.name,
        amount: Math.abs(f.amount),
        frequency: 'monthly',
        next_date: date,
      });
    }
  }
  billSummaries.sort(
    (a, b) => a.next_date.localeCompare(b.next_date) || a.name.localeCompare(b.name)
  );

  const daily = scenario.w1Raw
    .filter((d) => d.date <= followingBonusDate)
    .map((d) => ({
      date: d.date,
      balance: d.balance,
      flows: d.flows,
    }));
  for (const d of scenario.w2) {
    if (d.date <= followingBonusDate) {
      daily.push({ date: d.date, balance: d.balance, flows: d.flows });
    }
  }

  return {
    today,
    as_of: asOf,
    start_available_balance: startBalance,
    min_balance: minBalance,
    next_bonus_date: nextBonusDate,
    following_bonus_date: followingBonusDate,
    paycheck_amount: settings.paycheckAmount,
    low_before_next_bonus: { amount: low1.balance, date: low1.date },
    topoff_needed_now: scenario.nowTop,
    topoff_needed_now_exact: scenario.nowTopExact,
    topoff_needed_now_by: scenario.nowBy,
    dip_cause,
    topoff_needed_after_bonus: scenario.topOff,
    low_after_topoff: { amount: scenario.low2.balance, date: scenario.low2.date },
    status,
    owed: [],
    bills: billSummaries,
    daily,
    engine_version: ENGINE_VERSION,
    balance_before_next_bonus: {
      amount: scenario.beforeBonus.balance,
      date: scenario.beforeBonus.date,
    },
    topoff_needed_after_bonus_exact: scenario.topOffExact,
    topoff_round_up: topoffRoundUp,
  };
}

/** Map engine result onto the Home snapshot shape. */
export function projectionToMoneySnapshot(
  result: ProjectionApiResult,
  baseline: Pick<MoneySnapshot, 'as_of' | 'current_available_balance'> &
    Partial<MoneySnapshot>
): MoneySnapshot {
  const carried: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(baseline)) {
    if (
      key === 'as_of' ||
      key === 'current_available_balance' ||
      key === 'next_bonus_date' ||
      key === 'following_bonus_date' ||
      key === 'projected_low_to_bonus' ||
      key === 'topoff_needed_after_bonus' ||
      key === 'low_after_topoff' ||
      key === 'status' ||
      key === 'topoff_needed_now' ||
      key === 'bills' ||
      key === 'balance_before_next_bonus' ||
      key === 'source' ||
      key === 'topoff_needed_now_exact' ||
      key === 'topoff_needed_now_by' ||
      key === 'topoff_needed_after_bonus_exact' ||
      key === 'min_balance' ||
      key === 'topoff_round_up' ||
      key === 'owed' ||
      key === 'dip_cause' ||
      key === 'daily' ||
      key === 'engine_version' ||
      key === 'low_before_next_bonus'
    ) {
      continue;
    }
    carried[key] = value;
  }

  return {
    ...carried,
    as_of: baseline.as_of,
    current_available_balance: baseline.current_available_balance,
    next_bonus_date: result.next_bonus_date,
    following_bonus_date: result.following_bonus_date,
    projected_low_to_bonus: result.low_before_next_bonus,
    topoff_needed_after_bonus: result.topoff_needed_after_bonus,
    topoff_needed_after_bonus_exact: result.topoff_needed_after_bonus_exact,
    low_after_topoff: result.low_after_topoff,
    status: result.status,
    topoff_needed_now: result.topoff_needed_now,
    topoff_needed_now_exact: result.topoff_needed_now_exact,
    topoff_needed_now_by: result.topoff_needed_now_by,
    topoff_round_up: result.topoff_round_up,
    min_balance: result.min_balance,
    balance_before_next_bonus: result.balance_before_next_bonus,
    bills: result.bills,
    owed: result.owed,
    dip_cause: result.dip_cause,
    engine_version: result.engine_version,
    source: 'app-recompute',
  } as MoneySnapshot;
}
