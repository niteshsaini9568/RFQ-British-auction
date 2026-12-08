const STATUS_CLASS = { Active: 'active', Scheduled: 'scheduled', Closed: 'closed', 'Force Closed': 'force-closed' };

export function StatusBadge({ status }) {
  return <span className={`badge status-${STATUS_CLASS[status] ?? 'closed'}`}>{status}</span>;
}
