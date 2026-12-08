import { useEffect, useState } from 'react';

/** Current hash route, e.g. "/rfq/3" for "#/rfq/3". Re-renders on navigation. */
export function useHashRoute() {
  const [hash, setHash] = useState(() => window.location.hash || '#/');
  useEffect(() => {
    const onChange = () => setHash(window.location.hash || '#/');
    window.addEventListener('hashchange', onChange);
    return () => window.removeEventListener('hashchange', onChange);
  }, []);
  return hash.slice(1);
}
