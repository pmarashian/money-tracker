import { redisKeys, redisOps } from './redis';
import type { RecurringPattern } from './recurring';
import { getUserSettings, getTodayInUserTz } from './settings';
import {
  DEFAULT_MIN_BALANCE,
  DEFAULT_TOPOFF_ROUND_UP,
  paycheckAnchorFromNextActual,
} from './projectionCore';
import { computeProjection, projectionToMoneySnapshot } from './projectionEngine';
import type { ProjectionInputs } from './projectionInputs';
import {
  getAssistantSnapshotForUser,
  type MoneySnapshot,
  type StoredSnapshotEnvelope,
  saveRecomputedSnapshotForUser,
} from './snapshot';

function projectionTodayFromAssistant(assistant: MoneySnapshot, settingsTz?: string): string {
  const fromAsOf = assistant.as_of?.slice(0, 10);
  if (fromAsOf && /^\d{4}-\d{2}-\d{2}$/.test(fromAsOf)) {
    return fromAsOf;
  }
  return getTodayInUserTz(settingsTz);
}

function readPaycheckAnchor(
  assistant: MoneySnapshot,
  settingsNextPaycheck: string | undefined,
  today: string
): string {
  const extra = assistant as MoneySnapshot & { paycheck_anchor_friday?: string };
  if (typeof extra.paycheck_anchor_friday === 'string' && extra.paycheck_anchor_friday.trim()) {
    return extra.paycheck_anchor_friday.trim();
  }
  if (settingsNextPaycheck) {
    return paycheckAnchorFromNextActual(settingsNextPaycheck);
  }
  return paycheckAnchorFromNextActual(today);
}

function readProjectionInputs(assistant: MoneySnapshot): ProjectionInputs | undefined {
  const raw = (assistant as MoneySnapshot & { projection_inputs?: ProjectionInputs })
    .projection_inputs;
  if (!raw || typeof raw !== 'object') return undefined;
  return raw;
}

/**
 * Rebuild the displayed snapshot from the last assistant bank baseline + app inputs.
 * Returns null when there is no assistant baseline to recompute from.
 */
export async function recomputeSnapshotForUser(
  userId: string,
  email: string
): Promise<StoredSnapshotEnvelope | null> {
  const assistantEnvelope = await getAssistantSnapshotForUser(userId);
  if (!assistantEnvelope) {
    return null;
  }

  const assistant = assistantEnvelope.snapshot;
  const settings = await getUserSettings(userId);
  const recurringRaw = await redisOps.get(redisKeys.recurring(userId));
  let recurring: RecurringPattern[] = [];
  if (recurringRaw) {
    try {
      recurring = JSON.parse(recurringRaw) as RecurringPattern[];
    } catch {
      recurring = [];
    }
  }

  const today = projectionTodayFromAssistant(assistant, settings.timezone);
  const paycheckAnchor = readPaycheckAnchor(assistant, settings.nextPaycheckDate, today);
  const minBalance =
    typeof settings.minBalance === 'number' && Number.isFinite(settings.minBalance)
      ? settings.minBalance
      : typeof assistant.min_balance === 'number' && Number.isFinite(assistant.min_balance)
        ? assistant.min_balance
        : DEFAULT_MIN_BALANCE;
  const topoffRoundUp =
    typeof assistant.topoff_round_up === 'number' && Number.isFinite(assistant.topoff_round_up)
      ? assistant.topoff_round_up
      : DEFAULT_TOPOFF_ROUND_UP;

  const result = computeProjection({
    today,
    asOf: assistant.as_of,
    startBalance: assistant.current_available_balance,
    settings,
    recurring,
    projectionInputs: readProjectionInputs(assistant),
    paycheckAnchorFriday: paycheckAnchor,
    minBalance,
    topoffRoundUp,
  });

  const snapshot = projectionToMoneySnapshot(result, assistant);

  return saveRecomputedSnapshotForUser(userId, email, snapshot);
}

/**
 * Compute a projection for the user without writing (used by GET /api/projection).
 */
export async function computeProjectionForUser(
  userId: string,
  todayOverride?: string
): Promise<ReturnType<typeof computeProjection> | null> {
  const assistantEnvelope = await getAssistantSnapshotForUser(userId);
  if (!assistantEnvelope) {
    return null;
  }

  const assistant = assistantEnvelope.snapshot;
  const settings = await getUserSettings(userId);
  const recurringRaw = await redisOps.get(redisKeys.recurring(userId));
  let recurring: RecurringPattern[] = [];
  if (recurringRaw) {
    try {
      recurring = JSON.parse(recurringRaw) as RecurringPattern[];
    } catch {
      recurring = [];
    }
  }

  const today =
    todayOverride && /^\d{4}-\d{2}-\d{2}$/.test(todayOverride)
      ? todayOverride
      : projectionTodayFromAssistant(assistant, settings.timezone);
  const paycheckAnchor = readPaycheckAnchor(assistant, settings.nextPaycheckDate, today);
  const minBalance =
    typeof settings.minBalance === 'number' && Number.isFinite(settings.minBalance)
      ? settings.minBalance
      : typeof assistant.min_balance === 'number' && Number.isFinite(assistant.min_balance)
        ? assistant.min_balance
        : DEFAULT_MIN_BALANCE;
  const topoffRoundUp =
    typeof assistant.topoff_round_up === 'number' && Number.isFinite(assistant.topoff_round_up)
      ? assistant.topoff_round_up
      : DEFAULT_TOPOFF_ROUND_UP;

  return computeProjection({
    today,
    asOf: assistant.as_of,
    startBalance: assistant.current_available_balance,
    settings,
    recurring,
    projectionInputs: readProjectionInputs(assistant),
    paycheckAnchorFriday: paycheckAnchor,
    minBalance,
    topoffRoundUp,
  });
}
