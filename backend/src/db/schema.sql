-- PostgreSQL. All instants are BIGINT milliseconds since epoch (UTC). Plain dates are TEXT 'YYYY-MM-DD'.

CREATE TABLE IF NOT EXISTS rfqs (
  id                     SERIAL PRIMARY KEY,
  reference_id           TEXT    NOT NULL UNIQUE,
  name                   TEXT    NOT NULL,
  pickup_date            TEXT    NOT NULL,
  bid_start_at           BIGINT  NOT NULL,
  bid_close_at           BIGINT  NOT NULL,              -- original close time, never changes
  current_close_at       BIGINT  NOT NULL,              -- moves forward on each extension
  forced_close_at        BIGINT  NOT NULL,              -- hard stop
  trigger_window_minutes INTEGER NOT NULL CHECK (trigger_window_minutes > 0),  -- X
  extension_minutes      INTEGER NOT NULL CHECK (extension_minutes > 0),       -- Y
  trigger_type           TEXT    NOT NULL CHECK (trigger_type IN ('BID_RECEIVED', 'ANY_RANK_CHANGE', 'L1_CHANGE')),
  created_at             BIGINT  NOT NULL,
  CHECK (bid_close_at > bid_start_at),
  CHECK (forced_close_at > bid_close_at),
  CHECK (current_close_at >= bid_close_at AND current_close_at <= forced_close_at)
);

CREATE TABLE IF NOT EXISTS suppliers (
  id   SERIAL PRIMARY KEY,
  name TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_suppliers_name ON suppliers (lower(name));  -- "Alpha" = "alpha"

CREATE TABLE IF NOT EXISTS bids (
  id                  SERIAL PRIMARY KEY,
  rfq_id              INTEGER NOT NULL REFERENCES rfqs(id) ON DELETE CASCADE,
  supplier_id         INTEGER NOT NULL REFERENCES suppliers(id),
  carrier_name        TEXT    NOT NULL,
  freight_charges     DOUBLE PRECISION NOT NULL CHECK (freight_charges >= 0),
  origin_charges      DOUBLE PRECISION NOT NULL CHECK (origin_charges >= 0),
  destination_charges DOUBLE PRECISION NOT NULL CHECK (destination_charges >= 0),
  total_amount        DOUBLE PRECISION NOT NULL CHECK (total_amount > 0),
  transit_time_days   INTEGER NOT NULL CHECK (transit_time_days > 0),
  quote_validity      TEXT    NOT NULL,
  created_at          BIGINT  NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_bids_rfq ON bids (rfq_id, supplier_id, created_at);

CREATE TABLE IF NOT EXISTS activity_log (
  id         SERIAL PRIMARY KEY,
  rfq_id     INTEGER NOT NULL REFERENCES rfqs(id) ON DELETE CASCADE,
  type       TEXT    NOT NULL CHECK (type IN ('RFQ_CREATED', 'BID_SUBMITTED', 'TIME_EXTENDED')),
  message    TEXT    NOT NULL,
  details    JSONB,                                     -- amounts, old/new close time, reason
  created_at BIGINT  NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_activity_rfq ON activity_log (rfq_id, id);
