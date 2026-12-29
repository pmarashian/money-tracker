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

/**
 * Recurring Chase bills after the Dec 29 decisions.
 * Past nextDates (before 2026-12-29) are assumed paid and only future cycles project.
 */
export const DEC29_RECURRING: RecurringPattern[] = [
  {
    name: 'Rent (Zelle to Sacha)',
    amount: 3700,
    frequency: 'monthly',
    typicalDayOfMonth: 31,
    nextDate: '2026-12-31',
    externalKey: 'chase:rent',
    source: 'auto',
  },
  {
    name: 'Elvia York (Zelle)',
    amount: 455,
    frequency: 'weekly',
    pinWeekday: 1,
    nextDate: '2027-01-05',
    externalKey: 'chase:elvia',
    source: 'auto',
  },
  {
    name: 'Duke Energy',
    amount: 350,
    frequency: 'monthly',
    typicalDayOfMonth: 25,
    nextDate: '2027-01-25',
    externalKey: 'chase:duke',
    source: 'auto',
  },
  {
    name: 'City of Clearwater (water/utilities)',
    amount: 500,
    frequency: 'monthly',
    typicalDayOfMonth: 29,
    nextDate: '2026-12-29',
    externalKey: 'chase:water',
    source: 'auto',
  },
  {
    name: 'American Income Life',
    amount: 399.64,
    frequency: 'monthly',
    typicalDayOfMonth: 12,
    nextDate: '2027-01-12',
    externalKey: 'chase:ail',
    source: 'auto',
  },
  {
    name: 'US IAS Membership',
    amount: 50,
    frequency: 'monthly',
    typicalDayOfMonth: 28,
    nextDate: '2027-01-28',
    externalKey: 'chase:usias',
    source: 'auto',
  },
  {
    name: 'Spectrum',
    amount: 50,
    frequency: 'monthly',
    typicalDayOfMonth: 28,
    nextDate: '2026-12-28', // past → assumed paid; next cycle ~Jan 28
    externalKey: 'chase:spectrum',
    source: 'auto',
  },
  {
    name: 'Capital One',
    amount: 25,
    frequency: 'monthly',
    typicalDayOfMonth: 15,
    nextDate: '2027-01-15',
    externalKey: 'chase:capone-25',
    source: 'auto',
  },
  {
    name: 'Wells Fargo card autopay',
    amount: 60,
    frequency: 'monthly',
    typicalDayOfMonth: 17,
    nextDate: '2027-01-17',
    externalKey: 'chase:wf',
    source: 'auto',
  },
  {
    name: 'Trump account',
    amount: 50,
    frequency: 'monthly',
    typicalDayOfMonth: 2,
    nextDate: '2027-01-02',
    externalKey: 'chase:trump-2',
    source: 'auto',
  },
  {
    name: 'Trump account (mid-month)',
    amount: 50,
    frequency: 'monthly',
    typicalDayOfMonth: 16,
    nextDate: '2027-01-16',
    externalKey: 'chase:trump-16',
    source: 'auto',
  },
  {
    name: 'Discover',
    amount: 72.62,
    frequency: 'monthly',
    typicalDayOfMonth: 16,
    nextDate: '2027-01-16',
    externalKey: 'chase:discover',
    source: 'auto',
  },
  {
    name: 'Hiya Health',
    amount: 37.45,
    frequency: 'monthly',
    typicalDayOfMonth: 23,
    nextDate: '2027-01-23',
    externalKey: 'chase:hiya',
    source: 'auto',
  },
  {
    name: 'Unity',
    amount: 9,
    frequency: 'monthly',
    typicalDayOfMonth: 10,
    nextDate: '2027-01-11',
    externalKey: 'chase:unity',
    source: 'auto',
  },
  {
    name: 'GitHub',
    amount: 19.02,
    frequency: 'monthly',
    typicalDayOfMonth: 8,
    nextDate: '2027-01-08',
    externalKey: 'chase:github',
    source: 'auto',
  },
  {
    name: 'Vercel Marketplace',
    amount: 12,
    frequency: 'monthly',
    typicalDayOfMonth: 2,
    nextDate: '2027-01-02',
    externalKey: 'chase:vercel',
    source: 'auto',
  },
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
