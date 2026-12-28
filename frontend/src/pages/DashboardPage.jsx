import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ComputersDonutChart,
  EntriesLineChart,
  MovementsBarChart,
  Sparkline,
} from '../components/DashboardCharts';
import {
  BarChartSkeleton,
  ButtonSpinner,
  CheckpointBarsSkeleton,
  DonutChartSkeleton,
  HealthListSkeleton,
  KpiCardSkeleton,
  LineChartSkeleton,
  SkeletonBlock,
  TableSkeletonRows,
} from '../components/LoadingUI';
import { useAuth } from '../context/authContext';
import { useDisplayPreferences } from '../context/displayPreferencesContext';
import { apiRequest } from '../lib/api';

const RANGE_OPTIONS = [
  { id: 'today', label: 'Today' },
  { id: '7d', label: '7 days' },
  { id: '30d', label: '30 days' },
];

function toneBadgeClass(tone) {
  if (tone === 'success') return 'bg-emerald-50 text-emerald-700 border-emerald-200';
  if (tone === 'danger') return 'bg-rose-50 text-rose-700 border-rose-200';
  if (tone === 'warning') return 'bg-amber-50 text-amber-800 border-amber-200';
  return 'bg-slate-100 text-slate-700 border-slate-200';
}

function healthDotClass(status) {
  if (status === 'ok') return 'bg-emerald-600';
  if (status === 'danger') return 'bg-rose-600';
  return 'bg-amber-500';
}

function deltaTextClass(delta, positiveIsGood = true) {
  if (!delta) return 'text-slate-500';
  if (positiveIsGood) {
    return delta > 0 ? 'text-emerald-700' : 'text-rose-700';
  }
  return delta > 0 ? 'text-rose-700' : 'text-emerald-700';
}

export default function DashboardPage() {
  const { user, hasPermission } = useAuth();
  const { formatTime: formatShortTime } = useDisplayPreferences();
  const [range, setRange] = useState('today');
  const [checkpointId, setCheckpointId] = useState('');
  const [summary, setSummary] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');

  const buildDashboardUrl = useCallback((nextRange, nextCheckpoint) => {
    const params = new URLSearchParams();
    params.set('range', nextRange);
    if (nextCheckpoint) {
      params.set('checkpoint_id', nextCheckpoint);
    }
    return `/api/dashboard?${params.toString()}`;
  }, []);

  const loadDashboard = useCallback(
    async (nextRange = range, nextCheckpoint = checkpointId, isRefresh = false) => {
      if (isRefresh) setRefreshing(true);
      setError('');
      try {
        const data = await apiRequest(buildDashboardUrl(nextRange, nextCheckpoint));
        setSummary(data);
      } catch (err) {
        setError(err.message || 'Unable to load dashboard summary.');
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [range, checkpointId, buildDashboardUrl],
  );

  useEffect(() => {
    let active = true;

    async function init() {
      setError('');
      try {
        const data = await apiRequest(buildDashboardUrl(range, checkpointId));
        if (!active) return;
        setSummary(data);
      } catch (err) {
        if (!active) return;
        setError(err.message || 'Unable to load dashboard summary.');
      } finally {
        if (active) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    }

    init();
    return () => {
      active = false;
    };
  }, [range, checkpointId, buildDashboardUrl]);

  const kpis = summary?.kpis || {};
  const isFullDashboard = hasPermission('dashboard.full') && summary?.scope !== 'computers_only';
  const allowedCard = kpis.allowed || {};
  const deniedCard = kpis.denied || {};
  const movementsCard = kpis.computer_movements || {};
  const outsideCard = kpis.computers_outside_summary || {};
  const checkpoints = summary?.checkpoints || [];
  const entriesSeries = summary?.entries_series || [];
  const entriesPeak = summary?.entries_peak || null;
  const computerBreakdown = summary?.computer_breakdown || {};
  const computerMovements7d = summary?.computer_movements_7d || [];
  const checkpointActivity = summary?.checkpoint_activity || [];
  const peakHourWindow = summary?.peak_hour_window || null;
  const recentActivity = summary?.recent_activity || [];
  const systemHealth = summary?.system_health || [];
  const needsAttention = summary?.needs_attention || [];

  const maxCheckpointCount = Math.max(
    1,
    ...checkpointActivity.map((cp) => cp.count || 0),
  );

  const entriesTitle =
    range === 'today'
      ? 'Entries per hour, today'
      : range === '7d'
        ? 'Entries per day, last 7 days'
        : 'Entries per day, last 30 days';

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <div className="inline-flex rounded-xl border border-slate-200 bg-white p-1 shadow-xs">
            {RANGE_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => {
                  if (opt.id === range) return;
                  setRefreshing(true);
                  setRange(opt.id);
                }}
                className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold cursor-pointer transition ${
                  range === opt.id
                    ? 'bg-[#0f2942] text-white'
                    : 'text-slate-700 hover:bg-slate-100'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <select
            aria-label="Filter dashboard by checkpoint"
            value={checkpointId}
            onChange={(e) => {
              const next = e.target.value;
              if (next === checkpointId) return;
              setRefreshing(true);
              setCheckpointId(next);
            }}
            className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 shadow-xs cursor-pointer"
          >
            <option value="">All checkpoints</option>
            {checkpoints.map((cp) => (
              <option key={cp.id} value={cp.id}>
                {cp.name} ({cp.code})
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-3">
          {summary?.generated_at && (
            <span className="text-xs text-slate-400">
              Updated {formatShortTime(summary.generated_at)}
            </span>
          )}
          <button
            type="button"
            disabled={refreshing}
            onClick={() => loadDashboard(range, checkpointId, true)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-60 px-3.5 py-2 text-xs font-semibold text-slate-700 shadow-xs cursor-pointer"
          >
            {refreshing && <ButtonSpinner className="h-3 w-3 text-[#0f2942]" />}
            {refreshing ? 'Refreshing…' : 'Refresh'}
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          {error}
        </div>
      )}

      <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {isFullDashboard ? (
          <>
            <div className="rounded-2xl bg-white p-5 border border-slate-200 shadow-xs space-y-2">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                Entries Allowed
              </p>
              {loading ? (
                <KpiCardSkeleton />
              ) : (
                <>
                  <p className="text-3xl font-bold text-slate-900">
                    {allowedCard.value ?? kpis.entries_allowed_today ?? 0}
                  </p>
                  <div className="flex items-center justify-between text-xs">
                    <span className={`font-semibold ${deltaTextClass(allowedCard.delta, true)}`}>
                      {allowedCard.delta_label || '0'}
                    </span>
                    <span className="text-slate-400">
                      {allowedCard.comparison_label || 'vs yesterday'}
                    </span>
                  </div>
                  <Sparkline values={allowedCard.sparkline} color="#15803d" />
                </>
              )}
            </div>

            <div className="rounded-2xl bg-white p-5 border border-slate-200 shadow-xs space-y-2">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                Entries Denied
              </p>
              {loading ? (
                <KpiCardSkeleton />
              ) : (
                <>
                  <p className="text-3xl font-bold text-slate-900">
                    {deniedCard.value ?? kpis.entries_denied_today ?? 0}
                  </p>
                  <div className="flex items-center justify-between text-xs">
                    <span className={`font-semibold ${deltaTextClass(deniedCard.delta, false)}`}>
                      {deniedCard.delta_label || '0 change'}
                    </span>
                    <span className="text-slate-400">
                      {deniedCard.comparison_label || 'vs yesterday'}
                    </span>
                  </div>
                  <Sparkline values={deniedCard.sparkline} color="#991b1b" />
                </>
              )}
            </div>
          </>
        ) : (
          <>
            <div className="rounded-2xl bg-white p-5 border border-slate-200 shadow-xs space-y-2">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                Active Computers
              </p>
              {loading ? (
                <KpiCardSkeleton />
              ) : (
                <>
                  <p className="text-3xl font-bold text-slate-900">
                    {kpis.active_computers ?? 0}
                  </p>
                  <p className="text-xs text-slate-400">Registered student laptops</p>
                </>
              )}
            </div>

            <div className="rounded-2xl bg-white p-5 border border-slate-200 shadow-xs space-y-2">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                Active Checkpoints
              </p>
              {loading ? (
                <KpiCardSkeleton />
              ) : (
                <>
                  <p className="text-3xl font-bold text-slate-900">
                    {kpis.active_checkpoints ?? 0}
                  </p>
                  <p className="text-xs text-slate-400">Gates accepting verifications</p>
                </>
              )}
            </div>
          </>
        )}

        <div className="rounded-2xl bg-white p-5 border border-slate-200 shadow-xs space-y-2">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
            Computer Exits
          </p>
          {loading ? (
            <KpiCardSkeleton />
          ) : (
            <>
              <p className="text-3xl font-bold text-slate-900">
                {movementsCard.exits ?? movementsCard.value ?? 0}
              </p>
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-[#0f2942]">
                  {movementsCard.delta_label || '0 change'}
                </span>
                <span className="text-slate-400">
                  {movementsCard.comparison_label || 'vs yesterday'}
                </span>
              </div>
              <Sparkline values={movementsCard.sparkline} color="#0f2942" />
            </>
          )}
        </div>

        <div className="rounded-2xl bg-white p-5 border border-slate-200 shadow-xs space-y-2">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
            Computers Outside
          </p>
          {loading ? (
            <KpiCardSkeleton />
          ) : (
            <>
              <p className="text-3xl font-bold text-slate-900">
                {outsideCard.value ?? kpis.computers_outside ?? 0}
              </p>
              <div className="flex items-center justify-between text-xs">
                <span className={`font-semibold ${deltaTextClass(outsideCard.delta, false)}`}>
                  {outsideCard.delta_label || '0 change'}
                </span>
                <span className="text-slate-400">
                  {outsideCard.comparison_label || 'exits vs yesterday'}
                </span>
              </div>
              <Sparkline values={outsideCard.sparkline} color="#ca8a04" />
            </>
          )}
        </div>
      </section>

      {isFullDashboard && (
        <div className="grid gap-6 lg:grid-cols-12">
          <section className="lg:col-span-7 rounded-2xl bg-white p-6 border border-slate-200 shadow-xs space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-bold text-slate-900">{entriesTitle}</h2>
              <div className="flex items-center gap-4 text-xs text-slate-600">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-sm bg-[#0f2942]" />
                  Allowed
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-sm bg-[#991b1b]" />
                  Denied
                </span>
              </div>
            </div>

            {loading ? (
              <LineChartSkeleton />
            ) : (
              <EntriesLineChart series={entriesSeries} peak={entriesPeak} range={range} />
            )}
          </section>

          <section className="lg:col-span-5 rounded-2xl bg-white p-6 border border-slate-200 shadow-xs space-y-5 flex flex-col justify-between">
            <div>
              <h2 className="text-base font-bold text-slate-900">Registered computers</h2>
              <p className="text-xs text-slate-500">
                Current recorded exit status across all registered student PCs
              </p>
            </div>

            {loading ? (
              <DonutChartSkeleton />
            ) : (
              <ComputersDonutChart breakdown={computerBreakdown} />
            )}
          </section>
        </div>
      )}

      {!isFullDashboard && (
        <section className="rounded-2xl bg-white p-6 border border-slate-200 shadow-xs space-y-5">
          <div>
            <h2 className="text-base font-bold text-slate-900">Registered computers</h2>
            <p className="text-xs text-slate-500">
              Current recorded exit status across all registered student PCs
            </p>
          </div>
          {loading ? (
            <DonutChartSkeleton />
          ) : (
            <ComputersDonutChart breakdown={computerBreakdown} />
          )}
        </section>
      )}

      <div className="grid gap-6 lg:grid-cols-12">
        <section className="lg:col-span-7 rounded-2xl bg-white p-6 border border-slate-200 shadow-xs space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-bold text-slate-900">
              Computer exits, last 7 days
            </h2>
            <div className="flex items-center gap-4 text-xs text-slate-600">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm bg-[#0f2942]" />
                Exits
              </span>
            </div>
          </div>

          {loading ? (
            <BarChartSkeleton />
          ) : (
            <MovementsBarChart days={computerMovements7d} />
          )}
        </section>

        <section className="lg:col-span-5 rounded-2xl bg-white p-6 border border-slate-200 shadow-xs flex flex-col justify-between gap-4">
          <div className="space-y-4">
            <h2 className="text-base font-bold text-slate-900">Activity by checkpoint</h2>

            {loading ? (
              <CheckpointBarsSkeleton rows={4} />
            ) : checkpointActivity.length === 0 ? (
              <p className="text-xs text-slate-500">No active checkpoints configured yet.</p>
            ) : (
              <div className="space-y-3.5">
                {checkpointActivity.map((cp) => {
                  const pct = Math.round(((cp.count || 0) / maxCheckpointCount) * 100);
                  return (
                    <div key={cp.id} className="space-y-1.5">
                      <div className="flex items-center justify-between text-sm">
                        <span className="text-slate-700">
                          {cp.name} <span className="text-slate-400">({cp.code})</span>
                        </span>
                        <span className="font-semibold text-slate-900">{cp.count}</span>
                      </div>
                      <div className="h-2.5 w-full rounded-full bg-slate-100 overflow-hidden">
                        <div
                          className="h-full rounded-full bg-[#0f2942] transition-all"
                          style={{ width: `${cp.count > 0 ? Math.max(4, pct) : 0}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="rounded-xl bg-amber-50 border border-amber-200/80 px-4 py-3 text-xs font-medium text-amber-900">
            {loading ? (
              <SkeletonBlock className="h-3.5 w-48" />
            ) : peakHourWindow ? (
              `Peak hour (${range === 'today' ? 'today' : range}): ${peakHourWindow}`
            ) : (
              'Peak hour: No checkpoint scans recorded yet'
            )}
          </div>
        </section>
      </div>

      <div className="grid gap-6 lg:grid-cols-12">
        <section className="lg:col-span-7 rounded-2xl bg-white p-6 border border-slate-200 shadow-xs space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-bold text-slate-900">Recent activity</h2>
            {(hasPermission('reports.view_all') || hasPermission('reports.view_registration')) && (
              <Link to="/reports" className="text-xs font-semibold text-[#0f2942] hover:underline">
                View all in Verification history &rarr;
              </Link>
            )}
          </div>

          {loading ? (
            <TableSkeletonRows rows={5} columns={5} />
          ) : recentActivity.length === 0 ? (
            <p className="text-xs text-slate-500 py-4">
              {isFullDashboard
                ? 'No student entries or computer verifications recorded yet.'
                : 'No computer verifications recorded yet.'}
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="text-slate-500 border-b border-slate-200">
                  <tr>
                    <th className="py-2 pr-3">Time</th>
                    <th className="py-2 pr-3">Checkpoint</th>
                    <th className="py-2 pr-3">ID / Serial</th>
                    <th className="py-2 pr-3">Action</th>
                    <th className="py-2 text-right">Result</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {recentActivity.map((item) => (
                    <tr key={item.id}>
                      <td className="py-2.5 pr-3 text-slate-500 whitespace-nowrap">
                        {formatShortTime(item.time)}
                      </td>
                      <td className="py-2.5 pr-3 font-mono text-slate-700 whitespace-nowrap">
                        {item.checkpoint_code}
                      </td>
                      <td className="py-2.5 pr-3">
                        <span className="font-mono font-semibold text-slate-900">
                          {item.subject}
                        </span>
                        {item.subject_name && (
                          <span className="block text-[11px] text-slate-500">
                            {item.subject_name}
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 pr-3 text-slate-700">{item.action}</td>
                      <td className="py-2.5 text-right whitespace-nowrap">
                        <span
                          className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${toneBadgeClass(item.tone)}`}
                        >
                          {item.result}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
            <span>
              Signed in as <strong className="text-slate-800">{user?.name}</strong> (
              {user?.role?.name})
            </span>
            {isFullDashboard && (
              <Link to="/checkpoint" className="font-semibold text-[#0f2942] hover:underline">
                Open Shared Gate Screen (/checkpoint) &rarr;
              </Link>
            )}
          </div>
        </section>

        <section className="lg:col-span-5 rounded-2xl bg-white p-6 border border-slate-200 shadow-xs flex flex-col justify-between gap-5">
          <div className="space-y-4">
            <h2 className="text-base font-bold text-slate-900">System health</h2>

            {loading ? (
              <HealthListSkeleton rows={5} />
            ) : (
              <div className="divide-y divide-slate-100">
                {systemHealth.map((item) => {
                  const rowContent = (
                    <>
                      <span className="inline-flex items-center gap-2.5 text-slate-700">
                        <span className={`h-2.5 w-2.5 rounded-full shrink-0 ${healthDotClass(item.status)}`} />
                        {item.label}
                      </span>
                      <span className="text-xs font-medium text-slate-600">{item.value}</span>
                    </>
                  );

                  if (!item.to) {
                    return (
                      <div
                        key={item.id}
                        className="py-2.5 flex items-center justify-between gap-3 text-sm px-1.5 -mx-1.5"
                      >
                        {rowContent}
                      </div>
                    );
                  }

                  return (
                    <Link
                      key={item.id}
                      to={item.to}
                      className="py-2.5 flex items-center justify-between gap-3 text-sm hover:bg-slate-50 rounded-lg px-1.5 -mx-1.5 transition"
                    >
                      {rowContent}
                    </Link>
                  );
                })}
              </div>
            )}

            {!loading && needsAttention.length > 0 && (
              <div className="space-y-1.5 pt-2 border-t border-slate-100">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  Needs attention
                </p>
                {needsAttention.map((item) => {
                  const badgeCls = `block rounded-lg border px-3 py-2 text-xs font-medium ${toneBadgeClass(item.tone)}`;
                  if (!item.to) {
                    return (
                      <div key={item.id} className={badgeCls}>
                        {item.label}
                      </div>
                    );
                  }
                  return (
                    <Link key={item.id} to={item.to} className={`${badgeCls} hover:opacity-90 transition`}>
                      {item.label}
                    </Link>
                  );
                })}
              </div>
            )}
          </div>

          <div className="space-y-2">
            {(hasPermission('students.import') || hasPermission('students.import_assigned')) && (
              <Link
                to="/imports"
                className="block w-full text-center rounded-xl border border-slate-300 bg-white hover:bg-slate-50 px-4 py-2.5 text-sm font-semibold text-slate-900 transition"
              >
                Open import
              </Link>
            )}

            <div className="grid grid-cols-2 gap-2">
              {(hasPermission('students.view') || hasPermission('students.manage')) && (
                <Link
                  to="/students"
                  className="text-center rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 px-3 py-2 text-xs font-medium text-slate-700 transition"
                >
                  Students
                </Link>
              )}
              {(hasPermission('computers.manage') || hasPermission('computers.exit_return')) && (
                <Link
                  to="/computers"
                  className="text-center rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 px-3 py-2 text-xs font-medium text-slate-700 transition"
                >
                  Computers
                </Link>
              )}
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
