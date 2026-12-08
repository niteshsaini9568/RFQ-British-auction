import { CalendarClock, Lock, PlayCircle, TimerReset } from 'lucide-react';
import { usePoll } from '../hooks/usePoll.js';
import { useNow } from '../hooks/useNow.js';
import { TRIGGER_LABELS } from '../constants/triggers.js';
import { dateTime, dateOnly, timeOnly, countdown } from '../utils/format.js';
import { Page } from '../components/ui/Page.jsx';
import { Card } from '../components/ui/Card.jsx';
import { StatCard } from '../components/ui/StatCard.jsx';
import { StatusBadge } from '../components/ui/StatusBadge.jsx';
import { RankingTable } from '../components/rfq/RankingTable.jsx';
import { BidsTable } from '../components/rfq/BidsTable.jsx';
import { BidForm } from '../components/rfq/BidForm.jsx';
import { ActivityLog } from '../components/rfq/ActivityLog.jsx';

export default function RfqDetailsPage({ id }) {
  const { data: rfq, error, reload } = usePoll(`/rfqs/${id}`, 2000);
  const now = useNow();
  if (error && !rfq) {
    return (
      <Page crumbs={[['Auctions', '#/'], ['Not found']]} title="RFQ not found">
        <div className="alert" role="alert">Couldn’t load this RFQ: {error}. <a href="#/" className="link">Back to auctions</a></div>
      </Page>
    );
  }
  if (!rfq) return <Page crumbs={[['Auctions', '#/'], ['Loading']]} title="Loading…"><div className="skeleton" /></Page>;

  const timeLeft = rfq.status === 'Scheduled' ? ['Starts in', countdown(rfq.bid_start_at - now)]
    : rfq.status === 'Active' ? ['Time left', countdown(rfq.current_close_at - now)]
    : ['Bidding', 'Closed'];

  return (
    <Page
      crumbs={[['Auctions', '#/'], [rfq.reference_id]]}
      title={<>{rfq.name}<StatusBadge status={rfq.status} /></>}
      subtitle={<><span className="mono">{rfq.reference_id}</span> · Pickup {dateOnly(rfq.pickup_date)}</>}
    >
      <div className="grid-kpi">
        <StatCard label={timeLeft[0]} icon={TimerReset} value={<span aria-label="time remaining">{timeLeft[1]}</span>} />
        <StatCard label="Bid start" icon={PlayCircle} value={dateTime(rfq.bid_start_at)} />
        <StatCard label="Bid close" icon={CalendarClock} value={dateTime(rfq.current_close_at)}
          hint={rfq.extension_count ? `Extended ${rfq.extension_count}× from ${timeOnly(rfq.bid_close_at)}` : undefined} />
        <StatCard label="Forced close" icon={Lock} value={dateTime(rfq.forced_close_at)} />
      </div>

      <div className="split">
        <div className="stack">
          <Card title="Supplier ranking" description="Latest quote from each supplier, lowest price first." flush>
            <RankingTable rows={rfq.ranking} />
          </Card>
          {rfq.status === 'Active' && <BidForm rfq={rfq} onSubmitted={reload} />}
          <Card title="All bids" description="Every bid submitted, sorted by price." flush>
            <BidsTable bids={rfq.bids} />
          </Card>
        </div>

        <div className="stack">
          <Card title="Auction configuration">
            <dl className="kv">
              <dt>Trigger window (X)</dt><dd>{rfq.trigger_window_minutes} min</dd>
              <dt>Extension duration (Y)</dt><dd>{rfq.extension_minutes} min</dd>
              <dt>Extension trigger</dt><dd>{TRIGGER_LABELS[rfq.trigger_type]}</dd>
            </dl>
          </Card>
          <Card title="Activity log" description="Newest first.">
            <ActivityLog items={rfq.activity} />
          </Card>
        </div>
      </div>
    </Page>
  );
}
