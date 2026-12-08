export function Card({ title, description, action, footer, flush, className = '', children, ...rest }) {
  return (
    <section className={`card ${className}`} {...rest}>
      {(title || description || action) && (
        <div className="card-header">
          {title && <h2 className="card-title">{title}</h2>}
          {description && <p className="card-description">{description}</p>}
          {action && <div className="card-action">{action}</div>}
        </div>
      )}
      {children != null && <div className={`card-content ${flush ? 'flush' : ''}`}>{children}</div>}
      {footer && <div className="card-footer">{footer}</div>}
    </section>
  );
}
