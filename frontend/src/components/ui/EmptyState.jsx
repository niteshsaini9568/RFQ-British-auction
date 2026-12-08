export function EmptyState({ title, children, action }) {
  return (
    <div className="empty">
      <p className="empty-title">{title}</p>
      {children && <p className="empty-desc">{children}</p>}
      {action}
    </div>
  );
}
