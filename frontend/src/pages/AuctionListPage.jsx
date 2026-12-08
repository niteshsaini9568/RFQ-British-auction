import { Plus } from 'lucide-react';
import { usePoll } from '../hooks/usePoll.js';
import { useNow } from '../hooks/useNow.js';
import { money, dateTime, countdown } from '../utils/format.js';
import { Page } from '../components/ui/Page.jsx';
import { Card } from '../components/ui/Card.jsx';
import { StatusBadge } from '../components/ui/StatusBadge.jsx';
import { EmptyState } from '../components/ui/EmptyState.jsx';

export default function AuctionListPage() {
  const { data, error, reload } = usePoll('/rfqs', 3000);
  const now = useNow();
  const newBtn = <a href="#/new" className="btn"><Plus aria-hidden="true" />Create RFQ</a>;

  return (
    <Page
      crumbs={[['Auctions']]}
      title="British Auctions"
      subtitle="Suppliers bid by lowering their price. A bid close to the end extends the auction, but never past the forced close time."
      actions={newBtn}
    >
      {error && !data && (
        <div className="alert" role="alert">Couldn’t load auctions: {error}. <button className="btn btn-outline" style={{ marginLeft: 8 }} onClick={reload}>Try again</button></div>
      )}
      {!data && !error && <div className="skeleton" />}

      {data && (
        <Card flush>
          {data.length === 0 ? (
            <EmptyState title="No auctions yet" action={newBtn}>Create an RFQ to start a British auction.</EmptyState>
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>RFQ name / ID</th>
                    <th className="num">Lowest bid</th>
                    <th>Bid close time</th>
                    <th>Forced close time</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {data.map((r) => (
                    <tr key={r.id} className="clickable" onClick={() => { window.location.hash = `#/rfq/${r.id}`; }}>
                      <td className="cell-lg">
                        <a href={`#/rfq/${r.id}`} className="medium" onClick={(e) => e.stopPropagation()}>{r.name}</a>
                        <div className="sub mono">{r.reference_id}</div>
                      </td>
                      <td className="num">{r.lowest_bid == null ? <span className="muted">No bids</span> : <span className="medium">{money(r.lowest_bid)}</span>}</td>
                      <td>
                        {dateTime(r.current_close_at)}
                        {r.extension_count > 0 && <div className="sub">Extended {r.extension_count}×</div>}
                        {r.status === 'Active' && <div className="sub">Closes in {countdown(r.current_close_at - now)}</div>}
                      </td>
                      <td>{dateTime(r.forced_close_at)}</td>
                      <td><StatusBadge status={r.status} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}
    </Page>
  );
}
