import { useEffect, useState } from 'react';
import { API_BASE_URL, apiRequest } from '../lib/api';

function extractError(err) {
  const firstError = err.data?.errors
    ? Object.values(err.data.errors).flat()[0]
    : null;
  return firstError || err.message || 'Import operation failed.';
}

export default function StudentImportPage() {
  const [selectedFile, setSelectedFile] = useState(null);
  const [submittingPreview, setSubmittingPreview] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [previewResult, setPreviewResult] = useState(null);

  const [imports, setImports] = useState([]);
  const [loadingHistory, setLoadingHistory] = useState(true);
  const [errorModal, setErrorModal] = useState(null);
  const [feedback, setFeedback] = useState({ type: '', text: '' });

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

    setSubmittingPreview(true);
    setFeedback({ type: '', text: '' });

    try {
      const formData = new FormData();
      formData.append('file', selectedFile);

      const data = await apiRequest('/api/imports/students/preview', {
        method: 'POST',
        body: formData,
      });

      setPreviewResult(data);
      setFeedback({ type: 'success', text: data.message });
      await refreshHistory();
    } catch (err) {
      if (err.data?.errors || err.data?.import) {
        setPreviewResult(err.data);
      }
      setFeedback({ type: 'error', text: extractError(err) });
      await refreshHistory().catch(() => {});
    } finally {
      setSubmittingPreview(false);
    }
  }

  async function handleConfirm() {
    if (!previewResult?.import?.id) return;

    setConfirming(true);
    setFeedback({ type: '', text: '' });

    try {
      const data = await apiRequest(
        `/api/imports/students/${previewResult.import.id}/confirm`,
        {
          method: 'POST',
          body: JSON.stringify({}),
        },
      );
      setFeedback({
        type: 'success',
        text: `${data.message} Reconciled temporary records: ${data.reconciled_count}.`,
      });
      setPreviewResult(null);
      setSelectedFile(null);
      await refreshHistory();
    } catch (err) {
      setFeedback({ type: 'error', text: extractError(err) });
    } finally {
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
          <code className="bg-slate-100 px-1.5 py-0.5 rounded">academic_year</code>.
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
            disabled={submittingPreview || !selectedFile}
            className="rounded-lg bg-[#0f2942] hover:bg-[#173a5c] disabled:opacity-60 px-5 py-2.5 text-sm font-semibold text-white cursor-pointer"
          >
            {submittingPreview ? 'Validating...' : 'Preview & Validate'}
          </button>
        </div>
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
                disabled={confirming}
                className="rounded-lg bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 px-5 py-2.5 text-sm font-semibold text-white cursor-pointer"
              >
                {confirming ? 'Importing...' : `Confirm Import (${previewResult.summary.valid_rows} valid rows)`}
              </button>
            )}
          </div>

          <div className="grid gap-3 sm:grid-cols-5">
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
            <div className="rounded-lg bg-amber-50 border border-amber-200 p-3">
              <p className="text-[11px] font-semibold uppercase text-amber-800">Reconcile Temp</p>
              <p className="text-xl font-bold text-amber-900">{previewResult.summary?.reconcile_count || 0}</p>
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
                    <th className="px-3 py-2">University ID</th>
                    <th className="px-3 py-2">Full Name</th>
                    <th className="px-3 py-2">Email</th>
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
                      <td className="px-3 py-2 font-mono">{row.student_number}</td>
                      <td className="px-3 py-2 font-medium">{row.full_name}</td>
                      <td className="px-3 py-2 text-slate-600">{row.email || '—'}</td>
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

      <section className="rounded-xl bg-white border border-slate-200 shadow-xs overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200">
          <h2 className="text-sm font-bold text-slate-900">Import History</h2>
        </div>

        {loadingHistory ? (
          <div className="p-6 text-sm text-slate-500">Loading import history...</div>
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
                  <th className="px-4 py-3 text-right">Errors</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {imports.map((imp) => (
                  <tr key={imp.id} className="hover:bg-slate-50">
                    <td className="px-4 py-3 font-medium text-slate-900">
                      {imp.file_name}
                      <span className="block text-xs text-slate-500">
                        {imp.created_at ? new Date(imp.created_at).toLocaleString() : ''}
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
                    <td className="px-4 py-3 text-right">
                      {imp.error_count > 0 ? (
                        <button
                          type="button"
                          onClick={() => openErrorReport(imp)}
                          className="text-xs font-semibold text-rose-700 hover:underline cursor-pointer"
                        >
                          View {imp.error_count} error(s)
                        </button>
                      ) : (
                        <span className="text-xs text-emerald-700 font-medium">0</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
