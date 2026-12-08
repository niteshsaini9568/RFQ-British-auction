# Database Schema

Source of truth: [`backend/src/db/schema.sql`](../backend/src/db/schema.sql). PostgreSQL. All instants are stored as `BIGINT` milliseconds since the epoch (UTC), which makes them cheap and exact to compare. Calendar dates are stored as `TEXT 'YYYY-MM-DD'`.

```mermaid
erDiagram
  rfqs ||--o{ bids : receives
  rfqs ||--o{ activity_log : records
  suppliers ||--o{ bids : places

  rfqs {
    INTEGER id PK
    TEXT reference_id UK
    TEXT name
    TEXT pickup_date
    BIGINT bid_start_at
    BIGINT bid_close_at "original close, immutable"
    BIGINT current_close_at "moves on extension"
    BIGINT forced_close_at "hard cap"
    INTEGER trigger_window_minutes "X"
    INTEGER extension_minutes "Y"
    TEXT trigger_type "BID_RECEIVED | ANY_RANK_CHANGE | L1_CHANGE"
    BIGINT created_at
  }
  suppliers {
    INTEGER id PK
    TEXT name UK "case-insensitive"
  }
  bids {
    INTEGER id PK
    INTEGER rfq_id FK
    INTEGER supplier_id FK
    TEXT carrier_name
    DOUBLE freight_charges
    DOUBLE origin_charges
    DOUBLE destination_charges
    DOUBLE total_amount "sum of charges"
    INTEGER transit_time_days
    TEXT quote_validity
    BIGINT created_at
  }
  activity_log {
    INTEGER id PK
    INTEGER rfq_id FK
    TEXT type "RFQ_CREATED | BID_SUBMITTED | TIME_EXTENDED"
    TEXT message "human-readable, includes reason"
    JSONB details "from/to/reason/capped or amount/rank"
    BIGINT created_at
  }
```

## Tables

### `rfqs`
One row per RFQ / auction.
- `bid_close_at` is kept unchanged. `current_close_at` starts equal to it and only ever moves forward. Keeping both lets the UI show "extended from 6:00 PM".
- Constraints:
  - `CHECK (forced_close_at > bid_close_at)` (validation rule 1).
  - `CHECK (current_close_at BETWEEN bid_close_at AND forced_close_at)` (validation rule 2, enforced by the DB even if application code is bypassed; covered by a test).
  - X and Y are `NOT NULL` and `> 0`; `trigger_type` is `NOT NULL` and one of the three triggers.

### `suppliers`
Suppliers are deduplicated by name (unique index on `lower(name)`), so "Alpha" and "alpha" are the same supplier.

### `bids`
Append-only. Every quote revision is a new row, so the full bid history is preserved. The **ranking uses each supplier's latest row**. `total_amount` is denormalized (freight + origin + destination, rounded to cents) so the ranking sorts on one column.
Index `(rfq_id, supplier_id, created_at)` serves the per-RFQ load and finding each supplier's latest bid.

### `activity_log`
An append-only audit trail shown on the details page. Every extension stores its reason (e.g. `L1 changed (Alpha → Charlie)`), the old and new close times, and whether it was capped at the forced close.

## Derived (not stored)
- **Status** (`Scheduled / Active / Closed / Force Closed`) is a function of `now` and the stored times. Nothing goes stale, and no cron job is needed.
- **Ranking, L1 and bid counts** are computed from `bids` on read.
