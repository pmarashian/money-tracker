# Money Tracker Backend

Next.js API for Money Tracker. User auth uses JWT; assistant automation uses `MT_PUSH_TOKEN`.

## Assistant auth

All assistant endpoints require:

```
Authorization: Bearer <MT_PUSH_TOKEN>
```

If `MT_PUSH_TOKEN` is unset → `503`. Set `MT_PUSH_DEFAULT_USER_EMAIL` to the app user's login email (single-user setup).

## GET / PATCH `/api/settings/sync`

Read or partially update projection settings for the default push user.

### GET

**Response `200`:**

```json
{
  "ok": true,
  "email": "you@example.com",
  "userId": "uuid",
  "settings": {
    "balance": 0,
    "paycheckAmount": 2150,
    "nextBonusDate": "2026-10-31",
    "bonusAmount": 0,
    "nextPaycheckDate": "2026-10-17",
    "timezone": "America/New_York",
    "minBalance": 500
  }
}
```

### PATCH

**Request body:** JSON object with one or more of:

`balance`, `paycheckAmount`, `nextBonusDate`, `bonusAmount`, `nextPaycheckDate`, `timezone`, `minBalance`

```json
{
  "paycheckAmount": 2150,
  "nextPaycheckDate": "2026-10-17",
  "nextBonusDate": "2026-10-31",
  "minBalance": 500,
  "timezone": "America/New_York"
}
```

**Response `200`:** same shape as GET with the updated `settings`. Triggers an in-app snapshot recompute (same as the signed-in Settings PATCH).

Missing / invalid bearer → `401`. Unconfigured push token / default email → `503`.

## GET `/api/inputs`

Returns projection inputs for the default push user.

**Response `200`:**

```json
{
  "email": "you@example.com",
  "userId": "uuid",
  "settings": {
    "balance": 0,
    "paycheckAmount": 2000,
    "nextBonusDate": "2026-10-31",
    "bonusAmount": 0,
    "nextPaycheckDate": "2026-10-17",
    "timezone": "America/New_York"
  },
  "recurring": [
    {
      "name": "Rent",
      "amount": 2100,
      "frequency": "monthly",
      "typicalDayOfMonth": 1,
      "externalKey": "chase:rent",
      "source": "auto",
      "userEdited": false,
      "inactive": false,
      "paused": false,
      "nextDate": "2026-11-01"
    }
  ]
}
```

`settings` is the stored user settings object (extra keys preserved). `recurring` is the full `mt:recurring:{userId}` list including inactive items.

## POST `/api/recurring/sync`

Merge Chase-detected bills into recurring storage.

**Request body:** JSON **array** of bills:

```json
[
  {
    "externalKey": "chase:rent",
    "name": "Rent",
    "amount": 2100,
    "frequency": "monthly",
    "typicalDayOfMonth": 1,
    "nextDate": "2026-11-01"
  }
]
```

- `externalKey` (string, required) — stable match key
- `name`, `amount`, `frequency` (`monthly` | `weekly` | `biweekly` | `semiannual` | `annual`) — required
- `typicalDayOfMonth`, `nextDate` — optional

**Response `200`:**

```json
{
  "ok": true,
  "diff": {
    "added": ["chase:netflix"],
    "updated": ["chase:rent"],
    "deactivated": ["chase:old-gym"],
    "unchanged": [],
    "skippedProtected": ["chase:manual-bill"]
  },
  "recurring": [ /* full list after merge */ ]
}
```

Merge rules: new keys → `source: "auto"`; auto + not `userEdited` → update fields; missing auto keys → `inactive: true`; `source: "manual"` or `userEdited: true` → never changed.

## POST `/api/recurring/assistant`

Manage individual recurring bills with the assistant push token (same auth as `/api/recurring/sync` and `/api/inputs`).

**Request body:** a single action object, or `{ "actions": [ ... ] }`.

```json
{
  "actions": [
    {
      "action": "create",
      "name": "Netflix",
      "amount": 15.99,
      "frequency": "monthly",
      "day": 12,
      "externalKey": "chase:netflix",
      "nextDate": "2026-11-12"
    },
    {
      "action": "update",
      "externalKey": "chase:rent",
      "amount": 2100,
      "day": 1,
      "nextDate": "2026-11-01"
    },
    { "action": "pause", "id": "uuid-here" },
    { "action": "unpause", "externalKey": "chase:gym" },
    { "action": "deactivate", "externalKey": "chase:old", "force": true }
  ]
}
```

| Field | Notes |
| --- | --- |
| `action` | `create` \| `update` \| `pause` \| `unpause` \| `deactivate` |
| `id` / `externalKey` | Target for update/pause/unpause/deactivate (one required). Create may set either; `id` is generated if omitted. |
| `name`, `amount`, `frequency` | Required for `create`; optional fields for `update` |
| `day` / `typicalDayOfMonth` | Optional (1–31) |
| `nextDate` | Optional `YYYY-MM-DD` |
| `force` | Default `false`. Rows with `userEdited: true` are **skipped** unless `force: true` |

Rules:

- Assistant mutations never set `userEdited`.
- Create uses `source: "auto"`.
- After any successful change in the request, the app snapshot is recomputed (same as user expense/settings routes).

**Response `200`:**

```json
{
  "ok": true,
  "results": [
    { "action": "create", "status": "ok", "id": "...", "externalKey": "chase:netflix", "index": 3 },
    {
      "action": "update",
      "status": "skipped",
      "reason": "userEdited",
      "externalKey": "chase:power",
      "index": 1
    }
  ],
  "recurring": [ /* full list after apply */ ]
}
```

## GET `/api/projection`

Assistant-readable Chase bill-coverage projection. Same auth as `/api/inputs` (`Bearer MT_PUSH_TOKEN` + `MT_PUSH_DEFAULT_USER_EMAIL`).

Optional query: `today=YYYY-MM-DD` (defaults to the baseline `as_of` date).

**How it works (date-based):** start from the pushed available balance; subtract each active bill on its scheduled date from today forward; **a bill whose next date is already before today is assumed paid** and is not projected again. Elvia is $455 every Monday from today forward (no owed-weeks carry). No past-due grace period. Rent = last calendar day of the month; from Jan 2027 one monthly school transfer replaces Vivian/Washburn rows; Duke/water use last-year amounts from `projection_inputs.utility_history`. Top-off deadline = day before the first day under $500.

**Response `200`:** JSON with `today`, `as_of`, `start_available_balance`, `min_balance`, `next_bonus_date`, `following_bonus_date`, `paycheck_amount`, `low_before_next_bonus`, `topoff_needed_now`, `topoff_needed_now_exact`, `topoff_needed_now_by`, `dip_cause`, `topoff_needed_after_bonus`, `low_after_topoff`, `status`, `owed` (always `[]`), `bills`, `daily`, `engine_version`.

Missing / invalid bearer → `401`. No assistant baseline → `404`.

Home (`GET /api/snapshot`) shows the same computation after every push or settings/bill edit.

## POST `/api/snapshot/push`

Push **bank facts** (available balance, `as_of`, `paycheck_anchor_friday`, `projection_inputs`). **`projection_inputs.utility_history` is required** — without it Duke/water fall back to fixed $350/$500 and the request is rejected (`400`). The app recomputes the Home snapshot after each push. Projected result fields are optional stubs for backward compatibility.

See [../docs/push-api.md](../docs/push-api.md) for the full request/response contract and what the external daily alert must send.
