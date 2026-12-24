import { useCallback, useEffect, useRef, useState } from 'react';
import { ButtonSpinner, ReportCardsSkeleton, TableSkeletonRows } from '../components/LoadingUI';
import { useAuth } from '../context/authContext';
import { useDisplayPreferences } from '../context/displayPreferencesContext';
import { API_BASE_URL, apiRequest } from '../lib/api';

export default function ReportsPage() {
  const { hasPermission } = useAuth();
  const { formatDateTime } = useDisplayPreferences();
  const canViewAll = hasPermission('reports.view_all');

  const [activeTab, setActiveTab] = useState(
    canViewAll ? 'student_entries' : 'computer_movements',
  );
  const [rows, setRows] = useState([]);
  const [summary, setSummary] = useState({});
  const [checkpoints, setCheckpoints] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [filters, setFilters] = useState({
    search: '',
    checkpoint_id: '',
    result: '',
    method: '',
    movement_type: '',
    verification_result: '',
    status: '',
    owner_type: '',
    date_from: '',
    date_to: '',
  });

  const buildQueryString = useCallback(
    (tab, currentFilters) => {
      const params = new URLSearchParams();
      if (currentFilters.search.trim()) params.set('search', currentFilters.search.trim());
      if (currentFilters.date_from) params.set('date_from', currentFilters.date_from);
      if (currentFilters.date_to) params.set('date_to', currentFilters.date_to);

      if (tab === 'student_entries') {
        if (currentFilters.checkpoint_id) params.set('checkpoint_id', currentFilters.checkpoint_id);
        if (currentFilters.result) params.set('result', currentFilters.result);
        if (currentFilters.method) params.set('method', currentFilters.method);
      } else if (tab === 'computer_movements') {
        if (currentFilters.checkpoint_id) params.set('checkpoint_id', currentFilters.checkpoint_id);
        if (currentFilters.movement_type) params.set('movement_type', currentFilters.movement_type);
        if (currentFilters.verification_result) {
          params.set('verification_result', currentFilters.verification_result);
        }
      } else {
        if (currentFilters.status) params.set('status', currentFilters.status);
        if (currentFilters.owner_type) params.set('owner_type', currentFilters.owner_type);
      }

      return params.toString();
    },
    [],
  );

  const fetchReport = useCallback(
    async (tab = activeTab, currentFilters = filters) => {
      setLoading(true);
      setError('');

      const endpointMap = {
        student_entries: '/api/reports/student-entries',
        computer_movements: '/api/reports/computer-movements',
        computer_registrations: '/api/reports/computer-registrations',
      };
      const qs = buildQueryString(tab, currentFilters);
      const url = `${endpointMap[tab]}${qs ? `?${qs}` : ''}`;

      try {
        const data = await apiRequest(url);
        setRows(data.rows || []);
        setSummary(data.summary || {});
        if (Array.isArray(data.checkpoints)) {
          setCheckpoints(data.checkpoints);
        }
      } catch (err) {
        setError(err.message || 'Unable to load report data.');
      } finally {
        setLoading(false);
      }
    },
    [activeTab, filters, buildQueryString],
  );

  useEffect(() => {
    let active = true;

    async function init() {
      const endpointMap = {
        student_entries: '/api/reports/student-entries',
        computer_movements: '/api/reports/computer-movements',
        computer_registrations: '/api/reports/computer-registrations',
      };

      try {
        const data = await apiRequest(endpointMap[activeTab]);
        if (!active) return;
        setRows(data.rows || []);
        setSummary(data.summary || {});
        if (Array.isArray(data.checkpoints)) {
          setCheckpoints(data.checkpoints);
        }
      } catch (err) {
        if (!active) return;
        setError(err.message || 'Unable to load report data.');
      } finally {
        if (active) setLoading(false);
      }
    }

    init();
    return () => {
      active = false;
    };
  }, [activeTab]);

  const [exportingFormat, setExportingFormat] = useState('');
  const [exportReady, setExportReady] = useState('');
  const readyTimerRef = useRef(null);

  useEffect(() => {
    return () => {
      if (readyTimerRef.current) {
        window.clearTimeout(readyTimerRef.current);
      }
    };
  }, []);

  function showExportReady(detail = '') {
    if (readyTimerRef.current) {
      window.clearTimeout(readyTimerRef.current);
    }
    setExportReady(detail);
    readyTimerRef.current = window.setTimeout(() => {
      setExportReady('');
      readyTimerRef.current = null;
    }, 6000);
  }

  async function handleExport(format) {
    setExportingFormat(format);
    setExportReady('');
    if (readyTimerRef.current) {
      window.clearTimeout(readyTimerRef.current);
      readyTimerRef.current = null;
    }
    setError('');
    try {
      const qs = buildQueryString(activeTab, filters);
      const base = `${API_BASE_URL}/api/reports/export?report=${encodeURIComponent(activeTab)}&format=${format}`;
      const url = qs ? `${base}&${qs}` : base;

      const response = await fetch(url, {
        credentials: 'include',
        headers: { Accept: 'application/json' },
      });

      if (!response.ok) {
        const errData = await response.json().catch(() => null);
        throw new Error(errData?.message || `Export failed (HTTP ${response.status}).`);
      }

      const fileName = `wologate_${activeTab}.${format}`;
      const blob = await response.blob();
      const blobUrl = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = blobUrl;
      link.download = fileName;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(blobUrl);
      showExportReady(fileName);
    } catch (err) {
      setError(err.message || 'Unable to export report.');
    } finally {
      setExportingFormat('');
    }
  }

  function handlePrintPdf() {
    setExportReady('');
    window.print();
    showExportReady('Print / Save as PDF');
  }

  function switchTab(nextTab) {
    setActiveTab(nextTab);
    setExportReady('');
    if (readyTimerRef.current) {
      window.clearTimeout(readyTimerRef.current);
      readyTimerRef.current = null;
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-xl border border-slate-200 bg-white p-1 shadow-xs">
          {canViewAll && (
            <button
              type="button"
              onClick={() => switchTab('student_entries')}
              className={`rounded-lg px-4 py-2 text-sm font-semibold cursor-pointer transition ${
                activeTab === 'student_entries'
                  ? 'bg-[#0f2942] text-white'
                  : 'text-slate-700 hover:bg-slate-100'
              }`}
            >
              Student Entries
            </button>
          )}
          <button
            type="button"
            onClick={() => switchTab('computer_movements')}
            className={`rounded-lg px-4 py-2 text-sm font-semibold cursor-pointer transition ${
              activeTab === 'computer_movements'
                ? 'bg-[#0f2942] text-white'
                : 'text-slate-700 hover:bg-slate-100'
            }`}
          >
            Computer Movements
          </button>
          <button
            type="button"
            onClick={() => switchTab('computer_registrations')}
            className={`rounded-lg px-4 py-2 text-sm font-semibold cursor-pointer transition ${
              activeTab === 'computer_registrations'
                ? 'bg-[#0f2942] text-white'
                : 'text-slate-700 hover:bg-slate-100'
            }`}
          >
            Computer Registrations
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {exportReady && (
            <span
              role="status"
              aria-live="polite"
              className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700"
            >
              <span aria-hidden="true">✓</span>
              Report ready
              <span className="font-normal text-emerald-600">({exportReady})</span>
            </span>
          )}
          <button
            type="button"
            disabled={exportingFormat !== ''}
            onClick={() => handleExport('xlsx')}
            className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#0f2942] hover:bg-[#173a5c] disabled:opacity-60 disabled:cursor-not-allowed px-3.5 py-2 text-xs font-semibold text-white cursor-pointer"
          >
            {exportingFormat === 'xlsx' && <ButtonSpinner className="h-3.5 w-3.5 text-white" />}
            {exportingFormat === 'xlsx' ? 'Exporting…' : 'Export Excel (.xlsx)'}
          </button>
          <button
            type="button"
            disabled={exportingFormat !== ''}
            onClick={() => handleExport('csv')}
            className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-60 disabled:cursor-not-allowed px-3.5 py-2 text-xs font-semibold text-slate-700 cursor-pointer"
          >
            {exportingFormat === 'csv' && <ButtonSpinner className="h-3.5 w-3.5 text-[#0f2942]" />}
            {exportingFormat === 'csv' ? 'Exporting…' : 'Export CSV'}
          </button>
          <button
            type="button"
            disabled={exportingFormat !== ''}
            onClick={handlePrintPdf}
            className="rounded-lg border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-60 px-3.5 py-2 text-xs font-semibold text-slate-700 cursor-pointer"
          >
            Print / PDF
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          {error}
        </div>
      )}

      {loading ? (
        <ReportCardsSkeleton count={activeTab === 'computer_movements' ? 4 : 3} />
      ) : (
        <div className="grid gap-4 sm:grid-cols-4">
          <div className="rounded-xl bg-white p-4 border border-slate-200 shadow-xs">
            <p className="text-[11px] font-semibold uppercase text-slate-500">Total Records</p>
            <p className="mt-1 text-2xl font-bold text-slate-900">{summary.total ?? 0}</p>
          </div>
          {activeTab === 'student_entries' && (
            <>
              <div className="rounded-xl bg-white p-4 border border-slate-200 shadow-xs">
                <p className="text-[11px] font-semibold uppercase text-slate-500">Allowed</p>
                <p className="mt-1 text-2xl font-bold text-emerald-700">{summary.allowed ?? 0}</p>
              </div>
              <div className="rounded-xl bg-white p-4 border border-slate-200 shadow-xs">
                <p className="text-[11px] font-semibold uppercase text-slate-500">Rejected</p>
                <p className="mt-1 text-2xl font-bold text-rose-700">{summary.denied ?? 0}</p>
              </div>
            </>
          )}
          {activeTab === 'computer_movements' && (
            <>
              <div className="rounded-xl bg-white p-4 border border-slate-200 shadow-xs">
                <p className="text-[11px] font-semibold uppercase text-slate-500">Valid Exits</p>
                <p className="mt-1 text-2xl font-bold text-slate-900">{summary.exits ?? 0}</p>
              </div>
              <div className="rounded-xl bg-white p-4 border border-slate-200 shadow-xs">
                <p className="text-[11px] font-semibold uppercase text-slate-500">Valid Returns</p>
                <p className="mt-1 text-2xl font-bold text-emerald-700">{summary.returns ?? 0}</p>
              </div>
              <div className="rounded-xl bg-white p-4 border border-slate-200 shadow-xs">
                <p className="text-[11px] font-semibold uppercase text-slate-500">Flagged</p>
                <p className="mt-1 text-2xl font-bold text-rose-700">{summary.flagged ?? 0}</p>
              </div>
            </>
          )}
          {activeTab === 'computer_registrations' && (
            <>
              <div className="rounded-xl bg-white p-4 border border-slate-200 shadow-xs">
                <p className="text-[11px] font-semibold uppercase text-slate-500">Active</p>
                <p className="mt-1 text-2xl font-bold text-emerald-700">{summary.active ?? 0}</p>
              </div>
              <div className="rounded-xl bg-white p-4 border border-slate-200 shadow-xs">
                <p className="text-[11px] font-semibold uppercase text-slate-500">Inactive</p>
                <p className="mt-1 text-2xl font-bold text-rose-700">{summary.inactive ?? 0}</p>
              </div>
            </>
          )}
        </div>
      )}

      <div className="rounded-xl bg-white border border-slate-200 shadow-xs overflow-hidden">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            fetchReport(activeTab, filters);
          }}
          className="p-4 border-b border-slate-200 flex flex-wrap gap-2"
        >
          <input
            type="text"
            value={filters.search}
            onChange={(e) => setFilters({ ...filters, search: e.target.value })}
            placeholder="Search ID, name, serial..."
            className="flex-1 min-w-44 rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />

          {(activeTab === 'student_entries' || activeTab === 'computer_movements') && (
            <select
              value={filters.checkpoint_id}
              onChange={(e) => setFilters({ ...filters, checkpoint_id: e.target.value })}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
            >
              <option value="">All Checkpoints</option>
              {checkpoints.map((cp) => (
                <option key={cp.id} value={cp.id}>
                  {cp.name} ({cp.code})
                </option>
              ))}
            </select>
          )}

          {activeTab === 'student_entries' && (
            <>
              <select
                value={filters.result}
                onChange={(e) => setFilters({ ...filters, result: e.target.value })}
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                <option value="">All Results</option>
                <option value="entry_allowed">Allowed</option>
                <option value="entry_denied">Rejected</option>
              </select>
              <select
                value={filters.method}
                onChange={(e) => setFilters({ ...filters, method: e.target.value })}
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                <option value="">All Methods</option>
                <option value="barcode">Barcode</option>
                <option value="manual_search">Manual Search</option>
              </select>
            </>
          )}

          {activeTab === 'computer_movements' && (
            <select
              value={filters.movement_type}
              onChange={(e) => setFilters({ ...filters, movement_type: e.target.value })}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
            >
              <option value="">Exit &amp; Return</option>
              <option value="exit">Exit Only</option>
              <option value="return">Return Only</option>
            </select>
          )}

          {activeTab === 'computer_registrations' && (
            <select
              value={filters.status}
              onChange={(e) => setFilters({ ...filters, status: e.target.value })}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
            >
              <option value="">All Statuses</option>
              <option value="active">Active</option>
              <option value="inactive">Inactive</option>
            </select>
          )}

          <input
            type="date"
            value={filters.date_from}
            onChange={(e) => setFilters({ ...filters, date_from: e.target.value })}
            aria-label="Date from"
            className="rounded-lg border border-slate-300 px-2.5 py-2 text-sm"
          />
          <input
            type="date"
            value={filters.date_to}
            onChange={(e) => setFilters({ ...filters, date_to: e.target.value })}
            aria-label="Date to"
            className="rounded-lg border border-slate-300 px-2.5 py-2 text-sm"
          />

          <button
            type="submit"
            className="rounded-lg bg-[#0f2942] hover:bg-[#173a5c] px-4 py-2 text-sm font-medium text-white cursor-pointer"
          >
            Apply
          </button>
        </form>

        {loading ? (
          <TableSkeletonRows
            rows={6}
            columns={activeTab === 'student_entries' ? 6 : 5}
          />
        ) : rows.length === 0 ? (
          <div className="p-6 text-sm text-slate-500">
            No matching records found for the selected filters.
          </div>
        ) : activeTab === 'student_entries' ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 text-xs uppercase text-slate-500 border-b border-slate-200">
                <tr>
                  <th className="px-4 py-3">Date &amp; Time</th>
                  <th className="px-4 py-3">Student</th>
                  <th className="px-4 py-3">Checkpoint</th>
                  <th className="px-4 py-3">Method</th>
                  <th className="px-4 py-3">Result</th>
                  <th className="px-4 py-3">Reason</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {rows.map((r) => (
                  <tr key={r.id} className="hover:bg-slate-50">
                    <td className="px-4 py-3 text-xs text-slate-600 whitespace-nowrap">
                      {formatDateTime(r.verified_at)}
                    </td>
                    <td className="px-4 py-3">
                      <span className="font-semibold text-slate-900">{r.student_name}</span>
                      <span className="block font-mono text-xs text-slate-500">
                        {r.student_number}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-slate-700">
                      {r.checkpoint ? `${r.checkpoint.name} (${r.checkpoint.code})` : '—'}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-700">
                      {r.method === 'manual_search' ? 'Manual ID Search' : 'Barcode Scan'}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold ${
                          r.result === 'entry_allowed'
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                            : 'bg-rose-50 text-rose-700 border-rose-200'
                        }`}
                      >
                        {r.result === 'entry_allowed' ? 'Allowed' : 'Rejected'}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600">{r.reason || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : activeTab === 'computer_movements' ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 text-xs uppercase text-slate-500 border-b border-slate-200">
                <tr>
                  <th className="px-4 py-3">Date &amp; Time</th>
                  <th className="px-4 py-3">Computer</th>
                  <th className="px-4 py-3">Owner</th>
                  <th className="px-4 py-3">Checkpoint / Officer</th>
                  <th className="px-4 py-3">Movement</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {rows.map((r) => (
                  <tr key={r.id} className="hover:bg-slate-50">
                    <td className="px-4 py-3 text-xs text-slate-600 whitespace-nowrap">
                      {formatDateTime(r.movement_time)}
                    </td>
                    <td className="px-4 py-3">
                      <span className="font-mono font-semibold text-slate-900">
                        {r.scanned_serial}
                      </span>
                      <span className="block text-xs text-slate-500">
                        {r.registration_code} · {r.brand_model}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <span className="text-slate-900 font-medium">{r.owner_name || '—'}</span>
                      <span className="block font-mono text-xs text-slate-500">
                        {r.owner_identifier || '—'}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-700">
                      <span>{r.checkpoint ? `${r.checkpoint.name} (${r.checkpoint.code})` : '—'}</span>
                      <span className="block text-slate-500">{r.officer}</span>
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold ${
                          r.is_valid_movement
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                            : 'bg-rose-50 text-rose-700 border-rose-200'
                        }`}
                      >
                        {r.movement_type} · {r.verification_result}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 text-xs uppercase text-slate-500 border-b border-slate-200">
                <tr>
                  <th className="px-4 py-3">Computer</th>
                  <th className="px-4 py-3">Owner</th>
                  <th className="px-4 py-3">Campus State</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Registered</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {rows.map((r) => (
                  <tr key={r.id} className="hover:bg-slate-50">
                    <td className="px-4 py-3">
                      <span className="font-semibold text-slate-900">
                        {r.brand} {r.model}
                      </span>
                      <span className="block font-mono text-xs text-slate-500">
                        {r.serial_number} · {r.registration_code}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <span className="font-medium text-slate-900">{r.owner_name}</span>
                      <span className="block font-mono text-xs text-slate-500">
                        {r.owner_identifier} ({r.owner_type})
                      </span>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-700">
                      {r.current_movement_state}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold ${
                          r.status === 'active'
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                            : 'bg-rose-50 text-rose-700 border-rose-200'
                        }`}
                      >
                        {r.status}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600">
                      {formatDateTime(r.registered_at)}
                      <span className="block text-slate-500">by {r.registered_by}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
