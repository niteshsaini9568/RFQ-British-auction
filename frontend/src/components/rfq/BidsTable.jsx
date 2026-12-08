import { money, dateOnly, dateTime } from '../../utils/format.js';
import { EmptyState } from '../ui/EmptyState.jsx';

/** Every bid ever submitted on the RFQ, cheapest first. */
export function BidsTable({ bids }) {
  if (!bids.length) return <EmptyState title="No bids yet" />;
  const sorted = [...bids].sort((a, b) => a.total_amount - b.total_amount || a.created_at - b.created_at);
  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr><th>Supplier</th><th>Carrier</th><th className="num">Total</th><th>Transit time</th><th>Quote valid until</th><th>Submitted at</th></tr>
        </thead>
        <tbody>
          {sorted.map((b) => (
            <tr key={b.id}>
              <td>{b.supplier_name}</td>
              <td>{b.carrier_name}</td>
              <td className="num">{money(b.total_amount)}</td>
              <td>{b.transit_time_days} days</td>
              <td>{dateOnly(b.quote_validity)}</td>
              <td className="muted">{dateTime(b.created_at)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
