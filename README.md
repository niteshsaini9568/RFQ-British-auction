# RFQ British Auction

A Request for Quotation (RFQ) system with British auction bidding. Suppliers compete by lowering their quotes. A bid near the close time extends the auction, but never past the forced close time.

**Features**
- Create an RFQ with bid start, bid close, forced close and pickup date
- Auction configuration: trigger window (X), extension duration (Y) and one of three extension triggers
- Quote submission: carrier, freight / origin / destination charges, transit time, quote validity
- Auction listing: lowest bid, current and forced close time, status (Active / Closed / Force Closed)
- Auction details: ranking (L1, L2, …), all bids sorted by price, configuration, and an activity log with the reason for every extension
- Success metrics: bids per RFQ and price improvement, extended vs non-extended auctions

| Deliverable | Location |
|---|---|
| High-level design + architecture diagram | [docs/HLD.md](docs/HLD.md) |
| Database schema | [docs/SCHEMA.md](docs/SCHEMA.md) · [backend/src/db/schema.sql](backend/src/db/schema.sql) |
| Backend | [backend/](backend/): Node.js 22, Express 5, PostgreSQL |
| Frontend | [frontend/](frontend/): React 19, Vite |

## Project structure

```
.
├── backend/
│   ├── src/
│   │   ├── server.js            # entry point
│   │   ├── app.js               # Express app: middleware + routes
│   │   ├── config.js            # environment configuration
│   │   ├── routes/              # HTTP routes (/api/rfqs)
│   │   ├── middleware/          # CORS, error handling
│   │   ├── services/            # use cases: create RFQ, submit bid, listing, details
│   │   ├── domain/              # auction rules and success metrics (pure functions, no I/O)
│   │   ├── db/                  # connection, schema.sql, demo seed
│   │   └── utils/               # error types
│   └── test/
│       ├── unit/                # auction rules
│       └── integration/         # service + database, HTTP API
├── frontend/
│   ├── src/
│   │   ├── pages/               # Auction list, Create RFQ, RFQ details, Success metrics
│   │   ├── components/          # ui/ (generic) and rfq/ (ranking, bids, bid form, activity log)
│   │   ├── api/                 # backend client
│   │   ├── hooks/               # polling, clock, hash routing
│   │   ├── utils/ constants/    # formatting, form validation, trigger labels
│   │   └── styles/
│   └── test/
├── docs/                        # HLD, schema, assignment brief
└── render.yaml                  # Render blueprint (API + PostgreSQL)
```

## Getting started

Requires Node.js 22+. No database server is needed locally: without `DATABASE_URL` the backend runs an embedded PostgreSQL (PGlite) and stores data in `backend/pgdata/`.

```bash
# Backend: http://localhost:4000
cd backend
npm install
npm run dev        # loads demo data on first run; `npm run seed` resets it

# Frontend: http://localhost:5173 (proxies /api to the backend)
cd frontend
npm install
npm run dev
```

### Environment variables

| App | Variable | Purpose |
|---|---|---|
| backend | `DATABASE_URL` | PostgreSQL connection string. Required in production. |
| backend | `CORS_ORIGIN` | Frontend origin(s) allowed to call the API, comma-separated. |
| backend | `PORT` | Listen port (default 4000). |
| frontend | `VITE_API_URL` | Backend base URL in production. Empty in development. |

See `backend/.env.example` and `frontend/.env.example`.

## API

| Method | Path | Description |
|---|---|---|
| GET | `/api/health` | Health check |
| GET | `/api/rfqs` | All auctions with lowest bid, close times and status |
| POST | `/api/rfqs` | Create an RFQ |
| GET | `/api/rfqs/:id` | RFQ details: ranking, bids, configuration, activity log |
| POST | `/api/rfqs/:id/bids` | Submit a quote; returns the rank and any extension |
| GET | `/api/metrics` | Success metrics: bids per RFQ and price drop, extended vs not extended |

Validation errors return `400` with `{ error, errors[] }`; unknown records return `404`.

## Tests

```bash
cd backend  && npm test   # unit (auction rules) + integration (service, database, HTTP API)
cd frontend && npm test   # utilities, API client, every page against a mocked API
```

Set `TEST_DATABASE_URL` to run the backend integration tests against a PostgreSQL server instead of the embedded one.

## Deployment

The frontend is deployed on **Vercel** and the backend + database on **Render**. See [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).

## Key rules

- Trigger window: a bid at time `t` counts when `close − X ≤ t < close`. Extension: `close = min(close + Y, forced_close)`.
- Triggers: **bid received**, **any supplier rank change**, **lowest bidder (L1) change**.
- A supplier may only lower their own quote. Ranking uses each supplier's latest quote; on equal prices, the earlier quote wins.
- Status: Scheduled → Active → Closed, or **Force Closed** when the auction ran until the forced close time.
- Assumptions: no authentication (a supplier is identified by name, case-insensitive); price = freight + origin + destination charges, in ₹.
