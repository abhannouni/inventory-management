import { useEffect, useMemo } from 'react';
import { motion } from 'framer-motion';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useAppDispatch, useAppSelector } from '../../hooks/useAppDispatch';
import { fetchVisitsReport } from '../../store/slices/reportsSlice';
import { fetchActiveVisit } from '../../store/slices/visitsSlice';
import { fetchUpcomingPlanned } from '../../store/slices/visitPlansSlice';
import CardLink from '../../components/ui/CardLink';
import StatusBar from '../../components/charts/StatusBar';
import { GreetingHeader, StatCard, DashCard, TimeTracker } from './shared';
import { VisitIcon, CheckCircleIcon, TargetIcon, AlertIcon, CalendarIcon } from './icons';
import { aggregateStockTotals, availabilityPct, visitsSince, recentVisits } from './metrics';
import RepeatStockoutsCard from './RepeatStockoutsCard';
import { useDashboardLinks } from './useDashboardLinks';
import { formatDate, formatDateOnly } from '../../utils/format';

/** Check-ins over the last seven days, one bar per weekday, today highlighted. */
function WeeklyCheckins({ dates }: { dates: string[] }) {
  const { t } = useTranslation('dashboard');
  const chartDays = t('weekDaysShort', { returnObjects: true }) as string[];
  const now = new Date();
  // Today and the six days before it, so each weekday is counted exactly once.
  const firstDay = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6);
  const recent = dates.map((d) => new Date(d)).filter((d) => d >= firstDay);
  const counts = chartDays.map((_, i) => recent.filter((d) => d.getDay() === i).length);
  const max = Math.max(...counts, 1);

  return (
    <ul className="week-bars">
      {counts.map((count, i) => (
        <li key={i} className={`week-bar${i === now.getDay() ? ' is-today' : ''}`}>
          <div className="week-bar-plot">
            {count > 0 && <span className="week-bar-value">{count}</span>}
            {count > 0 ? (
              <motion.div
                className="week-bar-fill"
                initial={{ height: 0 }}
                animate={{ height: `${(count / max) * 80}%` }}
                transition={{ delay: 0.2 + i * 0.04, duration: 0.4, ease: 'easeOut' }}
              />
            ) : (
              <div className="week-bar-fill is-empty" />
            )}
          </div>
          <span className="week-bar-day">{chartDays[i]}</span>
        </li>
      ))}
    </ul>
  );
}

export default function MerchandiserDashboard() {
  const { t, i18n } = useTranslation('dashboard');
  const dispatch = useAppDispatch();
  const navigate = useNavigate();
  const links = useDashboardLinks();
  const { visitsReport } = useAppSelector((s) => s.reports);
  const activeVisit = useAppSelector((s) => s.visits.active);
  const { upcoming: schedules } = useAppSelector((s) => s.visitPlans);

  useEffect(() => {
    dispatch(fetchVisitsReport(undefined));
    dispatch(fetchActiveVisit());
    dispatch(fetchUpcomingPlanned());
  }, [dispatch]);

  const totals = useMemo(() => aggregateStockTotals(visitsReport), [visitsReport]);
  const availability = availabilityPct(totals);
  const thisWeek = useMemo(() => visitsSince(visitsReport, 7), [visitsReport]);
  const completedThisWeek = useMemo(() => thisWeek.filter((v) => v.status === 'completed').length, [thisWeek]);
  const latest = useMemo(() => recentVisits(visitsReport, 5), [visitsReport]);
  const upcoming = useMemo(
    () => [...schedules]
      .sort((a, b) => `${a.planned_date}${a.planned_time ?? ''}`.localeCompare(`${b.planned_date}${b.planned_time ?? ''}`))
      .slice(0, 4),
    [schedules],
  );

  const statusLabels = {
    inStock: t('legend.inStock'),
    stockDisponible: t('legend.stockDisponible'),
    lowStock: t('legend.lowStock'),
    outOfStock: t('legend.outOfStock'),
  };

  return (
    <div>
      <GreetingHeader subtitle={t('merchandiser.subtitle')} />

      <div className="dashv2-hero-grid">
        <StatCard label={t('kpis.myVisits')} to={links.visitHistory} value={visitsReport.length} dark delay={0} change={t('kpis.myVisitsHint')} icon={<VisitIcon />} />
        <StatCard label={t('kpis.completedThisWeek')} to={links.visitHistory} value={completedThisWeek} delay={0.06} tone="teal" change={t('kpis.completedThisWeekHint')} icon={<CheckCircleIcon />} />
        <StatCard label={t('kpis.myScore')} to={links.stockHealth} value={availability} unit="%" delay={0.12} tone="amber" change={t('kpis.myScoreHint')} icon={<TargetIcon />} />
        <StatCard label={t('kpis.myStockouts')} to={links.stockHealth} value={totals.outOfStock} delay={0.18} tone="rose" change={t('kpis.myStockoutsHint')} icon={<AlertIcon />} />
      </div>

      <RepeatStockoutsCard />

      <div className="dashv2-grid-2">
        <DashCard title={t('merchandiser.weeklyTitle')} subtitle={t('merchandiser.weeklySubtitle')} action={{ label: t('recentVisits.seeAll'), to: links.visitHistory }} delay={0.24}>
          <WeeklyCheckins dates={visitsReport.map((v) => v.checkin_at)} />
        </DashCard>

        <DashCard title={t('merchandiser.myAuditsTitle')} subtitle={t('merchandiser.myAuditsSubtitle')} action={{ label: t('recentVisits.seeAll'), to: links.audits }} delay={0.28}>
          {totals.total === 0 ? (
            <p className="dashv2-card-empty">{t('merchandiser.noAudits')}</p>
          ) : (
            <StatusBar
              variant="block"
              labels={statusLabels}
              counts={{
                inStock: totals.inStock,
                stockDisponible: totals.stockDisponible,
                lowStock: totals.lowStock,
                outOfStock: totals.outOfStock,
              }}
            />
          )}
        </DashCard>
      </div>

      <div className="dashv2-grid-2">
        <div>
          <TimeTracker visit={activeVisit} />
          <div style={{ marginTop: 16 }}>
            <DashCard title={t('schedule.upcomingTitle')} subtitle={t('schedule.upcomingSubtitle')} action={{ label: t('team.viewAll'), to: links.planning }}>
              {upcoming.length === 0 ? (
                <p className="dashv2-card-empty">{t('schedule.empty')}</p>
              ) : (
                upcoming.map((s) => (
                  <div key={s.id} className="dashv2-mini-row">
                    <span className="dashv2-mini-icon"><CalendarIcon /></span>
                    <div className="dashv2-mini-info">
                      <div className="dashv2-mini-title">{s.store?.name ?? '—'}</div>
                      <div className="dashv2-mini-meta">{formatDateOnly(s.planned_date.slice(0, 10), i18n.language)}{s.planned_time && ` · ${s.planned_time}`}</div>
                    </div>
                    <CardLink to={links.planning} label={s.store?.name ?? t('schedule.upcomingTitle')} />
                  </div>
                ))
              )}
            </DashCard>
          </div>
        </div>

        <DashCard title={t('recentVisits.title')} subtitle={t('merchandiser.recentSubtitle')} action={{ label: t('recentVisits.seeAll'), to: links.visitHistory }}>
          {latest.length === 0 ? (
            <p className="dashv2-card-empty">{t('recentVisits.empty')}</p>
          ) : (
            latest.map((v) => (
              <div
                key={v.id}
                className="quick-list-item"
                style={{ cursor: 'pointer' }}
                onClick={() => navigate(`/visits/${v.id}`)}
              >
                <div className="quick-dot" style={{ background: v.status === 'open' ? 'var(--success)' : 'var(--gray-300)' }} />
                <div className="quick-list-info">
                  <div className="quick-list-name">{v.store?.name ?? '—'}</div>
                  <div className="quick-list-meta">{formatDate(v.checkin_at, i18n.language)}</div>
                </div>
              </div>
            ))
          )}
        </DashCard>
      </div>
    </div>
  );
}
