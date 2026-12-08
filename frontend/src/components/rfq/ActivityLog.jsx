import { Gavel, PlusCircle, TimerReset } from 'lucide-react';
import { money, timeOnly } from '../../utils/format.js';

/** Bid submissions and time extensions (with reason), newest first. */
export function ActivityLog({ items }) {
  return <ol className="feed">{items.map((a) => <ActivityItem key={a.id} item={a} />)}</ol>;
}

function ActivityItem({ item }) {
  const d = item.details;
  let className = '';
  let Icon = PlusCircle;
  let title = item.message;
  let text = '';

  if (item.type === 'TIME_EXTENDED' && d) {
    className = 'ext';
    Icon = TimerReset;
    title = 'Time extended';
    text = `${timeOnly(d.from)} → ${timeOnly(d.to)}. Reason: ${d.reason}${d.capped ? ' (stopped at forced close time)' : ''}`;
  } else if (item.type === 'BID_SUBMITTED' && d) {
    Icon = Gavel;
    title = `${d.supplier} bid ${money(d.total)}`;
    text = `Rank L${d.rank}${d.previous != null ? `, previous bid ${money(d.previous)}` : ''}`;
  } else if (item.type === 'RFQ_CREATED') {
    title = 'RFQ created';
  }

  return (
    <li className={className}>
      <span className="feed-icon"><Icon aria-hidden="true" /></span>
      <div className="feed-body">
        <div className="feed-title"><span>{title}</span><span className="feed-time">{timeOnly(item.created_at)}</span></div>
        {text && <div className="feed-text">{text}</div>}
      </div>
    </li>
  );
}
