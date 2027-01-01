# Assistant snapshot push API

Money Tracker is the **projection engine**. The assistant pushes bank facts; the app computes the Chase bill-coverage forecast. Home and `GET /api/projection` always use that same computation.

## How the projection works (plain words)

1. Start from the **pushed Chase available balance** (pending items are already taken out of that number).
2. Walk **day by day** from today through the next quarterly bonus (and then to the following bonus for the after-bonus top-off).
3. On each day, apply paychecks and every active bill whose **scheduled date** is that day.
4. **Past-dated bills are assumed paid.** If a bill’s stored `nextDate` is before today, it is not subtracted again — the starting balance is treated as already reflecting it. Only future occurrences are projected.
5. There is **no** Elvia owed-weeks carry-forward and **no** past-due grace period. Elvia is simply **$455 every Monday from today forward** (Monday pin).
6. Special schedules still apply going forward:
   - **Rent** on the last calendar day of each month (no weekend roll).
   - **School** from Jan 2027: one Chase→Ally transfer on the 1st (next business day if the 1st is a weekend/holiday) = Mondays in that month × $205 + $358 Washburn. Individual Vivian/Washburn rows are not also counted.
   - **Duke / water** amounts from the same billing month last year (`utility_history`), not fixed $350/$500.
7. Floor is **$500**. Top-off needed now = $500 minus the lowest balance before the next bonus, rounded **up** to the next $100. Deadline = the **day before** the first day under $500.
8. Pending / `paid_this_cycle` items are used only to **avoid projecting the same occurrence twice** (they are already in the available balance).

## Authentication

- **Push (assistant):** `Authorization: Bearer <MT_PUSH_TOKEN>`
- **Read projection (assistant):** same bearer token on `GET /api/projection`
- **Read Home snapshot (app):** existing JWT (`Authorization: Bearer <login token>` or `auth-token` cookie)

`MT_PUSH_TOKEN` must be set on Vercel. If it is unset, push / projection requests receive `503`.

## Target user

Push requests identify the account with an **`email`** field in the JSON body (must match the user’s login email in Redis).

Optionally set **`MT_PUSH_DEFAULT_USER_EMAIL`** on the server so the assistant can omit `email` when there is only one user. `GET /api/projection` and `GET /api/inputs` always use that default email.

## What the external push must send

Preferred payload is **bank facts only** — not a precomputed low / top-off:

| Field | Required | Meaning |
| --- | --- | --- |
| `as_of` | yes | ISO datetime of the bank pull |
| `current_available_balance` | yes | Chase available balance |
| `projection_inputs` | **yes** | Must include `utility_history` (see below) |
| `projection_inputs.utility_history` | **yes** | Last-year Duke/water amounts by billing month; without it the engine falls back to $350/$500 |
| `paycheck_anchor_friday` | recommended | Nominal Friday for the biweekly payday calendar |
| `email` | if no default | Target user |

Push requests **without** `projection_inputs` or without a non-empty `utility_history` are rejected with `400`.

`projection_inputs` shape:

```json
"projection_inputs": {
  "pending": [
    { "date": "2026-12-28", "name": "US IAS Membership", "amount": -380, "one_time": true },
    { "date": "2026-12-28", "name": "Spectrum", "amount": -50 }
  ],
  "utility_history": {
    "Duke Energy": { "2025-12": 290.21, "2026-01": 363.63 },
    "City of Clearwater (water/utilities)": { "2025-12": 619.51, "2026-01": 676.93 }
  },
  "paid_this_cycle": [{ "name": "Spectrum", "date": "2026-12-28" }]
}
```

Legacy full projected payloads (with `projected_low_to_bonus`, `status`, `bills`, …) are still accepted for compatibility **as long as `projection_inputs.utility_history` is present**, but **after each push the app recomputes** and Home shows the engine result, not the assistant’s stubs.

### Example (baseline-only)

```bash
curl -sS -X POST "https://money-tracker-backend.vercel.app/api/snapshot/push" \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer YOUR_MT_PUSH_TOKEN" \
  -d '{
    "email": "you@example.com",
    "as_of": "2026-12-29T08:57:28-05:00",
    "current_available_balance": 5338.91,
    "paycheck_anchor_friday": "2027-01-01",
    "projection_inputs": {
      "pending": [
        { "date": "2026-12-28", "name": "US IAS Membership", "amount": -380, "one_time": true }
      ],
      "utility_history": {
        "Duke Energy": { "2026-01": 363.63 },
        "City of Clearwater (water/utilities)": { "2025-12": 619.51, "2026-01": 676.93 }
      },
      "paid_this_cycle": [{ "name": "Spectrum", "date": "2026-12-28" }]
    }
  }'
```

### Success (`200`)

```json
{
  "ok": true,
  "userId": "...",
  "as_of": "2026-12-29T08:57:28-05:00",
  "received_at": "2026-12-29T16:00:01.123Z"
}
```

### Storage

- Latest (shown in the app): `mt:snapshot:{userId}` — always the app engine result after push or settings/bill edits (`source: app-recompute`).
- Assistant baseline (balance / as-of / `projection_inputs`): `mt:snapshot:assistant:{userId}` — updated only on push.
- History: `mt:snapshot:history:{userId}` (last 90 assistant pushes)

## GET `/api/projection`

Bearer `MT_PUSH_TOKEN`. Optional query: `today=YYYY-MM-DD`.

Computes from the stored assistant baseline, settings, recurring list, and `projection_inputs`. Response includes `low_before_next_bonus`, `topoff_needed_now`, `topoff_needed_now_by`, `dip_cause`, `daily`, `bills`, `owed` (always `[]` under date-based rules), and `engine_version`.

Without the push token → `401`.

## GET `/api/snapshot`

Requires app login. Returns the latest recomputed snapshot (same numbers as `/api/projection` for low, top-off, deadline, and bills). `stale` is `true` when `as_of` is more than 3 days old.
