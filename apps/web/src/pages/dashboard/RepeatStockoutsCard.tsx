import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { auditItemsApi } from '../../api/audit-items.api';
import Badge from '../../components/ui/Badge';
import CardLink from '../../components/ui/CardLink';
import { formatDateOnly } from '../../utils/format';
import type { RepeatStockout } from '../../types';
import { AlertIcon } from './icons';
import { DashCard } from './shared';
import { useDashboardLinks } from './useDashboardLinks';

const COLLAPSED_ROWS = 5;

/**
 * Products found out of stock on two or more audits in a row, longest streak
 * first. Shown on every role's dashboard; the API scopes it to their stores.
 */
export default function RepeatStockoutsCard() {
  const { t, i18n } = useTranslation('dashboard');
  const links = useDashboardLinks();
  const [items, setItems] = useState<RepeatStockout[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    let cancelled = false;
    auditItemsApi
      .repeatStockouts()
      .then((data) => !cancelled && setItems(data))
      .catch(() => !cancelled && setFailed(true));
    return () => {
      cancelled = true;
    };
  }, []);

  // Nothing while loading: an "all clear" that flips to an alert would mislead.
  if (!items && !failed) return null;

  const rows = items ?? [];
  const visible = expanded ? rows : rows.slice(0, COLLAPSED_ROWS);

  return (
    <div className={`repeat-stockouts${rows.length ? ' has-alerts' : ''}`}>
      <DashCard title={rows.length ? `${t('repeatStockouts.title')} (${rows.length})` : t('repeatStockouts.title')} subtitle={t('repeatStockouts.subtitle')}>
        {rows.length === 0 ? (
          <p className="dashv2-card-empty">{t(failed ? 'repeatStockouts.error' : 'repeatStockouts.empty')}</p>
        ) : (
          visible.map((r) => (
            <div key={`${r.store_id}-${r.product_id}`} className="dashv2-mini-row">
              <span className="dashv2-mini-icon is-danger"><AlertIcon /></span>
              <div className="dashv2-mini-info">
                <div className="dashv2-mini-title">{r.product_name}</div>
                <div className="dashv2-mini-meta">
                  {r.store_name}
                  {r.store_city && ` · ${r.store_city}`}
                  {' · '}
                  {t('repeatStockouts.since', { date: formatDateOnly(r.since, i18n.language) })}
                </div>
              </div>
              <Badge variant="danger">{t('repeatStockouts.streak', { audits: r.streak })}</Badge>
              <CardLink to={links.store(r.store_id)} label={`${r.product_name} — ${r.store_name}`} />
            </div>
          ))
        )}
        {rows.length > COLLAPSED_ROWS && (
          <button type="button" className="dashv2-card-link repeat-stockouts-more" onClick={() => setExpanded((v) => !v)}>
            {expanded ? t('repeatStockouts.showLess') : t('repeatStockouts.showAll', { total: rows.length })}
          </button>
        )}
      </DashCard>
    </div>
  );
}
