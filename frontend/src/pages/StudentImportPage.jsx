import { useEffect, useRef, useState } from 'react';
import { ButtonSpinner, ProgressBar, TableSkeletonRows } from '../components/LoadingUI';
import ProtectedPhoto from '../components/ProtectedPhoto';
import RowActionsMenu from '../components/RowActionsMenu';
import StudentDetailModal from '../components/StudentDetailModal';
import { useAuth } from '../context/authContext';
import { useDisplayPreferences } from '../context/displayPreferencesContext';
import { API_BASE_URL, apiRequest, uploadFormDataWithProgress } from '../lib/api';

function generateProgressKey() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `imp_${crypto.randomUUID().replace(/-/g, '')}`;
  }
  return `imp_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`;
}

function formatBytes(bytes) {
  if (!bytes || bytes <= 0) return '0 KB';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function extractError(err) {
  const firstError = err.data?.errors
    ? Object.values(err.data.errors).flat()[0]
    : null;
  return firstError || err.message || 'Import operation failed.';
}

export default function StudentImportPage() {
  const { hasPermission } = useAuth();
  const { formatDateTime } = useDisplayPreferences();
  const canDeleteImport = hasPermission('students.import');

  const [selectedFile, setSelectedFile] = useState(null);
  const [submittingPreview, setSubmittingPreview] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [previewResult, setPreviewResult] = useState(null);

  const [imports, setImports] = useState([]);
  const [loadingHistory, setLoadingHistory] = useState(true);
  const [errorModal, setErrorModal] = useState(null);
  const [importedStudentsModal, setImportedStudentsModal] = useState(null);
  const [loadingBatchStudents, setLoadingBatchStudents] = useState(false);
  const [deleteImportTarget, setDeleteImportTarget] = useState(null);
  const [deletingImport, setDeletingImport] = useState(false);
  const [viewStudentId, setViewStudentId] = useState(null);
  const [feedback, setFeedback] = useState({ type: '', text: '' });
  const [importProgress, setImportProgress] = useState(null);
  const pollTimerRef = useRef(null);
  const mountedRef = useRef(true);

  function stopProgressPolling() {
    if (pollTimerRef.current) {
      window.clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  }

  function startProgressPolling(progressKey) {
    stopProgressPolling();
    pollTimerRef.current = window.setInterval(async () => {
      try {
        const res = await apiRequest(`/api/imports/students/progress/${encodeURIComponent(progressKey)}`);
        if (!mountedRef.current || !res?.progress) return;
        const p = res.progress;
        const detail =
          p.total > 0
            ? `${Number(p.processed || 0).toLocaleString()} / ${Number(p.total).toLocaleString()}`
            : '';
        setImportProgress({
          label: p.message || 'Processing…',
          detail,
          percent: p.percent ?? 0,
          tone: p.status === 'failed' ? 'error' : p.status === 'completed' ? 'success' : 'running',
        });
      } catch {
        // Ignore 404 while upload or initial processing starts.
      }
    }, 350);
  }

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (pollTimerRef.current) {
        window.clearInterval(pollTimerRef.current);
        pollTimerRef.current = null;
      }
    };
  }, []);

  async function refreshHistory() {
    const data = await apiRequest('/api/imports/students');
    setImports(data.imports || []);
  }

  useEffect(() => {
    let active = true;

    async function init() {
      try {
        const data = await apiRequest('/api/imports/students');
        if (!active) return;
        setImports(data.imports || []);
      } catch (err) {
        if (!active) return;
        setFeedback({ type: 'error', text: extractError(err) });
      } finally {
        if (active) setLoadingHistory(false);
      }
    }

    init();
    return () => {
      active = false;
    };
  }, []);

  async function handlePreview(event) {
    event.preventDefault();
    if (!selectedFile) return;

    const progressKey = generateProgressKey();
    setSubmittingPreview(true);
    setFeedback({ type: '', text: '' });
    setImportProgress({
      label: 'Uploading file…',
      detail: formatBytes(selectedFile.size),
      percent: 0,
      tone: 'running',
    });

    try {
      const formData = new FormData();
      formData.append('file', selectedFile);
      formData.append('progress_key', progressKey);

      const data = await uploadFormDataWithProgress(
        '/api/imports/students/preview',
        formData,
        ({ loaded, total, percent }) => {
          if (!mountedRef.current) return;
          if (percent < 100) {
            setImportProgress({
              label: `Uploading file… ${percent}%`,
              detail: `${formatBytes(loaded)} / ${formatBytes(total)}`,
              percent: Math.round(percent * 0.2),
              tone: 'running',
            });
          } else {
            setImportProgress({
              label: 'Validating spreadsheet rows…',
              detail: '',
              percent: 25,
              tone: 'running',
            });
            if (!pollTimerRef.current) {
              startProgressPolling(progressKey);
            }
          }
        },
      );

      stopProgressPolling();
      const totalRows = Number(data.summary?.total_rows ?? 0);
      const errCount = Number(data.summary?.error_count ?? 0);
      setImportProgress({
        label: `Validated ${totalRows.toLocaleString()} of ${totalRows.toLocaleString()} rows${
          errCount > 0 ? ` (${errCount} error${errCount === 1 ? '' : 's'})` : ''
        }`,
        detail: `${totalRows.toLocaleString()} / ${totalRows.toLocaleString()}`,
        percent: 100,
        tone: 'success',
      });
      setPreviewResult(data);
      setFeedback({ type: 'success', text: data.message });
      await refreshHistory();
    } catch (err) {
      stopProgressPolling();
      setImportProgress({
        label: extractError(err),
        detail: '',
        percent: 100,
        tone: 'error',
      });
      if (err.data?.errors || err.data?.import) {
        setPreviewResult(err.data);
      }
      setFeedback({ type: 'error', text: extractError(err) });
      await refreshHistory().catch(() => {});
    } finally {
      stopProgressPolling();
      setSubmittingPreview(false);
    }
  }

  async function handleConfirm() {
    if (!previewResult?.import?.id) return;

    const progressKey = generateProgressKey();
    const expectedRows = Number(previewResult.summary?.valid_rows ?? 0);
    setConfirming(true);
    setFeedback({ type: '', text: '' });
    setImportProgress({
      label:
        expectedRows > 0
          ? `Importing… 0 of ${expectedRows.toLocaleString()} rows`
          : 'Importing students…',
      detail: expectedRows > 0 ? `0 / ${expectedRows.toLocaleString()}` : '',
      percent: 5,
      tone: 'running',
    });
    startProgressPolling(progressKey);

    try {
      const data = await apiRequest(
        `/api/imports/students/${previewResult.import.id}/confirm`,
        {
          method: 'POST',
          body: JSON.stringify({ progress_key: progressKey }),
        },
      );
      stopProgressPolling();
      const processed = Number(data.import?.created_count || 0) + Number(data.import?.updated_count || 0);
      setImportProgress({
        label: `Imported ${processed.toLocaleString()} of ${processed.toLocaleString()} rows`,
        detail: `${processed.toLocaleString()} / ${processed.toLocaleString()}`,
        percent: 100,
        tone: 'success',
      });
      setFeedback({
        type: 'success',
        text: `${data.message} Photos imported: ${data.photos_imported_count || 0}.`,
      });
      setPreviewResult(null);
      setSelectedFile(null);
      await refreshHistory();
    } catch (err) {
      stopProgressPolling();
      setImportProgress({
        label: extractError(err),
        detail: '',
        percent: 100,
        tone: 'error',
      });
      setFeedback({ type: 'error', text: extractError(err) });
    } finally {
      stopProgressPolling();
      setConfirming(false);
    }
  }

  async function openErrorReport(importItem) {
    try {
      const data = await apiRequest(`/api/imports/students/${importItem.id}/errors`);
      setErrorModal(data);
    } catch (err) {
      setFeedback({ type: 'error', text: extractError(err) });
    }
  }

  async function openBatchStudents(importItem) {
    setLoadingBatchStudents(true);
    setFeedback({ type: '', text: '' });
    try {
      const data = await apiRequest(`/api/imports/students/${importItem.id}/students`);
      setImportedStudentsModal(data);
    } catch (err) {
      setFeedback({ type: 'error', text: extractError(err) });
    } finally {
      setLoadingBatchStudents(false);
    }
  }

  async function handleDeleteImportBatch() {
    if (!deleteImportTarget) return;

    setDeletingImport(true);
    setFeedback({ type: '', text: '' });
    try {
      const data = await apiRequest(`/api/imports/students/${deleteImportTarget.id}`, {
        method: 'DELETE',
      });
      setFeedback({ type: 'success', text: data.message });
      if (importedStudentsModal?.import?.id === deleteImportTarget.id) {
        setImportedStudentsModal(null);
      }
      if (previewResult?.import?.id === deleteImportTarget.id) {
        setPreviewResult(null);
      }
      if (errorModal?.import_id === deleteImportTarget.id) {
        setErrorModal(null);
      }
      setDeleteImportTarget(null);
      await refreshHistory();
    } catch (err) {
      setFeedback({ type: 'error', text: extractError(err) });
      setDeleteImportTarget(null);
    } finally {
      setDeletingImport(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <p className="text-sm text-slate-600">
          Import official student records (.xlsx, .ods, or .csv). Files are validated and previewed before committing to MySQL.
        </p>

        <a
          href={`${API_BASE_URL}/api/imports/students/template`}
          className="rounded-lg border border-slate-300 bg-white hover:bg-slate-50 px-4 py-2 text-xs font-semibold text-slate-800"
        >
          Download .xlsx Template
        </a>
      </div>

      {feedback.text && (
        <div
          className={`rounded-lg border px-4 py-3 text-sm ${
            feedback.type === 'error'
              ? 'border-rose-200 bg-rose-50 text-rose-700'
              : 'border-emerald-200 bg-emerald-50 text-emerald-700'
          }`}
        >
          {feedback.text}
        </div>
      )}

      <form
        onSubmit={handlePreview}
        className="rounded-xl bg-white p-6 border border-slate-200 shadow-xs space-y-4"
      >
        <h2 className="text-base font-bold text-slate-900">
          Step 1 — Upload &amp; Validate Spreadsheet
        </h2>
        <p className="text-xs text-slate-500">
          Required columns: <code className="bg-slate-100 px-1.5 py-0.5 rounded">student_id</code>,{' '}
          <code className="bg-slate-100 px-1.5 py-0.5 rounded">full_name</code>,{' '}
          <code className="bg-slate-100 px-1.5 py-0.5 rounded">academic_status</code>. Optional:{' '}
          <code className="bg-slate-100 px-1.5 py-0.5 rounded">email</code>,{' '}
          <code className="bg-slate-100 px-1.5 py-0.5 rounded">phone</code>,{' '}
          <code className="bg-slate-100 px-1.5 py-0.5 rounded">department</code>,{' '}
          <code className="bg-slate-100 px-1.5 py-0.5 rounded">college</code>,{' '}
          <code className="bg-slate-100 px-1.5 py-0.5 rounded">program</code>,{' '}
          <code className="bg-slate-100 px-1.5 py-0.5 rounded">academic_year</code>,{' '}
          <code className="bg-slate-100 px-1.5 py-0.5 rounded">barcode</code>,{' '}
          <code className="bg-slate-100 px-1.5 py-0.5 rounded">barcode_value</code>,{' '}
          <code className="bg-slate-100 px-1.5 py-0.5 rounded">student_photo</code> (embedded .xlsx photo or filename).
        </p>

        <div className="flex flex-wrap items-center gap-3">
          <input
            type="file"
            accept=".xlsx,.csv,.ods"
            required
            onChange={(e) => setSelectedFile(e.target.files?.[0] || null)}
            className="flex-1 min-w-64 text-sm text-slate-700 file:mr-3 file:rounded-lg file:border-0 file:bg-slate-100 file:px-3 file:py-2 file:text-xs file:font-semibold"
          />
          <button
            type="submit"
            disabled={submittingPreview || confirming || !selectedFile}
            className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#0f2942] hover:bg-[#173a5c] disabled:opacity-60 disabled:cursor-not-allowed px-5 py-2.5 text-sm font-semibold text-white cursor-pointer"
          >
            {submittingPreview && <ButtonSpinner className="h-3.5 w-3.5 text-white" />}
            {submittingPreview ? 'Validating…' : 'Preview & Validate'}
          </button>
        </div>

        {importProgress && (
          <div className="pt-2 border-t border-slate-100">
            <ProgressBar
              percent={importProgress.percent}
              label={importProgress.label}
              detail={importProgress.detail}
              tone={importProgress.tone}
            />
          </div>
        )}
      </form>

      {previewResult && (
        <section className="rounded-xl bg-white p-6 border border-[#2f5d8c] shadow-sm space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-slate-900">
                Step 2 — Import Preview ({previewResult.import?.file_name})
              </h2>
              <p className="text-xs text-slate-500">
                Nothing is saved to student records until you click Confirm Import below.
              </p>
            </div>

            {previewResult.import?.status === 'validated' && (previewResult.summary?.valid_rows || 0) > 0 && (
              <button
                type="button"
                onClick={handleConfirm}
                disabled={confirming || submittingPreview}
                className="inline-flex items-center justify-center gap-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 disabled:cursor-not-allowed px-5 py-2.5 text-sm font-semibold text-white cursor-pointer"
              >
                {confirming && <ButtonSpinner className="h-3.5 w-3.5 text-white" />}
                {confirming ? 'Importing…' : `Confirm Import (${previewResult.summary.valid_rows} valid rows)`}
              </button>
            )}
          </div>

          <div className="grid gap-3 sm:grid-cols-4">
            <div className="rounded-lg bg-slate-50 border border-slate-200 p-3">
              <p className="text-[11px] font-semibold uppercase text-slate-500">Total Rows</p>
              <p className="text-xl font-bold text-slate-900">{previewResult.summary?.total_rows || 0}</p>
            </div>
            <div className="rounded-lg bg-emerald-50 border border-emerald-200 p-3">
              <p className="text-[11px] font-semibold uppercase text-emerald-700">New</p>
              <p className="text-xl font-bold text-emerald-900">{previewResult.summary?.new_count || 0}</p>
            </div>
            <div className="rounded-lg bg-slate-50 border border-slate-200 p-3">
              <p className="text-[11px] font-semibold uppercase text-slate-500">Updates</p>
              <p className="text-xl font-bold text-slate-900">{previewResult.summary?.update_count || 0}</p>
            </div>
            <div className="rounded-lg bg-rose-50 border border-rose-200 p-3">
              <p className="text-[11px] font-semibold uppercase text-rose-700">Errors</p>
              <p className="text-xl font-bold text-rose-900">{previewResult.summary?.error_count || 0}</p>
            </div>
          </div>

          {Array.isArray(previewResult.preview_rows) && previewResult.preview_rows.length > 0 && (
            <div className="overflow-x-auto border border-slate-200 rounded-lg">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 uppercase text-slate-500 border-b border-slate-200">
                  <tr>
                    <th className="px-3 py-2">Row</th>
                    <th className="px-3 py-2">Action</th>
                    <th className="px-3 py-2">Photo</th>
                    <th className="px-3 py-2">University ID &amp; Barcode</th>
                    <th className="px-3 py-2">Full Name &amp; Contact</th>
                    <th className="px-3 py-2">Department / College</th>
                    <th className="px-3 py-2">Program / Year</th>
                    <th className="px-3 py-2">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {previewResult.preview_rows.map((row) => (
                    <tr key={`${row.row}-${row.student_number}`}>
                      <td className="px-3 py-2 text-slate-500">{row.row}</td>
                      <td className="px-3 py-2 font-semibold uppercase text-[#0f2942]">
                        {row.action.replace('_', ' ')}
                      </td>
                      <td className="px-3 py-2">
                        <ProtectedPhoto
                          path={row.preview_photo_url}
                          alt={row.full_name}
                          className="h-12 w-10 rounded-lg object-cover border border-slate-200"
                        />
                      </td>
                      <td className="px-3 py-2">
                        <span className="block font-mono font-medium text-slate-900">
                          {row.student_number}
                        </span>
                        {(row.barcode_value || row.has_barcode_image) && (
                          <span className="mt-0.5 inline-flex items-center gap-1 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-700">
                            Barcode: {row.barcode_value || row.student_number}
                            {row.has_barcode_image ? ' ✓' : ''}
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2">
                        <span className="block font-medium text-slate-900">{row.full_name}</span>
                        {(row.email || row.phone) && (
                          <span className="block text-[11px] text-slate-500">
                            {[row.email, row.phone].filter(Boolean).join(' · ')}
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2 text-slate-700">
                        <div>{row.department || '—'}</div>
                        {row.faculty_college && (
                          <div className="text-[11px] text-slate-500">{row.faculty_college}</div>
                        )}
                      </td>
                      <td className="px-3 py-2 text-slate-600">
                        {[row.program, row.year_batch].filter(Boolean).join(' · ') || '—'}
                      </td>
                      <td className="px-3 py-2">{row.academic_status_name}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {Array.isArray(previewResult.errors) && previewResult.errors.length > 0 && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 p-4 space-y-2">
              <p className="text-xs font-bold uppercase text-rose-800">
                Validation Errors ({previewResult.errors.length})
              </p>
              <ul className="space-y-1 text-xs text-rose-700 max-h-48 overflow-y-auto">
                {previewResult.errors.map((errItem, idx) => (
                  <li key={`${errItem.row}-${idx}`}>
                    Row {errItem.row}
                    {errItem.student_number ? ` (${errItem.student_number})` : ''}: {errItem.error}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
      )}

      {errorModal && (
        <section className="rounded-xl bg-white p-6 border border-rose-200 shadow-sm space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-base font-bold text-slate-900">
              Errors for {errorModal.file_name} ({errorModal.error_count})
            </h3>
            <button
              type="button"
              onClick={() => setErrorModal(null)}
              className="rounded-lg border border-slate-300 px-3 py-1 text-xs font-medium text-slate-700 cursor-pointer"
            >
              Close
            </button>
          </div>
          {errorModal.errors?.length === 0 ? (
            <p className="text-sm text-slate-500">No row errors recorded.</p>
          ) : (
            <ul className="space-y-1 text-xs text-rose-700 max-h-56 overflow-y-auto">
              {errorModal.errors.map((errItem, idx) => (
                <li key={`${errItem.row}-${idx}`}>
                  Row {errItem.row}
                  {errItem.student_number ? ` (${errItem.student_number})` : ''}: {errItem.error}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {importedStudentsModal && (
        <section className="rounded-xl bg-white p-6 border border-[#2f5d8c] shadow-sm space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-bold text-slate-900">
                Imported Students — {importedStudentsModal.import?.file_name} (
                {importedStudentsModal.students?.length || 0})
              </h3>
              <p className="text-xs text-slate-500">
                Students created or updated by this import batch. Student records are read-only and managed via Excel import from the main university system.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setImportedStudentsModal(null)}
              className="rounded-lg border border-slate-300 px-3 py-1 text-xs font-medium text-slate-700 cursor-pointer"
            >
              Close
            </button>
          </div>

          {(importedStudentsModal.students?.length || 0) === 0 ? (
            <p className="text-sm text-slate-500">
              No student records currently linked to this import batch.
            </p>
          ) : (
            <div className="overflow-x-auto border border-slate-200 rounded-lg">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 uppercase text-slate-500 border-b border-slate-200">
                  <tr>
                    <th className="px-3 py-2">Photo</th>
                    <th className="px-3 py-2">Student</th>
                    <th className="px-3 py-2">Department / Program</th>
                    <th className="px-3 py-2">Status</th>
                    <th className="px-3 py-2">Import</th>
                    <th className="px-3 py-2 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {importedStudentsModal.students.map((st) => (
                    <tr key={st.id} className="hover:bg-slate-50">
                      <td className="px-3 py-2">
                        <ProtectedPhoto
                          path={st.photo_url}
                          alt={st.full_name}
                          className="h-11 w-9 rounded-lg object-cover border border-slate-200"
                        />
                      </td>
                      <td className="px-3 py-2">
                        <button
                          type="button"
                          onClick={() => setViewStudentId(st.id)}
                          className="block font-semibold text-slate-900 hover:text-[#0f2942] hover:underline text-left cursor-pointer"
                        >
                          {st.full_name}
                        </button>
                        <span className="block font-mono text-[11px] text-slate-500">
                          {st.student_number}
                        </span>
                        {(st.email || st.phone) && (
                          <span className="block text-[11px] text-slate-500">
                            {[st.email, st.phone].filter(Boolean).join(' · ')}
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2 text-slate-700">
                        <div>{st.department || '—'}</div>
                        <div className="text-[11px] text-slate-500">
                          {[st.faculty_college, st.program, st.year_batch].filter(Boolean).join(' · ') || '—'}
                        </div>
                      </td>
                      <td className="px-3 py-2">{st.academic_status_name}</td>
                      <td className="px-3 py-2">
                        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold uppercase text-slate-700">
                          {st.import_action}
                        </span>
                      </td>
                      <td className="px-3 py-2 text-right whitespace-nowrap">
                        <RowActionsMenu
                          label={`Actions for ${st.full_name}`}
                          actions={[
                            {
                              label: 'View Details',
                              tone: 'primary',
                              onClick: () => setViewStudentId(st.id),
                            },
                          ]}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      <section className="rounded-xl bg-white border border-slate-200 shadow-xs overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-bold text-slate-900">Import History</h2>
          {loadingBatchStudents && (
            <span className="inline-flex items-center gap-1.5 text-xs text-slate-500">
              <ButtonSpinner className="h-3 w-3 text-[#0f2942]" />
              Loading imported students…
            </span>
          )}
        </div>

        {deleteImportTarget && (
          <div className="p-4 bg-rose-50 border-b border-rose-200 flex flex-wrap items-center justify-between gap-3">
            <div className="text-xs text-rose-900">
              <p className="font-bold">
                Delete import batch &ldquo;{deleteImportTarget.file_name}&rdquo;?
              </p>
              <p className="text-rose-700">
                {deleteImportTarget.status === 'completed' ||
                deleteImportTarget.status === 'completed_with_errors'
                  ? 'This removes only the import history entry. All student records remain preserved.'
                  : 'This unconfirmed import file and its staged preview photos will be deleted permanently.'}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setDeleteImportTarget(null)}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deletingImport}
                onClick={() => handleDeleteImportBatch()}
                className="rounded-lg border border-rose-300 bg-white hover:bg-rose-100 disabled:opacity-60 px-3 py-1.5 text-xs font-semibold text-rose-800 cursor-pointer"
              >
                {deletingImport
                  ? 'Deleting…'
                  : deleteImportTarget.status === 'completed' ||
                      deleteImportTarget.status === 'completed_with_errors'
                    ? 'Delete History Only'
                    : 'Delete Batch'}
              </button>
            </div>
          </div>
        )}

        {loadingHistory ? (
          <TableSkeletonRows rows={5} columns={5} />
        ) : imports.length === 0 ? (
          <div className="p-6 text-sm text-slate-500">No imports uploaded yet.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 text-xs uppercase text-slate-500 border-b border-slate-200">
                <tr>
                  <th className="px-4 py-3">File</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Summary</th>
                  <th className="px-4 py-3">Uploaded By</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {imports.map((imp) => (
                  <tr key={imp.id} className="hover:bg-slate-50">
                    <td className="px-4 py-3 font-medium text-slate-900">
                      {imp.file_name}
                      <span className="block text-xs text-slate-500">
                        {imp.created_at ? formatDateTime(imp.created_at) : ''}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-800">
                        {imp.status}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-700">
                      Total: {imp.total_rows} · Created: {imp.created_count} · Updated: {imp.updated_count}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600">
                      {imp.uploader?.name || '—'}
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <RowActionsMenu
                        label={`Actions for ${imp.file_name}`}
                        actions={[
                          {
                            label: 'View Students',
                            tone: 'primary',
                            hidden: !(imp.status === 'completed' || imp.status === 'completed_with_errors'),
                            onClick: () => openBatchStudents(imp),
                          },
                          {
                            label: `Errors (${imp.error_count})`,
                            tone: 'warning',
                            hidden: !(imp.error_count > 0),
                            onClick: () => openErrorReport(imp),
                          },
                          {
                            label: 'Delete',
                            tone: 'danger',
                            hidden: !canDeleteImport,
                            onClick: () => setDeleteImportTarget(imp),
                          },
                        ]}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {viewStudentId && (
        <StudentDetailModal
          studentId={viewStudentId}
          onClose={() => setViewStudentId(null)}
        />
      )}
    </div>
  );
}
