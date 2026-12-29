/**
 * Dec 29 2026 baseline + recurring list for acceptance tests.
 * Date-based projection: past-dated bills are assumed paid.
 */
import type { RecurringPattern } from '../recurring';
import type { ProjectionInputs } from '../projectionInputs';
import type { UserSettings } from '../settings';

export const DEC29_TODAY = '2026-12-29';
export const DEC29_AS_OF = '2026-12-29T08:57:28-05:00';
export const DEC29_START_BALANCE = 5338.91;

export const DEC29_SETTINGS: UserSettings = {
  balance: 0,
  paycheckAmount: 2350,
  nextBonusDate: '2027-01-29',
  nextPaycheckDate: '2026-12-31',
  timezone: 'America/New_York',
  minBalance: 500,
};

/** Nominal Friday for the Dec 31 payday (Jan 1 holiday → prior business day). */
export const DEC29_PAYCHECK_ANCHOR = '2027-01-01';

export const DEC29_PROJECTION_INPUTS: ProjectionInputs = {
  pending: [
    { date: '2026-12-28', name: 'US IAS Membership', amount: -380, one_time: true },
    { date: '2026-12-28', name: 'Spectrum', amount: -50 },
  ],
  utility_history: {
    'Duke Energy': { '2025-12': 290.21, '2026-01': 363.63 },
    'City of Clearwater (water/utilities)': { '2025-12': 619.51, '2026-01': 676.93 },
  },
  paid_this_cycle: [{ name: 'Spectrum', date: '2026-12-28' }],
};

function monthly(
  name: string,
  amount: number,
  day: number,
  nextDate: string,
  externalKey: string,
  extra: Partial<RecurringPattern> = {}
): RecurringPattern {
  return {
    name,
    amount,
    frequency: 'monthly',
    typicalDayOfMonth: day,
    nextDate,
    externalKey,
    source: 'auto',
    ...extra,
  };
}

/**
 * Recurring Chase bills after the Dec 29 decisions.
 * Past nextDates (before 2026-12-29) are assumed paid and only future cycles project.
 */
export const DEC29_RECURRING: RecurringPattern[] = [
  monthly('Rent (Zelle to Sacha)', 3700, 31, '2026-12-31', 'chase:rent'),
  {
    name: 'Elvia York (Zelle)',
    amount: 455,
    frequency: 'weekly',
    pinWeekday: 1,
    nextDate: '2027-01-04',
    externalKey: 'chase:elvia',
    source: 'auto',
  },
  monthly('Duke Energy', 350, 25, '2027-01-25', 'chase:duke'),
  monthly(
    'City of Clearwater (water/utilities)',
    500,
    29,
    '2026-12-29',
    'chase:water'
  ),
  // day 17 → Jan 17 is Sunday → rolls to Mon Jan 19
  monthly('American Income Life', 399.64, 17, '2027-01-19', 'chase:ail'),
  monthly('US IAS Membership', 50, 28, '2027-01-28', 'chase:usias'),
  monthly('Spectrum', 50, 28, '2026-12-28', 'chase:spectrum'),
  monthly('Spectrum Mobile', 62.49, 1, '2027-01-01', 'chase:spectrum-mobile'),
  monthly('Wohven', 61.85, 2, '2027-01-02', 'chase:wohven'),
  monthly('DigitalOcean', 21.89, 2, '2027-01-02', 'chase:digitalocean'),
  monthly('Patreon', 2.0, 2, '2027-01-02', 'chase:patreon'),
  // Alpine Gold: $17.17 on the 1st, 8th, 15th, 22nd
  monthly('Alpine Gold auto-buy (1st)', 17.17, 1, '2027-01-01', 'chase:alpine-1'),
  monthly('Alpine Gold auto-buy (8th)', 17.17, 8, '2027-01-08', 'chase:alpine-8'),
  monthly('Alpine Gold auto-buy (15th)', 17.17, 15, '2027-01-15', 'chase:alpine-15'),
  monthly('Alpine Gold auto-buy (22nd)', 17.17, 22, '2027-01-22', 'chase:alpine-22'),
  {
    name: 'Flag Service',
    amount: 25,
    frequency: 'biweekly',
    nextDate: '2027-01-04',
    externalKey: 'chase:flag',
    source: 'auto',
  },
  monthly('Transamerica IUL', 161.08, 10, '2027-01-11', 'chase:transamerica'), // Jan 10 Sunday → 11
  monthly('The Assembly', 199, 11, '2027-01-11', 'chase:assembly'),
  monthly('Capital One', 25, 15, '2027-01-15', 'chase:capone-25'),
  monthly('Amex autopay', 110, 15, '2027-01-15', 'chase:amex'),
  monthly('Trump account', 50, 2, '2027-01-02', 'chase:trump-2'),
  monthly('Trump account (mid-month)', 50, 16, '2027-01-16', 'chase:trump-16'),
  monthly('Discover', 72.62, 16, '2027-01-16', 'chase:discover'),
  monthly('Credit One', 5.75, 16, '2027-01-16', 'chase:creditone'),
  monthly('Wells Fargo card autopay', 60, 17, '2027-01-19', 'chase:wf'), // Jan 17 Sunday → 19
  monthly('Upgrade loan', 168.78, 17, '2027-01-19', 'chase:upgrade'),
  monthly('Vercel', 20, 17, '2027-01-19', 'chase:vercel'),
  // Two $6 Marketplace charges/month modeled as $12 once (acceptance / harness).
  // Live saved row may still be $6 until confirmed — see PR data-fix notes.
  monthly('Vercel Marketplace', 12, 2, '2027-01-02', 'chase:vercel-marketplace'),
  monthly('Hiya Health', 37.45, 23, '2027-01-23', 'chase:hiya'),
  monthly('AT&T', 53.74, 26, '2027-01-26', 'chase:att'),
  // GitHub day 2 → Jan 2 Saturday → rolls to Mon Jan 4
  monthly('GitHub', 19.02, 2, '2027-01-04', 'chase:github'),
  monthly('Unity', 9, 6, '2027-01-06', 'chase:unity'),

  // Deactivated school placeholders (engine uses monthly transfer instead)
  {
    name: "Vivian's school (Cash App)",
    amount: 205,
    frequency: 'weekly',
    pinWeekday: 1,
    nextDate: '2027-01-04',
    externalKey: 'chase:vivian-school',
    source: 'auto',
    inactive: true,
  },
  {
    name: 'Washburn Academy tuition',
    amount: 358,
    frequency: 'monthly',
    typicalDayOfMonth: 1,
    nextDate: '2027-01-04',
    externalKey: 'chase:washburn',
    source: 'auto',
    inactive: true,
  },
  // Excluded by name / inactive
  {
    name: 'Pilates',
    amount: 78,
    frequency: 'monthly',
    typicalDayOfMonth: 12,
    nextDate: '2027-01-12',
    externalKey: 'chase:pilates',
    source: 'auto',
    inactive: true,
  },
  {
    name: 'X ai',
    amount: 30,
    frequency: 'monthly',
    typicalDayOfMonth: 22,
    nextDate: '2027-01-22',
    externalKey: 'chase:xai',
    source: 'auto',
    inactive: true,
  },
];
