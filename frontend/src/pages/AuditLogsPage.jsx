import { useCallback, useEffect, useState } from 'react';
import { ListSkeletonRows } from '../components/LoadingUI';
import { useDisplayPreferences } from '../context/displayPreferencesContext';
import { apiRequest } from '../lib/api';

export default function AuditLogsPage() {
  const { formatDateTime } = useDisplayPreferences();
  const [logs, setLogs] = useState([]);
  const [scope, setScope] = useState('all');
  const [checkpoints, setCheckpoints] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [expandedId, setExpandedId] = useState(null);

  const [search, setSearch] = useState('');
  const [checkpointId, setCheckpointId] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');

  const fetchLogs = useCallback(async () => {
    setLoading(true);
    setError('');
    const params = new URLSearchParams();
    if (search.trim()) params.set('search', search.trim());
    if (checkpointId) params.set('checkpoint_id', checkpointId);
    if (dateFrom) params.set('date_from', dateFrom);
    if (dateTo) params.set('date_to', dateTo);
    const qs = params.toString() ? `?${params.toString()}` : '';

    try {
      const data = await apiRequest(`/api/audit-logs${qs}`);
      setLogs(data.logs || []);
      setScope(data.scope || 'all');
      if (Array.isArray(data.checkpoints)) setCheckpoints(data.checkpoints);
    } catch (err) {
      setError(err.message || 'Unable to load audit logs.');
    } finally {
      setLoading(false);
    }
  }, [search, checkpointId, dateFrom, dateTo]);

  useEffect(() => {
    let active = true;

    async function init() {
      try {
        const data = await apiRequest('/api/audit-logs');
        if (!active) return;
        setLogs(data.logs || []);
        setScope(data.scope || 'all');
        if (Array.isArray(data.checkpoints)) setCheckpoints(data.checkpoints);
      } catch (err) {
        if (!active) return;
        setError(err.message || 'Unable to load audit logs.');
      } finally {
        if (active) setLoading(false);
      }
    }

    init();
    return () => {
      active = false;
    };
  }, []);

  return (
    <div className="space-y-6">
      <div className="rounded-xl bg-white p-5 border border-slate-200 shadow-xs flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-slate-900">System Audit Trail</h2>
          <p className="text-xs text-slate-600 mt-0.5">
            {scope === 'own'
              ? 'Showing your own logged actions (IT Officer scope).'
              : 'Showing all recorded administrative, checkpoint, verification, and security events.'}
          </p>
        </div>
        <span className="rounded-full bg-slate-100 border border-slate-200 px-3 py-1 text-xs font-semibold text-slate-700">
          {logs.length} log(s)
        </span>
      </div>

      {error && (
        <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          {error}
        </div>
      )}

      <div className="rounded-xl bg-white border border-slate-200 shadow-xs overflow-hidden">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            fetchLogs();
          }}
          className="p-4 border-b border-slate-200 flex flex-wrap gap-2"
        >
          <input
            type="text"
            maxLength={120}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search action, reason, target, or IP..."
            className="flex-1 min-w-52 rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
          <select
            value={checkpointId}
            onChange={(e) => setCheckpointId(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
          >
            <option value="">All Checkpoints</option>
            {checkpoints.map((cp) => (
              <option key={cp.id} value={cp.id}>
                {cp.name} ({cp.code})
              </option>
            ))}
          </select>
          <input
            type="date"
            max={dateTo || undefined}
            value={dateFrom}
            onChange={(e) => setDateFrom(e.target.value)}
            aria-label="Date from"
            className="rounded-lg border border-slate-300 px-2.5 py-2 text-sm"
          />
          <input
            type="date"
            min={dateFrom || undefined}
            value={dateTo}
            onChange={(e) => setDateTo(e.target.value)}
            aria-label="Date to"
            className="rounded-lg border border-slate-300 px-2.5 py-2 text-sm"
          />
          <button
            type="submit"
            className="rounded-lg bg-[#0f2942] hover:bg-[#173a5c] px-4 py-2 text-sm font-medium text-white cursor-pointer"
          >
            Filter
          </button>
        </form>

        {loading ? (
          <ListSkeletonRows rows={6} />
        ) : logs.length === 0 ? (
          <div className="p-6 text-sm text-slate-500">No matching audit logs found.</div>
        ) : (
          <div className="divide-y divide-slate-200">
            {logs.map((log) => (
              <div key={log.id} className="p-4 hover:bg-slate-50 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-md bg-slate-100 border border-slate-200 px-2 py-0.5 font-mono text-xs font-semibold text-slate-800">
                      {log.action}
                    </span>
                    <span className="text-slate-700 font-medium">
                      {log.user ? `${log.user.name} (@${log.user.username})` : 'Shared Gate Terminal'}
                    </span>
                    {log.checkpoint && (
                      <span className="text-xs text-slate-500">
                        · {log.checkpoint.name} ({log.checkpoint.code})
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-3 text-xs text-slate-500">
                    <span>{formatDateTime(log.occurred_at)}</span>
                    <button
                      type="button"
                      onClick={() => setExpandedId((prev) => (prev === log.id ? null : log.id))}
                      className="font-semibold text-[#0f2942] hover:underline cursor-pointer"
                    >
                      {expandedId === log.id ? 'Hide Details' : 'Details'}
                    </button>
                  </div>
                </div>

                {log.reason && (
                  <p className="text-xs text-slate-600">
                    <strong>Reason:</strong> {log.reason}
                  </p>
                )}

                {expandedId === log.id && (
                  <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs font-mono space-y-1.5 text-slate-700 overflow-x-auto">
                    <p>
                      Target: {log.auditable_type || '—'} #{log.auditable_id ?? '—'} · IP:{' '}
                      {log.ip_address || '—'}
                    </p>
                    {log.old_values && (
                      <p>Old: {JSON.stringify(log.old_values)}</p>
                    )}
                    {log.new_values && (
                      <p>New: {JSON.stringify(log.new_values)}</p>
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
