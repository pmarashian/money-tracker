import { describe, it, expect } from 'vitest';
import { parseProjectionInputs } from './projectionInputs';

describe('parseProjectionInputs', () => {
  it('requires projection_inputs with utility_history', () => {
    expect(parseProjectionInputs(undefined)).toMatchObject({
      error: expect.stringContaining('utility_history'),
    });
    expect(parseProjectionInputs({})).toMatchObject({
      error: expect.stringContaining('utility_history'),
    });
    expect(parseProjectionInputs({ utility_history: {} })).toMatchObject({
      error: expect.stringContaining('at least one payee'),
    });
  });

  it('accepts a valid utility_history map', () => {
    const result = parseProjectionInputs({
      utility_history: {
        'Duke Energy': { '2026-01': 363.63 },
      },
      pending: [{ date: '2026-12-28', name: 'Spectrum', amount: -50 }],
    });
    expect(result).toEqual({
      inputs: {
        utility_history: { 'Duke Energy': { '2026-01': 363.63 } },
        pending: [{ date: '2026-12-28', name: 'Spectrum', amount: -50 }],
      },
    });
  });
});
