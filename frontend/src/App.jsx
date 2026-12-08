import { ChartColumn, Gavel, LayoutList, Plus } from 'lucide-react';
import { useHashRoute } from './hooks/useHashRoute.js';
import AuctionListPage from './pages/AuctionListPage.jsx';
import CreateRfqPage from './pages/CreateRfqPage.jsx';
import RfqDetailsPage from './pages/RfqDetailsPage.jsx';
import MetricsPage from './pages/MetricsPage.jsx';

const NAV = [
  { key: 'auctions', href: '#/', label: 'Auctions', Icon: LayoutList },
  { key: 'new', href: '#/new', label: 'Create RFQ', Icon: Plus },
  { key: 'metrics', href: '#/metrics', label: 'Success metrics', Icon: ChartColumn },
];

export default function App() {
  const route = useHashRoute();
  const detail = route.match(/^\/rfq\/(\d+)$/);
  const page = detail ? <RfqDetailsPage id={Number(detail[1])} />
    : route === '/new' ? <CreateRfqPage />
    : route === '/metrics' ? <MetricsPage />
    : <AuctionListPage />;
  const section = route === '/new' ? 'new' : route === '/metrics' ? 'metrics' : 'auctions';

  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="sidebar-header">
          <a href="#/" className="brand">
            <span className="brand-mark"><Gavel aria-hidden="true" /></span>
            <span className="brand-text"><strong>RFQ Auctions</strong><span>British auction</span></span>
          </a>
        </div>
        <div className="sidebar-sep" />
        <div className="sidebar-group">
          <nav aria-label="Main">
            <ul className="sidebar-menu">
              {NAV.map(({ key, href, label, Icon }) => (
                <li key={key}>
                  <a href={href} className="sidebar-item" aria-current={section === key ? 'page' : undefined}><Icon aria-hidden="true" />{label}</a>
                </li>
              ))}
            </ul>
          </nav>
        </div>
      </aside>
      <div className="main">{page}</div>
    </div>
  );
}
