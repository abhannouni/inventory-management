import { matchPath } from 'react-router-dom';
import { usePermissions } from '../../hooks/usePermissions';
import { NAV_PAGES, hasPageAccess } from '../../config/navigation';

/**
 * Where each dashboard widget leads. Candidates are listed best first: a role
 * without access to the first page gets the next one it can open (a supervisor
 * has no Reports page, so stock figures lead to Audit Items instead). Access is
 * read from NAV_PAGES, so a link never bounces off the route guard.
 */
export function useDashboardLinks() {
  const { permissions } = usePermissions();

  const firstAllowed = (...paths: string[]): string | undefined =>
    paths.find((path) => {
      const pathname = path.split('?')[0];
      const page = NAV_PAGES.find((p) => matchPath(p.path, pathname));
      return !!page && hasPageAccess(permissions, page.permissions);
    });

  return {
    stores: firstAllowed('/stores', '/pos'),
    store: (id?: string) => (id ? firstAllowed(`/stores/${id}`) : undefined),
    products: firstAllowed('/products'),
    stock: firstAllowed('/product-stores'),
    users: firstAllowed('/users'),
    stockHealth: firstAllowed('/reports', '/audit-items'),
    audits: firstAllowed('/audit-items'),
    visitHistory: firstAllowed('/visits?tab=history'),
    currentVisit: firstAllowed('/visits?tab=visit'),
    planning: firstAllowed('/visit-planning'),
    sellOut: firstAllowed('/sell-out'),
  };
}
