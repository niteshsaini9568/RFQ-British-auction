import { usePoll } from '../hooks/usePoll.js';
import { money, percent } from '../utils/format.js';
import { Page } from '../components/ui/Page.jsx';
import { Card } from '../components/ui/Card.jsx';
import { StatusBadge } from '../components/ui/StatusBadge.jsx';

const show = (v) => (v == null ? '—' : v);

/** Success metrics (assignment section 4): do extensions bring more bids and better final prices? */
export default function MetricsPage() {
  const { data: m, error } = usePoll('/metrics', 5000);
  const crumbs = [['Success metrics']];
  if (error && !m) return <Page crumbs={crumbs} title="Success metrics"><div className="alert" role="alert">Couldn’t load metrics: {error}</div></Page>;
  if (!m) return <Page crumbs={crumbs} title="Success metrics"><div className="skeleton" /></Page>;

  const comparison = [
    ['Auctions', m.extended.rfqs, m.not_extended.rfqs],
    ['Average bids per RFQ', show(m.extended.avg_bids_per_rfq), show(m.not_extended.avg_bids_per_rfq)],
    ['Average price drop (first bid → lowest bid)', percent(m.extended.avg_price_drop_pct), percent(m.not_extended.avg_price_drop_pct)],
    ['Extra saving after the original close time', percent(m.extended.avg_saved_after_original_close_pct), '—'],
  ];

  return (
    <Page crumbs={crumbs} title="Success metrics" subtitle="Bids per RFQ and final prices, for auctions that were extended compared with auctions that were not.">
      <Card title="Extended vs not extended" flush>
        <div className="table-wrap">
          <table>
            <thead><tr><th>Metric</th><th className="num">Extended auctions</th><th className="num">Not extended</th></tr></thead>
            <tbody>
              {comparison.map(([label, extended, notExtended]) => (
                <tr key={label}><td>{label}</td><td className="num medium">{extended}</td><td className="num">{notExtended}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <Card title="By RFQ" flush>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>RFQ</th><th>Status</th><th className="num">Bids</th><th className="num">Extensions</th>
                <th className="num">First bid</th><th className="num">Lowest bid</th><th className="num">Price drop</th>
              </tr>
            </thead>
            <tbody>
              {m.rfqs.map((r) => (
                <tr key={r.id}>
                  <td className="cell-lg"><a href={`#/rfq/${r.id}`} className="medium">{r.name}</a><div className="sub mono">{r.reference_id}</div></td>
                  <td><StatusBadge status={r.status} /></td>
                  <td className="num">{r.bid_count}</td>
                  <td className="num">{r.extension_count}</td>
                  <td className="num">{money(r.first_bid)}</td>
                  <td className="num medium">{money(r.lowest_bid)}</td>
                  <td className="num">{percent(r.price_drop_pct)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </Page>
  );
}
