/**
 * Client-side copy of the server's RFQ rules, for instant feedback. The server re-validates everything.
 * @returns {Record<string, string>} field -> message; empty when valid
 */
export function validateRfqForm(f) {
  const e = {};
  const t = (k) => Date.parse(f[k]);
  if (!f.name.trim()) e.name = 'Enter an RFQ name';
  if (!f.reference_id.trim()) e.reference_id = 'Enter a reference ID';
  for (const k of ['bid_start_at', 'bid_close_at', 'forced_close_at']) if (Number.isNaN(t(k))) e[k] = 'Choose a date and time';
  if (!f.pickup_date) e.pickup_date = 'Choose a date';
  if (!e.bid_close_at && !e.bid_start_at && t('bid_close_at') <= t('bid_start_at')) e.bid_close_at = 'Must be after bid start';
  if (!e.bid_close_at && !e.forced_close_at && t('forced_close_at') <= t('bid_close_at')) e.forced_close_at = 'Must be later than bid close time';
  if (!(Number.isInteger(+f.trigger_window_minutes) && +f.trigger_window_minutes >= 1)) e.trigger_window_minutes = 'Whole minutes, 1 or more';
  if (!(Number.isInteger(+f.extension_minutes) && +f.extension_minutes >= 1)) e.extension_minutes = 'Whole minutes, 1 or more';
  return e;
}
