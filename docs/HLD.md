# High-Level Design: British Auction in an RFQ System

## 1. Goals and how the design serves them

| Business objective | Where it is handled |
|---|---|
| Transparent, fair competition | Open ranking (L1, L2, …) and an activity log for every bid and extension, visible on the details page |
| Prevent last-minute manipulation | Auto-extension when activity lands in the last **X** minutes (configurable trigger) |
| Encourage participation | Extensions give rivals time to respond; live countdown on the details page |
| Better final pricing | A supplier may only **lower** their own quote; ranking is by total landed cost |
| Hard deadline | **Forced close** caps every extension (validated in code **and** enforced by a DB `CHECK`) |

**Success metrics** (`GET /api/metrics`, *Success metrics* page, computed in `domain/metrics.js`):
- **Bids per RFQ:** average for auctions that were extended vs auctions that were not, plus the bids placed after the original close time.
- **Final prices:** average price drop from the first bid to the lowest bid, extended vs not extended, and the extra saving won after the original close time (lowest bid at the original close → final lowest bid).

## 2. Architecture

```mermaid
flowchart LR
  subgraph Vercel["Vercel (static hosting)"]
    UI["React SPA<br/>listing · create RFQ · details + bid form · success metrics"]
  end
  UI -- "REST/JSON over HTTPS (polls every 2–3 s)<br/>VITE_API_URL" --> API

  subgraph Render["Render web service (Node.js)"]
    API["routes/rfq.routes.js<br/>+ CORS, error middleware"] --> SVC["services/rfq.service.js<br/>transactions · persistence"]
    SVC --> ENG["domain/auction.js (pure)<br/>rank · trigger · extend · cap · status · validation"]
    CLK(("clock()")) -.injected.-> SVC
  end
  SVC -- "pg (DATABASE_URL)" --> DB[("Render PostgreSQL<br/>rfqs · suppliers · bids · activity_log")]
```

**Layers**

| Layer | Responsibility | Why separate |
|---|---|---|
| `domain/auction.js`, `domain/metrics.js` | Pure functions: `rankBids`, `isTriggered`, `evaluateExtension`, `auctionStatus`, `validateRfq`, `validateBid`, `computeMetrics` | All business rules in one place, with no I/O, so they can be tested exhaustively with fixed times |
| `services/rfq.service.js` | Reads state, calls the engine, writes bid + log + new close time in **one transaction** | Atomic bid processing; the clock is injected so whole auctions can be simulated in tests |
| `routes/`, `middleware/`, `app.js` | HTTP mapping, CORS, error → status codes (400 / 404 / 500) | Thin; tested over real HTTP |
| `db/` | Connection (`pg` in production, embedded PGlite locally), schema, demo seed | Same SQL everywhere; no local database server needed |
| Frontend | Listing, create form, details (ranking, quotes, config, activity log, countdown) | Polls the API; validation mirrors the server's for instant feedback, and the server stays authoritative |

## 3. Core flow: submitting a bid

```mermaid
sequenceDiagram
  participant S as Supplier (UI)
  participant A as API
  participant V as Service (tx)
  participant E as Engine
  participant DB as Postgres
  S->>A: POST /api/rfqs/:id/bids
  A->>V: submitBid(id, quote)
  V->>DB: BEGIN; SELECT rfq FOR UPDATE; load bids
  V->>E: before = rankBids(bids)
  V->>E: validateBid(quote, rfq, now, previous)
  alt invalid (closed / not lower than own bid / bad data)
    V->>DB: ROLLBACK
    A-->>S: 400 + error list
  else valid
    V->>DB: upsert supplier, INSERT bid, log BID_SUBMITTED
    V->>E: after = rankBids(bids + new)
    V->>E: evaluateExtension(rfq, now, before, after)
    opt in last X min AND trigger met AND close < forced
      V->>DB: UPDATE current_close_at = min(close + Y, forced); log TIME_EXTENDED + reason
    end
    V->>DB: COMMIT
    A-->>S: 201 {rank, extension, rfq}
  end
```

## 4. Auction rules (exact semantics)

- **Trigger window:** a bid at time `t` is in the window when `current_close − X ≤ t < current_close`. The window moves with each extension.
- **Extension:** `new_close = min(current_close + Y, forced_close)`. The 6:00 → 6:05 example from the spec adds Y to the *close time*, not to the bid time. Extensions chain.
- **Triggers** (one per RFQ, chosen at creation):
  - `BID_RECEIVED`: any accepted bid.
  - `ANY_RANK_CHANGE`: the ordered list of suppliers changed. A new entrant counts, since the ranking list changed. A supplier lowering their price without moving does not count.
  - `L1_CHANGE`: the lowest-priced supplier is different. The first-ever bid counts, since L1 goes from none to that supplier.
  - These form a hierarchy: an L1 change implies a rank change, which implies a bid received.
- **Ranking:** each supplier's *latest* bid, ascending by total (`freight + origin + destination`). On a tie, the earlier bid wins.
- **Bidding allowed** when `bid_start ≤ now < current_close`. A supplier's new bid must be **strictly lower** than their own previous bid.
- **Status** is derived from time, so no scheduler is needed: `Scheduled` before the start, `Active` until `current_close`, then `Force Closed` if `current_close == forced_close`, otherwise `Closed`.
- **Validation:** forced close must be later than bid close, which must be later than bid start. X and Y are integers ≥ 1. Bid close must be in the future at creation. Reference IDs are unique.

## 5. Consistency and concurrency

- Each bid runs read → rank → write → extend in one transaction that first locks the RFQ row (`SELECT … FOR UPDATE`). Bids on the same auction are serialized even across several server instances, so two near-simultaneous bids can never both read the same "before" ranking. A test fires 25 concurrent HTTP bids (also run against a real Postgres server) and checks that all of them are recorded with a consistent ranking.
- The forced-close cap is enforced twice: in the engine (`min(...)`) and by `CHECK (current_close_at <= forced_close_at)` in the schema.

## 6. Scaling path (deliberately not built)

| Today | When needed |
|---|---|
| Client polling (2 s) | Server-Sent Events / WebSocket push of bid + extension events (with Redis pub/sub across instances) |
| Status derived on read | A scheduled job to emit "auction closed" notifications or award workflows |
| Supplier typed by name | Auth (buyer and supplier roles), so suppliers only manage their own quotes |
