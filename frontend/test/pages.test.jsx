// Component/module tests: each page rendered against a mocked API.
import { describe, test, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import CreateRfqPage from '../src/pages/CreateRfqPage.jsx';
import AuctionListPage from '../src/pages/AuctionListPage.jsx';
import RfqDetailsPage from '../src/pages/RfqDetailsPage.jsx';
import MetricsPage from '../src/pages/MetricsPage.jsx';
import { BidForm } from '../src/components/rfq/BidForm.jsx';
import { validateRfqForm as validate } from '../src/utils/validateRfqForm.js';
import App from '../src/App.jsx';

const M = 60_000;
const NOW = Date.now();
const ok = (body) => ({ ok: true, json: async () => body });
const fail = (errors) => ({ ok: false, status: 400, json: async () => ({ error: errors.join('; '), errors }) });
let fetchMock;
beforeEach(() => { fetchMock = vi.fn(); vi.stubGlobal('fetch', fetchMock); window.location.hash = ''; });
afterEach(() => vi.unstubAllGlobals());

const rfq = (o = {}) => ({
  id: 7, name: 'Mumbai → Delhi', reference_id: 'RFQ-7', pickup_date: '2026-12-20',
  bid_start_at: NOW - 30 * M, bid_close_at: NOW + 10 * M, current_close_at: NOW + 15 * M, forced_close_at: NOW + 30 * M,
  trigger_window_minutes: 10, extension_minutes: 5, trigger_type: 'L1_CHANGE',
  status: 'Active', lowest_bid: 900, lowest_bidder: 'Bravo', bid_count: 3, supplier_count: 2, extension_count: 1, ...o,
});
const bidRow = (id, supplier_id, supplier_name, total, rank) => ({
  id, supplier_id, supplier_name, carrier_name: `${supplier_name} Co`, freight_charges: total - 100, origin_charges: 60, destination_charges: 40,
  total_amount: total, transit_time_days: 3, quote_validity: '2026-12-31', created_at: NOW - id * M, rank,
});

describe('Create RFQ: validate()', () => {
  const base = {
    name: 'x', reference_id: 'r', pickup_date: '2026-12-20', bid_start_at: '2026-12-08T17:00', bid_close_at: '2026-12-08T18:00',
    forced_close_at: '2026-12-08T18:30', trigger_window_minutes: 10, extension_minutes: 5,
  };
  test('valid', () => expect(validate(base)).toEqual({}));
  test('forced close must be later than bid close', () => {
    expect(validate({ ...base, forced_close_at: '2026-12-08T18:00' }).forced_close_at).toMatch(/later than bid close/);
  });
  test('close must be after start', () => expect(validate({ ...base, bid_close_at: '2026-12-08T16:00' }).bid_close_at).toBeTruthy());
  test('X/Y must be whole minutes >= 1', () => {
    const e = validate({ ...base, trigger_window_minutes: '0', extension_minutes: '1.5' });
    expect(Object.keys(e).sort()).toEqual(['extension_minutes', 'trigger_window_minutes']);
  });
});

describe('Create RFQ page', () => {
  test('blocks submit and shows inline errors when forced close <= bid close', () => {
    render(<CreateRfqPage />);
    fireEvent.change(screen.getByLabelText(/RFQ name/), { target: { value: 'Lane' } });
    fireEvent.change(screen.getByLabelText(/Forced bid close/), { target: { value: screen.getByLabelText(/^Bid close/).value } });
    fireEvent.click(screen.getByRole('button', { name: 'Create RFQ' }));
    expect(screen.getByText('Must be later than bid close time')).toBeTruthy();
    expect(fetchMock).not.toHaveBeenCalled();
  });
  test('submits ISO times + numeric X/Y + trigger, then navigates to details', async () => {
    fetchMock.mockResolvedValue(ok({ id: 42 }));
    render(<CreateRfqPage />);
    fireEvent.change(screen.getByLabelText(/RFQ name/), { target: { value: 'Lane' } });
    fireEvent.change(screen.getByLabelText(/Trigger window/), { target: { value: '7' } });
    fireEvent.click(screen.getByLabelText('Any supplier rank change in last X minutes'));
    fireEvent.click(screen.getByRole('button', { name: 'Create RFQ' }));
    await waitFor(() => expect(window.location.hash).toBe('#/rfq/42'));
    const body = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(body).toMatchObject({ name: 'Lane', trigger_window_minutes: 7, extension_minutes: 5, trigger_type: 'ANY_RANK_CHANGE' });
    expect(body).not.toHaveProperty('is_british');
    expect(body.bid_close_at).toMatch(/Z$/);
    expect(Date.parse(body.forced_close_at)).toBeGreaterThan(Date.parse(body.bid_close_at));
  });
  test('shows server validation errors', async () => {
    fetchMock.mockResolvedValue(fail(['Reference ID "X" already exists']));
    render(<CreateRfqPage />);
    fireEvent.change(screen.getByLabelText(/RFQ name/), { target: { value: 'Lane' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create RFQ' }));
    expect(await screen.findByText('Reference ID "X" already exists')).toBeTruthy();
  });
});

describe('Auction listing page', () => {
  const rows = [
    rfq(),
    rfq({ id: 8, name: 'Chennai → Bengaluru', reference_id: 'RFQ-8', status: 'Force Closed', lowest_bid: null, lowest_bidder: null, extension_count: 0 }),
  ];
  test('shows name/ID, lowest bid, close times, status for every auction', async () => {
    fetchMock.mockResolvedValue(ok(rows));
    render(<AuctionListPage />);
    expect(await screen.findByText('Mumbai → Delhi')).toBeTruthy();
    const row = screen.getByText('Mumbai → Delhi').closest('tr');
    expect(within(row).getByText('RFQ-7')).toBeTruthy();
    expect(within(row).getByText('₹900.00')).toBeTruthy();
    expect(within(row).getByText('Active')).toBeTruthy();
    expect(within(row).getByText('Extended 1×')).toBeTruthy();
    expect(within(row).getByText(/Closes in/)).toBeTruthy();
    const closed = screen.getByText('Chennai → Bengaluru').closest('tr');
    expect(within(closed).getByText('Force Closed')).toBeTruthy();
    expect(within(closed).getByText('No bids')).toBeTruthy();
    expect(screen.getAllByRole('columnheader').map((h) => h.textContent))
      .toEqual(['RFQ name / ID', 'Lowest bid', 'Bid close time', 'Forced close time', 'Status']);
    expect(fetchMock.mock.calls[0][0]).toBe('/api/rfqs');
  });
  test('empty state links to the create form', async () => {
    fetchMock.mockResolvedValue(ok([]));
    render(<AuctionListPage />);
    expect(await screen.findByText('No auctions yet')).toBeTruthy();
    expect(screen.getAllByRole('link', { name: /Create RFQ/ }).every((a) => a.getAttribute('href') === '#/new')).toBe(true);
  });
  test('shows real API errors (a down server keeps loading instead, see serverWakeup.test)', async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 400, json: async () => ({ error: 'Bad request' }) });
    render(<AuctionListPage />);
    expect(await screen.findByText(/Couldn’t load auctions/)).toBeTruthy();
  });
});

describe('Auction details page', () => {
  const detail = rfq({
    server_time: NOW,
    ranking: [bidRow(2, 2, 'Bravo', 900, 1), bidRow(1, 1, 'Alpha', 1000, 2)],
    bids: [bidRow(3, 1, 'Alpha', 1100), bidRow(1, 1, 'Alpha', 1000), bidRow(2, 2, 'Bravo', 900)],
    activity: [
      { id: 3, type: 'TIME_EXTENDED', message: 'server text', details: { from: NOW, to: NOW + 5 * M, reason: 'L1 changed (Alpha → Bravo)', capped: true }, created_at: NOW - M },
      { id: 2, type: 'BID_SUBMITTED', message: 'Bravo bid 900.00 (now L1)', created_at: NOW - 2 * M },
      { id: 1, type: 'RFQ_CREATED', message: 'RFQ created.', created_at: NOW - 30 * M },
    ],
  });

  test('ranking L1/L2 with quote details, config X/Y, activity log with extension reason', async () => {
    fetchMock.mockResolvedValue(ok(detail));
    render(<RfqDetailsPage id={7} />);
    await screen.findByRole('heading', { level: 1, name: /Mumbai → Delhi/ });
    const ranking = screen.getByRole('heading', { name: 'Supplier ranking' }).closest('.card');
    const rankRows = within(ranking).getAllByRole('row').slice(1);
    expect(rankRows.map((r) => within(r).getAllByRole('cell')[0].textContent)).toEqual(['L1', 'L2']);
    expect(within(rankRows[0]).getByText('Bravo')).toBeTruthy();
    expect(within(rankRows[0]).getByText('Bravo Co')).toBeTruthy();
    expect(within(rankRows[0]).getByText('₹800.00')).toBeTruthy(); // freight
    expect(within(rankRows[0]).getByText('3 days')).toBeTruthy();

    expect(screen.getByText('Trigger window (X)', { selector: 'dt' }).nextSibling.textContent).toBe('10 min');
    expect(screen.getByText('Extension duration (Y)').nextSibling.textContent).toBe('5 min');
    expect(screen.getByText('Lowest bidder (L1) change in last X minutes')).toBeTruthy();
    expect(screen.getByText(/Reason: L1 changed \(Alpha → Bravo\) \(stopped at forced close time\)/)).toBeTruthy();
    expect(screen.queryByText('server text')).toBeNull(); // rendered locally from details, not the UTC server string
    expect(screen.getByText('Time extended')).toBeTruthy();
    expect(screen.getByText('Bravo bid 900.00 (now L1)')).toBeTruthy(); // falls back to server message when details are missing
    expect(screen.getByLabelText('time remaining')).toBeTruthy();
  });
  test('all bids table is sorted by price', async () => {
    fetchMock.mockResolvedValue(ok(detail));
    render(<RfqDetailsPage id={7} />);
    const allBids = (await screen.findByRole('heading', { name: /All bids/ })).closest('.card');
    const totals = within(allBids).getAllByRole('row').slice(1).map((r) => within(r).getAllByRole('cell')[2].textContent);
    expect(totals).toEqual(['₹900.00', '₹1,000.00', '₹1,100.00']);
  });
  test('bid form shown while the auction is active', async () => {
    fetchMock.mockResolvedValue(ok(detail));
    render(<RfqDetailsPage id={7} />);
    expect(await screen.findByRole('form', { name: 'Submit a quote' })).toBeTruthy();
  });
  test('bid form hidden once the auction is closed', async () => {
    fetchMock.mockResolvedValue(ok({ ...detail, status: 'Closed' }));
    render(<RfqDetailsPage id={7} />);
    await screen.findByRole('heading', { level: 1, name: /Mumbai → Delhi/ });
    expect(screen.queryByRole('form', { name: 'Submit a quote' })).toBeNull();
  });
  test('404 shows error with a way back', async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 404, json: async () => ({ error: 'RFQ 7 not found' }) });
    render(<RfqDetailsPage id={7} />);
    expect(await screen.findByText(/RFQ 7 not found/)).toBeTruthy();
  });
});

describe('Bid form', () => {
  const fill = () => {
    for (const [label, v] of [['Supplier name', 'Charlie'], ['Carrier name', 'C Co'], ['Transit time (days)', '2'],
      ['Freight charges', '700'], ['Origin charges', '100.5'], ['Destination charges', '49.5']]) {
      fireEvent.change(screen.getByLabelText(label), { target: { value: v } });
    }
  };
  test('live total = freight + origin + destination', () => {
    render(<BidForm rfq={rfq()} />);
    fill();
    expect(screen.getByTestId('bid-total').textContent).toBe('₹850.00');
  });
  test('success shows rank and the extension that was triggered', async () => {
    fetchMock.mockResolvedValue(ok({ rank: 1, extension: { extended: true, newCloseAt: NOW + 20 * M, reason: 'L1 changed (Bravo → Charlie)' } }));
    const onDone = vi.fn();
    render(<BidForm rfq={rfq()} onSubmitted={onDone} />);
    fill();
    fireEvent.click(screen.getByRole('button', { name: 'Submit bid' }));
    expect(await screen.findByText(/Bid submitted\. Your rank: L1\. Auction extended to .* \(L1 changed \(Bravo → Charlie\)\)/)).toBeTruthy();
    expect(onDone).toHaveBeenCalled();
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toMatchObject({ supplier_name: 'Charlie', freight_charges: '700' });
    expect(screen.getByLabelText('Supplier name').value).toBe('Charlie'); // kept for the next bid
    expect(screen.getByLabelText('Freight charges').value).toBe('');
  });
  test('server rejection is shown', async () => {
    fetchMock.mockResolvedValue(fail(['New bid must be lower than your current bid (850)']));
    render(<BidForm rfq={rfq()} />);
    fill();
    fireEvent.click(screen.getByRole('button', { name: 'Submit bid' }));
    expect(await screen.findByText(/must be lower than your current bid/)).toBeTruthy();
  });
});

describe('Success metrics page', () => {
  test('compares extended and non-extended auctions, and lists each RFQ', async () => {
    fetchMock.mockResolvedValue(ok({
      extended: { rfqs: 1, avg_bids_per_rfq: 3, avg_price_drop_pct: 10, avg_saved_after_original_close_pct: 5.26 },
      not_extended: { rfqs: 2, avg_bids_per_rfq: 1, avg_price_drop_pct: 2 },
      rfqs: [{ id: 1, reference_id: 'RFQ-1', name: 'Lane 1', status: 'Closed', extended: true, extension_count: 1, bid_count: 3,
        first_bid: 1000, lowest_bid: 900, price_drop_pct: 10, saved_after_original_close_pct: 5.26 }],
    }));
    render(<MetricsPage />);
    const row = (label) => within(screen.getByText(label).closest('tr')).getAllByRole('cell').map((c) => c.textContent);
    await screen.findByText('Average bids per RFQ');
    expect(row('Average bids per RFQ')).toEqual(['Average bids per RFQ', '3', '1']);
    expect(row('Average price drop (first bid → lowest bid)')).toEqual(['Average price drop (first bid → lowest bid)', '10.00%', '2.00%']);
    expect(row('Extra saving after the original close time')[1]).toBe('5.26%');
    expect(screen.getByRole('link', { name: 'Lane 1' }).getAttribute('href')).toBe('#/rfq/1');
    expect(fetchMock.mock.calls[0][0]).toBe('/api/metrics');
  });
});

describe('App routing', () => {
  test('hash routes render the right page', async () => {
    fetchMock.mockResolvedValue(ok([]));
    render(<App />);
    expect(screen.getByRole('heading', { name: 'British Auctions' })).toBeTruthy();
    window.location.hash = '#/new';
    window.dispatchEvent(new HashChangeEvent('hashchange'));
    expect(await screen.findByRole('heading', { level: 1, name: 'Create RFQ' })).toBeTruthy();
    window.location.hash = '#/unknown'; // unknown routes fall back to the listing
    window.dispatchEvent(new HashChangeEvent('hashchange'));
    expect(await screen.findByRole('heading', { name: 'British Auctions' })).toBeTruthy();
  });
});
