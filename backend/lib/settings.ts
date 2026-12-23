import { redisOps, redisKeys } from './redis';

/**
 * User settings interface
 */
export interface UserSettings {
  balance: number;
  paycheckAmount: number;
  nextBonusDate: string; // ISO date string
  bonusAmount?: number; // Optional bonus amount
  nextPaycheckDate?: string; // Optional ISO date string for next payday (used by health projection)
  timezone?: string; // IANA timezone for "today" in payday and health calculations
  /** Floor used by in-app snapshot recompute when set (else snapshot / default). */
  minBalance?: number;
}

/**
 * Default user settings
 */
export const DEFAULT_USER_SETTINGS: UserSettings = {
  balance: 0,
  paycheckAmount: 2000, // Default bi-weekly paycheck
  nextBonusDate: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString().split('T')[0], // 30 days from now
};

/**
 * Get user settings from Redis, with defaults for missing values
 */
export async function getUserSettings(userId: string): Promise<UserSettings> {
  const settingsKey = redisKeys.settings(userId);
  const settingsData = await redisOps.get(settingsKey);

  if (!settingsData) {
    return DEFAULT_USER_SETTINGS;
  }

  try {
    const settings = JSON.parse(settingsData);

    // Merge with defaults for any missing properties
    return {
      balance: typeof settings.balance === 'number' ? settings.balance : DEFAULT_USER_SETTINGS.balance,
      paycheckAmount: typeof settings.paycheckAmount === 'number' ? settings.paycheckAmount : DEFAULT_USER_SETTINGS.paycheckAmount,
      nextBonusDate: typeof settings.nextBonusDate === 'string' ? settings.nextBonusDate : DEFAULT_USER_SETTINGS.nextBonusDate,
      ...(typeof settings.bonusAmount === 'number' ? { bonusAmount: settings.bonusAmount } : {}),
      nextPaycheckDate: typeof settings.nextPaycheckDate === 'string' ? settings.nextPaycheckDate : undefined,
      ...(typeof settings.timezone === 'string' && settings.timezone.length > 0 ? { timezone: settings.timezone } : {}),
      ...(typeof settings.minBalance === 'number' && Number.isFinite(settings.minBalance)
        ? { minBalance: settings.minBalance }
        : {}),
    };
  } catch (error) {
    console.error('Error parsing user settings:', error);
    return DEFAULT_USER_SETTINGS;
  }
}

/** Start-of-day (local) for date-only comparison */
function startOfDay(d: Date): Date {
  const out = new Date(d);
  out.setHours(0, 0, 0, 0);
  return out;
}

/**
 * Return "today" as YYYY-MM-DD in the given timezone, or server UTC date if timezone is missing/invalid.
 * Uses formatToParts for reliable YYYY-MM-DD regardless of locale formatting.
 */
export function getTodayInUserTz(timezone?: string): string {
  if (timezone && timezone.trim()) {
    try {
      const formatter = new Intl.DateTimeFormat('en-CA', {
        timeZone: timezone.trim(),
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      });
      const parts = formatter.formatToParts(new Date());
      const year = parts.find((p) => p.type === 'year')?.value;
      const month = parts.find((p) => p.type === 'month')?.value;
      const day = parts.find((p) => p.type === 'day')?.value;
      if (year && month && day) {
        return `${year}-${month}-${day}`;
      }
      console.warn('[settings] getTodayInUserTz: formatToParts missing year/month/day, using UTC:', timezone.trim());
    } catch {
      // Invalid IANA timezone; fall through to server date
    }
    console.warn('[settings] getTodayInUserTz: invalid or unsupported timezone, using UTC:', timezone?.trim());
  } else {
    console.warn('[settings] getTodayInUserTz: no timezone set, using UTC for "today"');
  }
  const d = new Date();
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/**
 * If nextPaycheckDate is set and strictly before today (in user timezone), advance it by 14 days and save. Returns settings (possibly updated).
 */
export async function advanceNextPaycheckDateIfNeeded(userId: string): Promise<UserSettings> {
  const settings = await getUserSettings(userId);
  if (!settings.nextPaycheckDate) return settings;

  const todayStr = getTodayInUserTz(settings.timezone);
  if (settings.nextPaycheckDate >= todayStr) return settings;

  const payDate = new Date(settings.nextPaycheckDate + 'T00:00:00.000Z');
  const nextDate = new Date(payDate.getTime() + 14 * 24 * 60 * 60 * 1000);
  const newDateStr = nextDate.toISOString().split('T')[0];
  return updateUserSettings(userId, { nextPaycheckDate: newDateStr });
}

/**
 * Update user settings in Redis (partial updates supported)
 */
export async function updateUserSettings(userId: string, updates: Partial<UserSettings>): Promise<UserSettings> {
  // Get current settings
  const currentSettings = await getUserSettings(userId);

  // Apply updates
  const newSettings: UserSettings = {
    ...currentSettings,
    ...updates,
  };
  if (typeof updates.balance === 'number' && !isNaN(updates.balance)) {
    newSettings.balance = updates.balance;
  }
  if ('timezone' in updates) {
    newSettings.timezone = typeof updates.timezone === 'string' && updates.timezone.trim().length > 0
      ? updates.timezone.trim()
      : undefined;
  }
  if ('minBalance' in updates) {
    if (updates.minBalance === undefined || updates.minBalance === null) {
      delete newSettings.minBalance;
    } else if (typeof updates.minBalance === 'number' && Number.isFinite(updates.minBalance)) {
      newSettings.minBalance = updates.minBalance;
    }
  }

  // Validate the updated settings
  const validationError = validateUserSettings(newSettings);
  if (validationError) {
    throw new Error(validationError);
  }

  // Store in Redis
  const settingsKey = redisKeys.settings(userId);
  await redisOps.set(settingsKey, JSON.stringify(newSettings));

  return newSettings;
}

/**
 * Validate user settings
 */
function validateUserSettings(settings: UserSettings): string | null {
  // Validate balance (must be a number)
  if (typeof settings.balance !== 'number' || isNaN(settings.balance)) {
    return 'Balance must be a valid number';
  }

  // Validate paycheckAmount (must be non-negative; 0 means no regular paycheck)
  if (typeof settings.paycheckAmount !== 'number' || isNaN(settings.paycheckAmount) || settings.paycheckAmount < 0) {
    return 'Paycheck amount must be a non-negative number';
  }

  // Validate nextBonusDate (must be a valid date and not in the past)
  if (typeof settings.nextBonusDate !== 'string') {
    return 'Next bonus date must be a valid date string';
  }

  const bonusDate = new Date(settings.nextBonusDate);
  if (isNaN(bonusDate.getTime())) {
    return 'Next bonus date must be a valid date';
  }

  const now = new Date();
  now.setHours(0, 0, 0, 0); // Reset time to start of day for comparison
  if (bonusDate < now) {
    return 'Next bonus date cannot be in the past';
  }

  // Validate nextPaycheckDate (if provided, must be valid date string)
  if (settings.nextPaycheckDate !== undefined && settings.nextPaycheckDate !== null) {
    if (typeof settings.nextPaycheckDate !== 'string') {
      return 'Next paycheck date must be a valid date string';
    }
    const payDate = new Date(settings.nextPaycheckDate);
    if (isNaN(payDate.getTime())) {
      return 'Next paycheck date must be a valid date';
    }
  }

  if (settings.minBalance !== undefined && settings.minBalance !== null) {
    if (typeof settings.minBalance !== 'number' || isNaN(settings.minBalance) || settings.minBalance < 0) {
      return 'Min balance must be a non-negative number';
    }
  }

  return null; // Valid
}

/** Keys the assistant may sync via PATCH /api/settings/sync. */
export const ASSISTANT_SETTINGS_KEYS = [
  'balance',
  'paycheckAmount',
  'nextBonusDate',
  'bonusAmount',
  'nextPaycheckDate',
  'timezone',
  'minBalance',
] as const satisfies readonly (keyof UserSettings)[];

export type AssistantSettingsUpdate = Partial<
  Pick<UserSettings, (typeof ASSISTANT_SETTINGS_KEYS)[number]>
>;

/**
 * Parse a partial settings object for assistant sync. Unknown keys are ignored.
 */
export function parseAssistantSettingsUpdate(
  body: unknown
): { updates: AssistantSettingsUpdate } | { error: string } {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { error: 'Request body must be a JSON object' };
  }
  const record = body as Record<string, unknown>;
  const updates: AssistantSettingsUpdate = {};
  let hasField = false;

  if ('balance' in record) {
    const n = typeof record.balance === 'number' ? record.balance : Number(record.balance);
    if (!Number.isFinite(n)) return { error: 'balance must be a number' };
    updates.balance = n;
    hasField = true;
  }
  if ('paycheckAmount' in record) {
    const n =
      typeof record.paycheckAmount === 'number'
        ? record.paycheckAmount
        : Number(record.paycheckAmount);
    if (!Number.isFinite(n) || n < 0) {
      return { error: 'paycheckAmount must be a non-negative number' };
    }
    updates.paycheckAmount = n;
    hasField = true;
  }
  if ('nextBonusDate' in record) {
    if (typeof record.nextBonusDate !== 'string' || !record.nextBonusDate.trim()) {
      return { error: 'nextBonusDate must be a non-empty string' };
    }
    updates.nextBonusDate = record.nextBonusDate.trim();
    hasField = true;
  }
  if ('bonusAmount' in record) {
    if (record.bonusAmount === null || record.bonusAmount === undefined) {
      updates.bonusAmount = undefined;
    } else {
      const n =
        typeof record.bonusAmount === 'number' ? record.bonusAmount : Number(record.bonusAmount);
      if (!Number.isFinite(n) || n < 0) {
        return { error: 'bonusAmount must be a non-negative number' };
      }
      updates.bonusAmount = n;
    }
    hasField = true;
  }
  if ('nextPaycheckDate' in record) {
    if (record.nextPaycheckDate === null || record.nextPaycheckDate === undefined) {
      updates.nextPaycheckDate = undefined;
    } else if (typeof record.nextPaycheckDate !== 'string' || !record.nextPaycheckDate.trim()) {
      return { error: 'nextPaycheckDate must be a string' };
    } else {
      updates.nextPaycheckDate = record.nextPaycheckDate.trim();
    }
    hasField = true;
  }
  if ('timezone' in record) {
    if (record.timezone === null || record.timezone === undefined) {
      updates.timezone = undefined;
    } else if (typeof record.timezone !== 'string') {
      return { error: 'timezone must be a string' };
    } else {
      updates.timezone = record.timezone.trim() || undefined;
    }
    hasField = true;
  }
  if ('minBalance' in record) {
    if (record.minBalance === null || record.minBalance === undefined) {
      updates.minBalance = undefined;
    } else {
      const n =
        typeof record.minBalance === 'number' ? record.minBalance : Number(record.minBalance);
      if (!Number.isFinite(n) || n < 0) {
        return { error: 'minBalance must be a non-negative number' };
      }
      updates.minBalance = n;
    }
    hasField = true;
  }

  if (!hasField) {
    return {
      error: `Body must include at least one of: ${ASSISTANT_SETTINGS_KEYS.join(', ')}`,
    };
  }

  return { updates };
}