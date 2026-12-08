/** Small card with a label, an optional icon, a value and an optional hint line. */
export function StatCard({ label, icon: Icon, value, hint }) {
  return (
    <section className="card">
      <div className="card-header">
        <div className="kpi-label"><span>{label}</span>{Icon && <Icon aria-hidden="true" />}</div>
        <div className="kpi-value">{value}</div>
      </div>
      {hint && <div className="card-content kpi-hint">{hint}</div>}
    </section>
  );
}
