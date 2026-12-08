import { money, dateOnly } from '../../utils/format.js';
import { EmptyState } from '../ui/EmptyState.jsx';

/** Each supplier's latest quote with its rank (L1 = lowest) and charge breakdown. */
export function RankingTable({ rows }) {
  if (!rows.length) return <EmptyState title="No bids yet" />;
  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr>
            <th>Rank</th><th>Supplier</th><th>Carrier</th>
            <th className="num">Freight</th><th className="num">Origin</th><th className="num">Destination</th><th className="num">Total</th>
            <th>Transit time</th><th>Quote valid until</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((b) => (
            <tr key={b.supplier_id} className={b.rank === 1 ? 'is-l1' : ''}>
              <td><span className={`badge ${b.rank === 1 ? 'badge-default' : 'badge-outline'}`}>L{b.rank}</span></td>
              <td className="medium">{b.supplier_name}</td>
              <td>{b.carrier_name}</td>
              <td className="num">{money(b.freight_charges)}</td>
              <td className="num">{money(b.origin_charges)}</td>
              <td className="num">{money(b.destination_charges)}</td>
              <td className="num medium">{money(b.total_amount)}</td>
              <td>{b.transit_time_days} days</td>
              <td>{dateOnly(b.quote_validity)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
