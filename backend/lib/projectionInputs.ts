/**
 * Bank facts the assistant pushes alongside the available-balance baseline.
 * Used by the in-app projection engine; not a precomputed result.
 */

export interface ProjectionPendingItem {
  date: string;
  name: string;
  amount: number;
  one_time?: boolean;
}

export interface ProjectionPaidItem {
  name: string;
  date: string;
}

export interface ProjectionInputs {
  pending?: ProjectionPendingItem[];
  utility_history?: Record<string, Record<string, number>>;
  paid_this_cycle?: ProjectionPaidItem[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function isDateOnly(value: unknown): value is string {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);
}

/**
 * Parse optional projection_inputs from a push body. Returns undefined when absent.
 * Invalid shapes yield { error }.
 */
export function parseProjectionInputs(
  value: unknown
): { inputs: ProjectionInputs } | { error: string } | { inputs: undefined } {
  if (value === undefined || value === null) {
    return { inputs: undefined };
  }
  if (!isRecord(value)) {
    return { error: 'projection_inputs must be an object' };
  }

  const inputs: ProjectionInputs = {};

  if ('pending' in value) {
    if (!Array.isArray(value.pending)) {
      return { error: 'projection_inputs.pending must be an array' };
    }
    const pending: ProjectionPendingItem[] = [];
    for (let i = 0; i < value.pending.length; i += 1) {
      const item = value.pending[i];
      if (!isRecord(item)) {
        return { error: `projection_inputs.pending[${i}] must be an object` };
      }
      if (typeof item.name !== 'string' || !item.name.trim()) {
        return { error: `projection_inputs.pending[${i}].name must be a string` };
      }
      if (!isDateOnly(item.date)) {
        return { error: `projection_inputs.pending[${i}].date must be YYYY-MM-DD` };
      }
      if (!isFiniteNumber(item.amount)) {
        return { error: `projection_inputs.pending[${i}].amount must be a number` };
      }
      pending.push({
        date: item.date,
        name: item.name.trim(),
        amount: item.amount,
        ...(item.one_time === true ? { one_time: true } : {}),
      });
    }
    inputs.pending = pending;
  }

  if ('utility_history' in value) {
    if (value.utility_history === null || value.utility_history === undefined) {
      // omit
    } else if (!isRecord(value.utility_history)) {
      return { error: 'projection_inputs.utility_history must be an object' };
    } else {
      const history: Record<string, Record<string, number>> = {};
      for (const [payee, months] of Object.entries(value.utility_history)) {
        if (!isRecord(months)) {
          return { error: `projection_inputs.utility_history["${payee}"] must be an object` };
        }
        const monthMap: Record<string, number> = {};
        for (const [ym, amt] of Object.entries(months)) {
          if (!/^\d{4}-\d{2}$/.test(ym)) {
            return {
              error: `projection_inputs.utility_history["${payee}"] key "${ym}" must be YYYY-MM`,
            };
          }
          if (!isFiniteNumber(amt)) {
            return {
              error: `projection_inputs.utility_history["${payee}"]["${ym}"] must be a number`,
            };
          }
          monthMap[ym] = amt;
        }
        history[payee] = monthMap;
      }
      inputs.utility_history = history;
    }
  }

  if ('paid_this_cycle' in value) {
    if (!Array.isArray(value.paid_this_cycle)) {
      return { error: 'projection_inputs.paid_this_cycle must be an array' };
    }
    const paid: ProjectionPaidItem[] = [];
    for (let i = 0; i < value.paid_this_cycle.length; i += 1) {
      const item = value.paid_this_cycle[i];
      if (!isRecord(item)) {
        return { error: `projection_inputs.paid_this_cycle[${i}] must be an object` };
      }
      if (typeof item.name !== 'string' || !item.name.trim()) {
        return { error: `projection_inputs.paid_this_cycle[${i}].name must be a string` };
      }
      if (!isDateOnly(item.date)) {
        return { error: `projection_inputs.paid_this_cycle[${i}].date must be YYYY-MM-DD` };
      }
      paid.push({ name: item.name.trim(), date: item.date });
    }
    inputs.paid_this_cycle = paid;
  }

  return { inputs };
}
