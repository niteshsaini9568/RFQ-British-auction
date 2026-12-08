import { useState } from 'react';
import { api } from '../../api/client.js';
import { money, dateTime } from '../../utils/format.js';
import { Card } from '../ui/Card.jsx';

const CHARGES = ['freight_charges', 'origin_charges', 'destination_charges'];

const emptyBid = () => ({
  supplier_name: '', carrier_name: '', freight_charges: '', origin_charges: '', destination_charges: '', transit_time_days: '',
  quote_validity: new Date(Date.now() + 14 * 864e5).toISOString().slice(0, 10),
});

/** Quote submission form. Keeps supplier and carrier after a successful bid so the supplier can bid again. */
export function BidForm({ rfq, onSubmitted }) {
  const [form, setForm] = useState(emptyBid);
  const [message, setMessage] = useState(null);
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const total = CHARGES.reduce((sum, k) => sum + (Number(form[k]) || 0), 0);

  const input = (k, label, props = {}) => (
    <label className="field">
      <span className="field-label">{label}</span>
      <input className="input" value={form[k]} onChange={set(k)} required {...props} />
    </label>
  );

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    try {
      const out = await api(`/rfqs/${rfq.id}/bids`, form);
      const extension = out.extension.extended
        ? ` Auction extended to ${dateTime(out.extension.newCloseAt)} (${out.extension.reason}).` : '';
      setMessage({ ok: true, text: `Bid submitted. Your rank: L${out.rank}.${extension}` });
      setForm({ ...emptyBid(), supplier_name: form.supplier_name, carrier_name: form.carrier_name });
      onSubmitted?.();
    } catch (err) {
      setMessage({ ok: false, text: err.errors.join(' ') });
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} aria-label="Submit a quote">
      <Card
        title="Submit a quote"
        description="Your new bid must be lower than your previous one."
        footer={(
          <div className="row-between" style={{ width: '100%' }}>
            <div className="total-line">
              Total<strong data-testid="bid-total">{money(total)}</strong>
              {rfq.lowest_bid != null && <>Current lowest bid: {money(rfq.lowest_bid)}</>}
            </div>
            <button className="btn" disabled={busy}>{busy ? 'Submitting…' : 'Submit bid'}</button>
          </div>
        )}
      >
        <div className="stack">
          <div className="grid-3">
            {input('supplier_name', 'Supplier name')}
            {input('carrier_name', 'Carrier name')}
            {input('transit_time_days', 'Transit time (days)', { type: 'number', min: 1, step: 1 })}
            {input('freight_charges', 'Freight charges', { type: 'number', min: 0, step: '0.01' })}
            {input('origin_charges', 'Origin charges', { type: 'number', min: 0, step: '0.01' })}
            {input('destination_charges', 'Destination charges', { type: 'number', min: 0, step: '0.01' })}
            {input('quote_validity', 'Quote valid until', { type: 'date' })}
          </div>
          {message && <div className={message.ok ? 'notice' : 'alert'} role="status">{message.text}</div>}
        </div>
      </Card>
    </form>
  );
}
