import { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ButtonSpinner, ReportCardsSkeleton, TableSkeletonRows } from '../components/LoadingUI';
import RowActionsMenu from '../components/RowActionsMenu';
import { useAuth } from '../context/authContext';
import { useDisplayPreferences } from '../context/displayPreferencesContext';
import { API_BASE_URL, apiRequest } from '../lib/api';

const REPORT_ENDPOINTS = {
  student_entries: '/api/reports/student-entries',
  late_entries: '/api/reports/late-entries',
  computer_movements: '/api/reports/computer-movements',
  computer_registrations: '/api/reports/computer-registrations',
};

const LATE_STATUS_LABELS = {
  pending_review: 'Pending Review',
  warning_issued: 'Warning Issued',
  excused: 'Excused',
  action_taken: 'Action Taken',
  blocked_denied: 'Hard-Blocked',
};

function lateStatusClass(status) {
  if (status === 'warning_issued' || status === 'pending_review') {
    return 'bg-amber-50 text-amber-800 border-amber-200';
  }
  if (status === 'excused') {
    return 'bg-emerald-50 text-emerald-700 border-emerald-200';
  }
  if (status === 'action_taken' || status === 'blocked_denied') {
    return 'bg-rose-50 text-rose-700 border-rose-200';
  }
  return 'bg-slate-100 text-slate-700 border-slate-200';
}

export default function ReportsPage() {
  const { hasPermission } = useAuth();
  const { formatDateTime } = useDisplayPreferences();
  const [searchParams, setSearchParams] = useSearchParams();
  const canViewAll = hasPermission('reports.view_all');

  const requestedTab = searchParams.get('tab');
  const validTabs = canViewAll
    ? ['student_entries', 'late_entries', 'computer_movements', 'computer_registrations']
    : ['computer_movements', 'computer_registrations'];
  const activeTab = validTabs.includes(requestedTab)
    ? requestedTab
    : canViewAll
      ? 'student_entries'
      : 'computer_movements';

  const [rows, setRows] = useState([]);
  const [summary, setSummary] = useState({});
  const [checkpoints, setCheckpoints] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reviewTarget, setReviewTarget] = useState(null);
  const [reviewForm, setReviewForm] = useState({ late_penalty_status: 'warning_issued', late_review_note: '' });
  const [savingReview, setSavingReview] = useState(false);

  const [filters, setFilters] = useState({
    search: '',
    checkpoint_id: '',
    result: '',
    method: '',
    late_filter: '',
    late_status: '',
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
      } else if (tab === 'late_entries') {
        if (currentFilters.checkpoint_id) params.set('checkpoint_id', currentFilters.checkpoint_id);
        if (currentFilters.late_filter) params.set('filter', currentFilters.late_filter);
        if (currentFilters.late_status) params.set('status', currentFilters.late_status);
      } else if (tab === 'computer_movements') {
        if (currentFilters.checkpoint_id) params.set('checkpoint_id', currentFilters.checkpoint_id);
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

      const qs = buildQueryString(tab, currentFilters);
      const url = `${REPORT_ENDPOINTS[tab]}${qs ? `?${qs}` : ''}`;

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
      try {
        const data = await apiRequest(REPORT_ENDPOINTS[activeTab]);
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
    setSearchParams({ tab: nextTab }, { replace: true });
    setExportReady('');
    if (readyTimerRef.current) {
      window.clearTimeout(readyTimerRef.current);
      readyTimerRef.current = null;
    }
  }

  function openReviewModal(row) {
    setReviewTarget(row);
    setReviewForm({
      late_penalty_status:
        row.late_penalty_status && row.late_penalty_status !== 'pending_review'
          ? row.late_penalty_status
          : row.is_curfew_blocked
            ? 'blocked_denied'
            : 'warning_issued',
      late_review_note: row.late_review_note || '',
    });
  }

  async function handleSaveReview(event) {
    event.preventDefault();
    if (!reviewTarget || savingReview) return;
    setSavingReview(true);
    setError('');
    try {
      await apiRequest(`/api/reports/late-entries/${reviewTarget.id}/review`, {
        method: 'PATCH',
        body: JSON.stringify(reviewForm),
      });
      setReviewTarget(null);
      await fetchReport('late_entries', filters);
    } catch (err) {
      setError(err.message || 'Unable to save review decision.');
    } finally {
      setSavingReview(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex flex-wrap rounded-xl border border-slate-200 bg-white p-1 shadow-xs">
          {canViewAll && (
            <>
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
              <button
                type="button"
                onClick={() => switchTab('late_entries')}
                className={`rounded-lg px-4 py-2 text-sm font-semibold cursor-pointer transition ${
                  activeTab === 'late_entries'
                    ? 'bg-[#0f2942] text-white'
                    : 'text-slate-700 hover:bg-slate-100'
                }`}
              >
                Late Entries
              </button>
            </>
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
        <ReportCardsSkeleton count={activeTab === 'computer_movements' || activeTab === 'late_entries' ? 4 : 3} />
      ) : (
        <div className="grid gap-4 sm:grid-cols-4">
          <div className="rounded-xl bg-white p-4 border border-slate-200 shadow-xs">
            <p className="text-[11px] font-semibold uppercase text-slate-500">Total Records</p>
            <p className="mt-1 text-2xl font-bold text-slate-900">{summary.total ?? 0}</p>
          </div>
          {activeTab === 'late_entries' && (
            <>
              <div className="rounded-xl bg-white p-4 border border-slate-200 shadow-xs">
                <p className="text-[11px] font-semibold uppercase text-slate-500">Pending Review</p>
                <p className="mt-1 text-2xl font-bold text-amber-700">{summary.pending_review ?? 0}</p>
              </div>
              <div className="rounded-xl bg-white p-4 border border-slate-200 shadow-xs">
                <p className="text-[11px] font-semibold uppercase text-slate-500">Hard-Blocked</p>
                <p className="mt-1 text-2xl font-bold text-rose-700">{summary.hard_blocked ?? 0}</p>
              </div>
              <div className="rounded-xl bg-white p-4 border border-slate-200 shadow-xs">
                <p className="text-[11px] font-semibold uppercase text-slate-500">Repeat Offenders</p>
                <p className="mt-1 text-2xl font-bold text-slate-900">{summary.repeat_offenders ?? 0}</p>
              </div>
            </>
          )}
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
            maxLength={120}
            value={filters.search}
            onChange={(e) => setFilters({ ...filters, search: e.target.value })}
            placeholder="Search ID, name, serial..."
            className="flex-1 min-w-44 rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />

          {(activeTab === 'student_entries' || activeTab === 'late_entries' || activeTab === 'computer_movements') && (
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

          {activeTab === 'late_entries' && (
            <>
              <select
                value={filters.late_filter}
                onChange={(e) => setFilters({ ...filters, late_filter: e.target.value })}
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                <option value="">All Flagged</option>
                <option value="late_allowed">Late Entries (Allowed)</option>
                <option value="curfew_blocked">Hard-Blocked (Exceeded Limit)</option>
                <option value="repeat_offenders">Repeat Offenders</option>
              </select>
              <select
                value={filters.late_status}
                onChange={(e) => setFilters({ ...filters, late_status: e.target.value })}
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                <option value="">All Review Statuses</option>
                <option value="pending_review">Pending Review</option>
                <option value="warning_issued">Warning Issued</option>
                <option value="excused">Excused</option>
                <option value="action_taken">Action Taken</option>
                <option value="blocked_denied">Hard-Blocked</option>
              </select>
            </>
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
            max={filters.date_to || undefined}
            value={filters.date_from}
            onChange={(e) => setFilters({ ...filters, date_from: e.target.value })}
            aria-label="Date from"
            className="rounded-lg border border-slate-300 px-2.5 py-2 text-sm"
          />
          <input
            type="date"
            min={filters.date_from || undefined}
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
                          r.is_curfew_blocked
                            ? 'bg-rose-100 text-rose-800 border-rose-300'
                            : r.is_late_entry
                              ? 'bg-amber-50 text-amber-800 border-amber-300'
                              : r.result === 'entry_allowed'
                                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                : 'bg-rose-50 text-rose-700 border-rose-200'
                        }`}
                      >
                        {r.is_curfew_blocked
                          ? 'Blocked (Late)'
                          : r.is_late_entry
                            ? 'Allowed (Late)'
                            : r.result === 'entry_allowed'
                              ? 'Allowed'
                              : 'Rejected'}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600">{r.reason || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : activeTab === 'late_entries' ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 text-xs uppercase text-slate-500 border-b border-slate-200">
                <tr>
                  <th className="px-4 py-3">Date &amp; Time</th>
                  <th className="px-4 py-3">Student</th>
                  <th className="px-4 py-3">Checkpoint</th>
                  <th className="px-4 py-3">Lateness &amp; Offense</th>
                  <th className="px-4 py-3">Reason</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Actions</th>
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
                    <td className="px-4 py-3 text-xs text-slate-700">
                      {r.checkpoint ? `${r.checkpoint.name} (${r.checkpoint.code})` : '—'}
                    </td>
                    <td className="px-4 py-3 text-xs">
                      <span className={r.is_curfew_blocked ? 'font-bold text-rose-700' : 'font-semibold text-amber-800'}>
                        {r.minutes_late_label} late
                      </span>
                      <div className="mt-1 flex flex-wrap items-center gap-1">
                        <span className="rounded-full bg-slate-100 border border-slate-200 px-2 py-0.5 text-[10px] font-semibold text-slate-700">
                          Offense #{r.late_offense_number}
                        </span>
                        {r.is_repeated_offender && (
                          <span className="rounded-full bg-rose-600 px-2 py-0.5 text-[10px] font-bold text-white">
                            Repeated
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600">
                      <p>{r.late_reason || r.denial_or_warning_reason || '—'}</p>
                      {r.late_review_note && (
                        <p className="mt-0.5 text-[11px] text-slate-500">
                          Note: {r.late_review_note}
                        </p>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`inline-block rounded-full border px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap ${lateStatusClass(r.late_penalty_status)}`}
                      >
                        {LATE_STATUS_LABELS[r.late_penalty_status] || r.late_penalty_status}
                      </span>
                      {r.reviewed_by && (
                        <span className="block text-[10px] text-slate-400 mt-1">
                          by {r.reviewed_by.name}
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <RowActionsMenu
                        label={`Actions for ${r.student_number}`}
                        actions={[
                          {
                            label: 'Review Penalty',
                            onClick: () => openReviewModal(r),
                          },
                        ]}
                      />
                    </td>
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

      {reviewTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleSaveReview}
            className="w-full max-w-md rounded-2xl bg-white border border-slate-200 shadow-xl p-6 space-y-4"
          >
            <div>
              <h3 className="text-base font-bold text-slate-900">Review Late Entry</h3>
              <p className="text-xs text-slate-600 mt-0.5">
                {reviewTarget.student_name} ({reviewTarget.student_number}) · {reviewTarget.minutes_late_label} late · Offense #{reviewTarget.late_offense_number}
              </p>
            </div>

            <div className="space-y-1">
              <label htmlFor="review-status" className="text-xs font-semibold text-slate-700">
                Action / Status
              </label>
              <select
                id="review-status"
                value={reviewForm.late_penalty_status}
                onChange={(e) => setReviewForm({ ...reviewForm, late_penalty_status: e.target.value })}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800"
              >
                <option value="pending_review">Pending Review</option>
                <option value="warning_issued">Warning Issued</option>
                <option value="excused">Excused</option>
                <option value="action_taken">Action Taken (Disciplinary)</option>
                <option value="blocked_denied">Hard-Blocked</option>
              </select>
            </div>

            <div className="space-y-1">
              <label htmlFor="review-note" className="text-xs font-semibold text-slate-700">
                Admin Note (optional)
              </label>
              <textarea
                id="review-note"
                rows={3}
                maxLength={1000}
                value={reviewForm.late_review_note}
                onChange={(e) => setReviewForm({ ...reviewForm, late_review_note: e.target.value })}
                placeholder="e.g. Verbal warning given; dorm proctor notified."
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-800"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setReviewTarget(null)}
                disabled={savingReview}
                className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingReview}
                className="inline-flex items-center gap-2 rounded-lg bg-[#0f2942] hover:bg-[#173a5c] disabled:opacity-60 px-4 py-2 text-sm font-semibold text-white cursor-pointer"
              >
                {savingReview && <ButtonSpinner className="h-4 w-4" />}
                <span>{savingReview ? 'Saving…' : 'Save Review'}</span>
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
