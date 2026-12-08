import { useState } from 'react';
import { api } from '../api/client.js';
import { TRIGGER_LABELS, TRIGGER_HELP } from '../constants/triggers.js';
import { toLocalInput } from '../utils/format.js';
import { validateRfqForm } from '../utils/validateRfqForm.js';
import { Page } from '../components/ui/Page.jsx';
import { Card } from '../components/ui/Card.jsx';

const M = 60_000;
const initialForm = () => {
  const start = Math.ceil(Date.now() / M) * M;
  return {
    name: '', reference_id: `RFQ-${Date.now().toString().slice(-6)}`,
    bid_start_at: toLocalInput(start), bid_close_at: toLocalInput(start + 30 * M), forced_close_at: toLocalInput(start + 45 * M),
    pickup_date: toLocalInput(start + 3 * 864e5).slice(0, 10),
    trigger_window_minutes: 10, extension_minutes: 5, trigger_type: 'L1_CHANGE',
  };
};

export default function CreateRfqPage() {
  const [form, setForm] = useState(initialForm);
  const [touched, setTouched] = useState(false);
  const [serverErrors, setServerErrors] = useState([]);
  const [busy, setBusy] = useState(false);
  const errors = validateRfqForm(form);
  const set = (k) => (ev) => setForm({ ...form, [k]: ev.target.value });

  // Called as a function (not <Field/>) so inputs keep focus across re-renders.
  const field = ({ k, label, help, ...input }) => {
    const err = touched && errors[k];
    return (
      <label className="field">
        <span className="field-label">{label}</span>
        <input className="input" value={form[k]} onChange={set(k)} aria-invalid={err ? 'true' : undefined} {...input} />
        {err ? <span className="field-error">{err}</span> : help && <span className="field-desc">{help}</span>}
      </label>
    );
  };

  async function submit(ev) {
    ev.preventDefault();
    setTouched(true);
    if (Object.keys(errors).length) return;
    setBusy(true);
    try {
      const iso = (k) => new Date(form[k]).toISOString();
      const created = await api('/rfqs', {
        ...form, bid_start_at: iso('bid_start_at'), bid_close_at: iso('bid_close_at'), forced_close_at: iso('forced_close_at'),
        trigger_window_minutes: +form.trigger_window_minutes, extension_minutes: +form.extension_minutes,
      });
      window.location.hash = `#/rfq/${created.id}`;
    } catch (e) {
      setServerErrors(e.errors);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Page crumbs={[['Auctions', '#/'], ['Create RFQ']]} title="Create RFQ" subtitle="Create an RFQ with British auction bidding.">
      <form onSubmit={submit} noValidate>
        <Card className="form-card" flush
          footer={<>
            <div style={{ flex: 1 }} />
            <a href="#/" className="btn btn-outline">Cancel</a>
            <button className="btn" disabled={busy}>{busy ? 'Creating…' : 'Create RFQ'}</button>
          </>}
        >
          <div className="form-section">
            <h2 className="card-title">RFQ details</h2>
            <div className="grid-2">
              {field({ k: 'name', label: 'RFQ name', placeholder: 'e.g. Mumbai to Delhi, 20 ton truck' })}
              {field({ k: 'reference_id', label: 'Reference ID' })}
              {field({ k: 'pickup_date', label: 'Pickup / service date', type: 'date' })}
            </div>
          </div>

          <div className="form-section">
            <h2 className="card-title">Bidding time</h2>
            <div className="grid-3">
              {field({ k: 'bid_start_at', label: 'Bid start', type: 'datetime-local' })}
              {field({ k: 'bid_close_at', label: 'Bid close', type: 'datetime-local' })}
              {field({ k: 'forced_close_at', label: 'Forced bid close', type: 'datetime-local', help: 'The auction never extends past this time.' })}
            </div>
          </div>

          <div className="form-section">
            <h2 className="card-title">Auction configuration</h2>
            <div className="stack" style={{ gap: 20 }}>
              <div className="grid-2">
                {field({ k: 'trigger_window_minutes', label: 'Trigger window (X minutes)', type: 'number', min: 1, step: 1, help: 'Activity in the last X minutes before close is checked.' })}
                {field({ k: 'extension_minutes', label: 'Extension duration (Y minutes)', type: 'number', min: 1, step: 1, help: 'Close time moves Y minutes later when triggered.' })}
              </div>
              <fieldset style={{ border: 0, padding: 0, margin: 0 }}>
                <legend className="field-label" style={{ marginBottom: 8 }}>Extension trigger</legend>
                <div className="choice-group" role="radiogroup">
                  {Object.entries(TRIGGER_LABELS).map(([k, label]) => (
                    <label key={k} className="choice">
                      <input type="radio" name="trigger" value={k} checked={form.trigger_type === k} onChange={set('trigger_type')} aria-label={label} />
                      <span><span className="choice-title">{label}</span><span className="choice-desc">{TRIGGER_HELP[k]}</span></span>
                    </label>
                  ))}
                </div>
              </fieldset>
            </div>
          </div>

          {serverErrors.length > 0 && (
            <div className="alert" role="alert" style={{ margin: '0 16px' }}><ul>{serverErrors.map((e) => <li key={e}>{e}</li>)}</ul></div>
          )}
        </Card>
      </form>
    </Page>
  );
}
