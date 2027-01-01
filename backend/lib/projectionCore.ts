import type { RecurringPattern } from './recurring';

/** Mirrors chase_projection.py constants used on the Home snapshot. */
export const DEFAULT_MIN_BALANCE = 500;
export const DEFAULT_TOPOFF_ROUND_UP = 100;
export const ENGINE_VERSION = '2.0.0';
const PAYCHECK_INTERVAL_DAYS = 14;

const HOLIDAYS = new Set([
  '2026-10-12',
  '2026-11-11',
  '2026-11-26',
  '2026-12-25',
  '2027-01-01',
  '2027-01-18',
  '2027-02-15',
  '2027-05-31',
  '2027-06-19',
  '2027-07-04',
  '2027-09-06',
  '2027-11-11',
  '2027-11-25',
  '2027-12-25',
]);

export interface ProjectionBill {
  name: string;
  amount: number;
  frequency: RecurringPattern['frequency'];
  typicalDom: number;
  lastDate: string;
  isRent: boolean;
  pinWeekday?: number;
  /** Explicit next occurrence (YYYY-MM-DD); preferred over reconstructing from lastDate alone. */
  nextDate?: string;
}

export interface FlowEvent {
  name: string;
  amount: number;
}

export interface DayProjection {
  date: string;
  balance: number;
  strict: number;
  flows: FlowEvent[];
}

export interface ProjectionScenarioResult {
  w1Raw: DayProjection[];
  /** Lowest end-of-day balance strictly before next_bonus_date. */
  low1Raw: DayProjection;
  nowTop: number;
  nowTopExact: number;
  /** Day before the first day below the floor (top-off deadline). */
  nowBy: string | null;
  w1: DayProjection[];
  balanceOnBonus: number;
  topOff: number;
  topOffExact: number;
  w2: DayProjection[];
  low2: DayProjection;
  beforeBonus: DayProjection;
}

export interface ProjectionInput {
  today: string;
  startBalance: number;
  nextBonusDate: string;
  followingBonusDate: string;
  paycheckAmount: number;
  paycheckAnchorFriday: string;
  bills: ProjectionBill[];
  minBalance: number;
  topoffRoundUp: number;
  /** Extra one-time flows keyed by date (owed Elvia weeks, AIL remainder, etc.). */
  extraFlows?: Record<string, FlowEvent[]>;
}

export function parseDateOnlyUtc(dateStr: string): Date {
  return new Date(`${dateStr}T00:00:00.000Z`);
}

export function formatDateOnlyUtc(d: Date): string {
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function addDaysUtc(d: Date, days: number): Date {
  return new Date(d.getTime() + days * 24 * 60 * 60 * 1000);
}

function addMonths(y: number, m: number, k = 1): [number, number] {
  const m2 = m - 1 + k;
  return [y + Math.floor(m2 / 12), ((m2 % 12) + 12) % 12 + 1];
}

export function lastDayOfMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

export function isBusinessDay(d: Date): boolean {
  const dow = d.getUTCDay();
  if (dow === 0 || dow === 6) return false;
  return !HOLIDAYS.has(formatDateOnlyUtc(d));
}

export function rollForward(d: Date): Date {
  let cur = new Date(d.getTime());
  while (!isBusinessDay(cur)) {
    cur = addDaysUtc(cur, 1);
  }
  return cur;
}

export function rollBack(d: Date): Date {
  let cur = new Date(d.getTime());
  while (!isBusinessDay(cur)) {
    cur = addDaysUtc(cur, -1);
  }
  return cur;
}

export function roundUpTopoff(amount: number, increment: number): number {
  if (amount <= 0 || !increment) return Math.round(Math.max(0, amount) * 100) / 100;
  return Math.ceil(Math.round(amount * 100) / 100 / increment) * increment;
}

/** Count Mondays in a calendar month (1–12). */
export function countMondaysInMonth(year: number, month: number): number {
  const last = lastDayOfMonth(year, month);
  let count = 0;
  for (let day = 1; day <= last; day += 1) {
    if (new Date(Date.UTC(year, month - 1, day)).getUTCDay() === 1) {
      count += 1;
    }
  }
  return count;
}

/** Nominal Friday anchor such that rollBack(anchor) equals the next actual payday. */
export function paycheckAnchorFromNextActual(nextActualIso: string): string {
  const actual = parseDateOnlyUtc(nextActualIso);
  let anchor = new Date(actual.getTime());
  while (anchor.getUTCDay() !== 5) {
    anchor = addDaysUtc(anchor, 1);
  }
  for (let i = 0; i < 8; i += 1) {
    if (formatDateOnlyUtc(rollBack(anchor)) === nextActualIso) {
      return formatDateOnlyUtc(anchor);
    }
    anchor = addDaysUtc(anchor, 7);
  }
  return formatDateOnlyUtc(anchor);
}

export function paydaysBetween(
  anchorFriday: string,
  start: string,
  end: string
): { actual: string; nominal: string }[] {
  const startD = parseDateOnlyUtc(start);
  const endD = parseDateOnlyUtc(end);
  const out: { actual: string; nominal: string }[] = [];
  let nominal = parseDateOnlyUtc(anchorFriday);
  // Walk the anchor back so a future Friday still yields paydays on/after start.
  const startMinusInterval = addDaysUtc(startD, -PAYCHECK_INTERVAL_DAYS);
  while (nominal >= startMinusInterval) {
    nominal = addDaysUtc(nominal, -PAYCHECK_INTERVAL_DAYS);
  }
  const endPlus = addDaysUtc(endD, PAYCHECK_INTERVAL_DAYS);
  while (nominal <= endPlus) {
    const actual = rollBack(nominal);
    if (actual >= startD && actual <= endD) {
      out.push({ actual: formatDateOnlyUtc(actual), nominal: formatDateOnlyUtc(nominal) });
    }
    nominal = addDaysUtc(nominal, PAYCHECK_INTERVAL_DAYS);
  }
  return out;
}

export function computeFollowingBonusDate(
  nextBonusDate: string,
  paycheckAnchorFriday: string
): string {
  const bonus1 = parseDateOnlyUtc(nextBonusDate);
  let y = bonus1.getUTCFullYear();
  let m = bonus1.getUTCMonth() + 1;
  [y, m] = addMonths(y, m, 3);
  const monthStart = formatDateOnlyUtc(new Date(Date.UTC(y, m - 1, 1)));
  const monthEnd = formatDateOnlyUtc(new Date(Date.UTC(y, m - 1, lastDayOfMonth(y, m))));
  const pays = paydaysBetween(paycheckAnchorFriday, monthStart, monthEnd);
  if (pays.length === 0) {
    return monthEnd;
  }
  return pays.reduce((max, p) => (p.actual > max ? p.actual : max), pays[0].actual);
}

function calendarMonthStep(frequency: ProjectionBill['frequency']): number {
  switch (frequency) {
    case 'annual':
      return 12;
    case 'semiannual':
      return 6;
    default:
      return 1;
  }
}

/** Min days after lastDate before another calendar debit counts (avoids double-hits). */
function minGapDaysForFrequency(frequency: ProjectionBill['frequency']): number {
  switch (frequency) {
    case 'annual':
      return 300;
    case 'semiannual':
      return 150;
    default:
      return 15;
  }
}

/**
 * Previous occurrence date so that stepping forward from lastDate yields nextDate.
 * Rent uses the prior calendar month-end (not nextDate − 30).
 */
export function lastDateBeforeNext(
  nextDate: string,
  frequency: RecurringPattern['frequency'],
  isRent: boolean
): string {
  const nd = parseDateOnlyUtc(nextDate);
  if (isRent || frequency === 'monthly') {
    if (isRent) {
      return formatDateOnlyUtc(new Date(Date.UTC(nd.getUTCFullYear(), nd.getUTCMonth(), 0)));
    }
    let y = nd.getUTCFullYear();
    let m = nd.getUTCMonth() + 1;
    [y, m] = addMonths(y, m, -1);
    const dom = Math.min(nd.getUTCDate(), lastDayOfMonth(y, m));
    return formatDateOnlyUtc(new Date(Date.UTC(y, m - 1, dom)));
  }
  if (frequency === 'weekly') {
    return formatDateOnlyUtc(addDaysUtc(nd, -7));
  }
  if (frequency === 'biweekly') {
    return formatDateOnlyUtc(addDaysUtc(nd, -14));
  }
  if (frequency === 'semiannual') {
    let y = nd.getUTCFullYear();
    let m = nd.getUTCMonth() + 1;
    [y, m] = addMonths(y, m, -6);
    const dom = Math.min(nd.getUTCDate(), lastDayOfMonth(y, m));
    return formatDateOnlyUtc(new Date(Date.UTC(y, m - 1, dom)));
  }
  // annual
  let y = nd.getUTCFullYear() - 1;
  const m = nd.getUTCMonth() + 1;
  const dom = Math.min(nd.getUTCDate(), lastDayOfMonth(y, m));
  return formatDateOnlyUtc(new Date(Date.UTC(y, m - 1, dom)));
}

export function billDates(bill: ProjectionBill, start: string, end: string): string[] {
  const startD = parseDateOnlyUtc(start);
  const endD = parseDateOnlyUtc(end);
  const lastD = parseDateOnlyUtc(bill.lastDate);
  const out: string[] = [];

  if (bill.frequency === 'weekly' || bill.frequency === 'biweekly') {
    const step = bill.frequency === 'biweekly' ? 14 : 7;
    if (bill.pinWeekday !== undefined) {
      let d = new Date(startD.getTime());
      while (d.getUTCDay() !== bill.pinWeekday) {
        d = addDaysUtc(d, 1);
      }
      // If an explicit nextDate is on/after start, align the pin walk to it.
      if (bill.nextDate && bill.nextDate >= start && bill.nextDate <= end) {
        const nd = parseDateOnlyUtc(bill.nextDate);
        if (nd.getUTCDay() === bill.pinWeekday && nd >= d) {
          d = nd;
        }
      }
      if (lastD >= d) {
        d = addDaysUtc(d, step);
      }
      while (d <= endD) {
        out.push(formatDateOnlyUtc(d));
        d = addDaysUtc(d, step);
      }
      return out;
    }
    let d = addDaysUtc(lastD, step);
    while (d < startD) {
      d = addDaysUtc(d, step);
    }
    while (d <= endD) {
      out.push(formatDateOnlyUtc(rollForward(d)));
      d = addDaysUtc(d, step);
    }
    return out;
  }

  // monthly / semiannual / annual: step month periods forward from lastDate.
  // lastDate is chosen (via lastDateBeforeNext) so the first step yields nextDate when set.
  const monthStep = calendarMonthStep(bill.frequency);
  const minGap = minGapDaysForFrequency(bill.frequency);
  let y = lastD.getUTCFullYear();
  let m = lastD.getUTCMonth() + 1;
  [y, m] = addMonths(y, m, monthStep);
  const iterations = Math.ceil(36 / monthStep) + 2;
  for (let i = 0; i < iterations; i += 1) {
    let occurrence: Date;
    if (bill.isRent) {
      const dom = lastDayOfMonth(y, m);
      occurrence = new Date(Date.UTC(y, m - 1, dom));
    } else {
      const dom = Math.min(bill.typicalDom, lastDayOfMonth(y, m));
      occurrence = rollForward(new Date(Date.UTC(y, m - 1, dom)));
    }
    if (occurrence > endD) break;
    const gapDays = (occurrence.getTime() - lastD.getTime()) / (24 * 60 * 60 * 1000);
    if (gapDays >= minGap && occurrence >= startD) {
      out.push(formatDateOnlyUtc(occurrence));
    }
    [y, m] = addMonths(y, m, monthStep);
  }
  return out.sort();
}

function simulate(
  startBal: number,
  first: string,
  end: string,
  bills: ProjectionBill[],
  payAmount: number,
  pays: { actual: string }[],
  extraFlows?: Record<string, FlowEvent[]>
): DayProjection[] {
  const events = new Map<string, FlowEvent[]>();
  const firstD = parseDateOnlyUtc(first);
  const endD = parseDateOnlyUtc(end);

  for (const p of pays) {
    const actualD = parseDateOnlyUtc(p.actual);
    if (actualD >= firstD && actualD <= endD) {
      const key = p.actual;
      const list = events.get(key) ?? [];
      list.push({ name: 'Paycheck', amount: payAmount });
      events.set(key, list);
    }
  }

  for (const bill of bills) {
    for (const d of billDates(bill, first, end)) {
      const list = events.get(d) ?? [];
      list.push({ name: bill.name, amount: -bill.amount });
      events.set(d, list);
    }
  }

  if (extraFlows) {
    for (const [date, flows] of Object.entries(extraFlows)) {
      const dateD = parseDateOnlyUtc(date);
      if (dateD < firstD || dateD > endD) continue;
      const list = events.get(date) ?? [];
      list.push(...flows);
      events.set(date, list);
    }
  }

  const days: DayProjection[] = [];
  let bal = startBal;
  let d = new Date(firstD.getTime());
  while (d <= endD) {
    const key = formatDateOnlyUtc(d);
    const flows = events.get(key) ?? [];
    const debits = flows.filter((f) => f.amount < 0).reduce((s, f) => s + f.amount, 0);
    const pre = Math.round((bal + debits) * 100) / 100;
    const delta = flows.reduce((s, f) => s + f.amount, 0);
    bal = Math.round((bal + delta) * 100) / 100;
    days.push({ date: key, balance: bal, strict: Math.min(pre, bal), flows: [...flows] });
    d = addDaysUtc(d, 1);
  }
  return days;
}

export function lowOf(days: DayProjection[]): DayProjection {
  return days.reduce((best, cur) => {
    if (cur.balance < best.balance) return cur;
    if (cur.balance === best.balance && cur.date < best.date) return cur;
    return best;
  });
}

function runScenario(
  startBal: number,
  today: string,
  bonus1: string,
  bonus2: string,
  bills: ProjectionBill[],
  payAmount: number,
  pays: { actual: string }[],
  floor: number,
  topoffRoundUp: number,
  extraFlows?: Record<string, FlowEvent[]>
): ProjectionScenarioResult {
  const w1Raw = simulate(startBal, today, bonus1, bills, payAmount, pays, extraFlows);
  const beforeBonusDays = w1Raw.filter((x) => x.date < bonus1);
  const low1Raw = lowOf(beforeBonusDays.length > 0 ? beforeBonusDays : w1Raw);
  const nowExact =
    Math.round(Math.max(0, floor - Math.min(startBal, low1Raw.balance)) * 100) / 100;
  const nowTop = roundUpTopoff(nowExact, topoffRoundUp);
  const below = w1Raw.filter((x) => x.balance < floor).map((x) => x.date);
  let nowBy: string | null = null;
  if (nowExact > 0) {
    const firstBelow = below[0] ?? today;
    if (startBal < floor || firstBelow <= today) {
      nowBy = today;
    } else {
      nowBy = formatDateOnlyUtc(addDaysUtc(parseDateOnlyUtc(firstBelow), -1));
    }
  }

  const w1 = simulate(startBal + nowTop, today, bonus1, bills, payAmount, pays, extraFlows);
  const balanceOnBonus = w1[w1.length - 1]?.balance ?? startBal;
  const first2 = formatDateOnlyUtc(addDaysUtc(parseDateOnlyUtc(bonus1), 1));
  const w2Zero = simulate(0, first2, bonus2, bills, payAmount, pays, extraFlows);
  const need =
    Math.round(Math.max(0, floor - Math.min(...w2Zero.map((x) => x.balance))) * 100) / 100;
  const topOffExact = Math.round(Math.max(0, need - balanceOnBonus) * 100) / 100;
  const topOff = roundUpTopoff(topOffExact, topoffRoundUp);
  const w2 = simulate(balanceOnBonus + topOff, first2, bonus2, bills, payAmount, pays, extraFlows);
  const low2 = lowOf(w2);

  const beforeCandidates = w1Raw.filter((x) => x.date < bonus1);
  const beforeBonus =
    beforeCandidates.length > 0 ? beforeCandidates[beforeCandidates.length - 1] : w1Raw[0];

  return {
    w1Raw,
    low1Raw,
    nowTop,
    nowTopExact: nowExact,
    nowBy,
    w1,
    balanceOnBonus,
    topOff,
    topOffExact,
    w2,
    low2,
    beforeBonus,
  };
}

export function isRentRecurring(pattern: RecurringPattern): boolean {
  if (pattern.frequency !== 'monthly') return false;
  const name = pattern.name.toLowerCase();
  if (name.includes('rent')) return true;
  return (pattern.externalKey ?? '').toLowerCase().includes('rent');
}

function approxPeriodDays(frequency: RecurringPattern['frequency']): number {
  switch (frequency) {
    case 'weekly':
      return 7;
    case 'biweekly':
      return 14;
    case 'semiannual':
      return 182;
    case 'annual':
      return 365;
    case 'monthly':
    default:
      return 30;
  }
}

export function recurringToProjectionBill(
  pattern: RecurringPattern,
  today: string
): ProjectionBill {
  const periodDays = approxPeriodDays(pattern.frequency);
  const isWeekBased =
    pattern.frequency === 'weekly' || pattern.frequency === 'biweekly';
  const isRent = isRentRecurring(pattern);

  let lastDate: string;
  if (pattern.nextDate) {
    lastDate = lastDateBeforeNext(pattern.nextDate, pattern.frequency, isRent);
  } else if (isWeekBased) {
    lastDate = today;
  } else {
    lastDate = formatDateOnlyUtc(addDaysUtc(parseDateOnlyUtc(today), -periodDays));
  }

  // Explicit pin only — do not infer weekday from a carried nextDate.
  let pinWeekday: number | undefined;
  if (
    pattern.frequency === 'weekly' &&
    typeof pattern.pinWeekday === 'number' &&
    pattern.pinWeekday >= 0 &&
    pattern.pinWeekday <= 6
  ) {
    pinWeekday = pattern.pinWeekday;
  }

  const dom =
    pattern.typicalDayOfMonth != null &&
    pattern.typicalDayOfMonth >= 1 &&
    pattern.typicalDayOfMonth <= 31
      ? pattern.typicalDayOfMonth
      : pattern.nextDate
        ? parseDateOnlyUtc(pattern.nextDate).getUTCDate()
        : 15;

  return {
    name: pattern.name,
    amount: pattern.amount,
    frequency: pattern.frequency,
    typicalDom: dom,
    lastDate,
    isRent,
    pinWeekday,
    ...(pattern.nextDate ? { nextDate: pattern.nextDate } : {}),
  };
}

export function nextBillDate(bill: ProjectionBill, today: string): string | null {
  const horizonDays =
    bill.frequency === 'annual' ? 400 : bill.frequency === 'semiannual' ? 200 : 70;
  const dates = billDates(
    bill,
    today,
    formatDateOnlyUtc(addDaysUtc(parseDateOnlyUtc(today), horizonDays))
  );
  return dates[0] ?? null;
}

export function runProjection(input: ProjectionInput): ProjectionScenarioResult {
  const pays = paydaysBetween(
    input.paycheckAnchorFriday,
    input.today,
    formatDateOnlyUtc(addDaysUtc(parseDateOnlyUtc(input.followingBonusDate), 10))
  );
  return runScenario(
    input.startBalance,
    input.today,
    input.nextBonusDate,
    input.followingBonusDate,
    input.bills,
    input.paycheckAmount,
    pays,
    input.minBalance,
    input.topoffRoundUp,
    input.extraFlows
  );
}
