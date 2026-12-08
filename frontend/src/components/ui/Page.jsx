import { ChevronRight } from 'lucide-react';

/** Page frame: breadcrumb bar, title row with optional actions, then the body. */
export function Page({ crumbs, title, subtitle, actions, children }) {
  return (
    <>
      <header className="topbar">
        <nav className="crumbs" aria-label="Breadcrumb">
          {crumbs.map(([label, href], i) => (
            <span key={label} style={{ display: 'contents' }}>
              {i > 0 && <ChevronRight aria-hidden="true" />}
              {href ? <a href={href}>{label}</a> : <span className="current">{label}</span>}
            </span>
          ))}
        </nav>
      </header>
      <div className="page-head">
        <div>
          <h1>{title}</h1>
          {subtitle && <p className="subtitle">{subtitle}</p>}
        </div>
        {actions && <div className="page-actions">{actions}</div>}
      </div>
      <div className="page-body">{children}</div>
    </>
  );
}
