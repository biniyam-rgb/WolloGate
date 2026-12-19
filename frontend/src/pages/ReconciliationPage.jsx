import { useEffect, useState } from 'react';
import { apiRequest } from '../lib/api';

function extractError(err) {
  const firstError = err.data?.errors
    ? Object.values(err.data.errors).flat()[0]
    : null;
  return firstError || err.message || 'Reconciliation failed.';
}

export default function ReconciliationPage() {
  const [tempStudents, setTempStudents] = useState([]);
  const [tempStaff, setTempStaff] = useState([]);
  const [logs, setLogs] = useState([]);
  const [officialStudents, setOfficialStudents] = useState([]);
  const [officialStaff, setOfficialStaff] = useState([]);

  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState({ type: '', text: '' });
  const [reviewTarget, setReviewTarget] = useState(null); // { recordType, record }
  const [action, setAction] = useState('merge');
  const [officialId, setOfficialId] = useState('');
  const [officialIdentifier, setOfficialIdentifier] = useState('');
  const [notes, setNotes] = useState('');

  async function loadAll() {
    const [reconData, studentData, staffData] = await Promise.all([
      apiRequest('/api/reconciliation'),
      apiRequest('/api/students?is_temporary=false&per_page=100'),
      apiRequest('/api/staff-members?is_temporary=false&per_page=100'),
    ]);

    setTempStudents(reconData.temporary_students || []);
    setTempStaff(reconData.temporary_staff_members || []);
    setLogs(reconData.reconciliation_logs || []);
    setOfficialStudents(studentData.students || []);
    setOfficialStaff(staffData.staff_members || []);
  }

  useEffect(() => {
    let active = true;

    async function init() {
      try {
        const [reconData, studentData, staffData] = await Promise.all([
          apiRequest('/api/reconciliation'),
          apiRequest('/api/students?is_temporary=false&per_page=100'),
          apiRequest('/api/staff-members?is_temporary=false&per_page=100'),
        ]);
        if (!active) return;
        setTempStudents(reconData.temporary_students || []);
        setTempStaff(reconData.temporary_staff_members || []);
        setLogs(reconData.reconciliation_logs || []);
        setOfficialStudents(studentData.students || []);
        setOfficialStaff(staffData.staff_members || []);
      } catch (err) {
        if (!active) return;
        setFeedback({ type: 'error', text: extractError(err) });
      } finally {
        if (active) setLoading(false);
      }
    }

    init();
    return () => {
      active = false;
    };
  }, []);

  function startReview(recordType, record) {
    setReviewTarget({ recordType, record });
    setAction('merge');
    setOfficialId('');
    setOfficialIdentifier(
      recordType === 'student' ? record.student_number || '' : record.staff_number || '',
    );
    setNotes('');
  }

  async function handleSubmitReview(event) {
    event.preventDefault();
    if (!reviewTarget) return;
    setFeedback({ type: '', text: '' });

    try {
      const data = await apiRequest('/api/reconciliation/review', {
        method: 'POST',
        body: JSON.stringify({
          record_type: reviewTarget.recordType,
          action,
          temporary_id: reviewTarget.record.id,
          official_id: action === 'merge' ? Number(officialId) : null,
          official_identifier: action === 'promote' ? officialIdentifier : null,
          notes,
        }),
      });
      setFeedback({ type: 'success', text: data.message });
      setReviewTarget(null);
      await loadAll();
    } catch (err) {
      setFeedback({ type: 'error', text: extractError(err) });
    }
  }

  return (
    <div className="space-y-6">
      <p className="text-sm text-slate-600">
        Reconcile unofficial temporary student or staff records against official university records while preserving all linked computers and history.
      </p>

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

      {reviewTarget && (
        <form
          onSubmit={handleSubmitReview}
          className="rounded-xl bg-white p-6 border border-[#2f5d8c] shadow-sm space-y-4"
        >
          <h3 className="text-base font-bold text-slate-900">
            Reconcile Temporary {reviewTarget.recordType === 'student' ? 'Student' : 'Staff'}:{' '}
            {reviewTarget.record.full_name}
          </h3>

          <div className="flex flex-wrap gap-4 text-sm">
            <label className="flex items-center gap-2">
              <input
                type="radio"
                name="recon-action"
                checked={action === 'merge'}
                onChange={() => setAction('merge')}
              />
              Merge into an existing official record (moves linked computers)
            </label>
            <label className="flex items-center gap-2">
              <input
                type="radio"
                name="recon-action"
                checked={action === 'promote'}
                onChange={() => setAction('promote')}
              />
              Promote this record directly to official
            </label>
          </div>

          {action === 'merge' ? (
            <select
              required
              value={officialId}
              onChange={(e) => setOfficialId(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
            >
              <option value="">Select Official Record</option>
              {(reviewTarget.recordType === 'student' ? officialStudents : officialStaff).map(
                (official) => (
                  <option key={official.id} value={official.id}>
                    {official.full_name} (
                    {reviewTarget.recordType === 'student'
                      ? official.student_number
                      : official.staff_number || 'No ID'}
                    )
                  </option>
                ),
              )}
            </select>
          ) : (
            <input
              type="text"
              placeholder="Confirmed Official University / Staff ID"
              value={officialIdentifier}
              onChange={(e) => setOfficialIdentifier(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          )}

          <input
            type="text"
            placeholder="Verification notes (optional)"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setReviewTarget(null)}
              className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-lg bg-[#0f2942] hover:bg-[#173a5c] px-4 py-2 text-sm font-semibold text-white cursor-pointer"
            >
              Confirm Reconciliation
            </button>
          </div>
        </form>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="rounded-xl bg-white border border-slate-200 shadow-xs overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-900">
              Temporary Students ({tempStudents.length})
            </h2>
          </div>
          {loading ? (
            <div className="p-4 text-sm text-slate-500">Loading...</div>
          ) : tempStudents.length === 0 ? (
            <div className="p-4 text-sm text-slate-500">No temporary student records pending.</div>
          ) : (
            <div className="divide-y divide-slate-200">
              {tempStudents.map((s) => (
                <div key={s.id} className="p-4 flex items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-semibold text-slate-900">{s.full_name}</p>
                    <p className="text-xs font-mono text-slate-500">
                      {s.student_number} · {s.computers_count} linked PC(s)
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => startReview('student', s)}
                    className="rounded-lg bg-[#0f2942] hover:bg-[#173a5c] px-3 py-1.5 text-xs font-semibold text-white cursor-pointer"
                  >
                    Reconcile
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="rounded-xl bg-white border border-slate-200 shadow-xs overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-900">
              Temporary Staff Owners ({tempStaff.length})
            </h2>
          </div>
          {loading ? (
            <div className="p-4 text-sm text-slate-500">Loading...</div>
          ) : tempStaff.length === 0 ? (
            <div className="p-4 text-sm text-slate-500">No temporary staff records pending.</div>
          ) : (
            <div className="divide-y divide-slate-200">
              {tempStaff.map((m) => (
                <div key={m.id} className="p-4 flex items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-semibold text-slate-900">{m.full_name}</p>
                    <p className="text-xs font-mono text-slate-500">
                      {m.staff_number || 'No ID'} · {m.computers_count} linked PC(s)
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => startReview('staff_member', m)}
                    className="rounded-lg bg-[#0f2942] hover:bg-[#173a5c] px-3 py-1.5 text-xs font-semibold text-white cursor-pointer"
                  >
                    Reconcile
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      <section className="rounded-xl bg-white border border-slate-200 shadow-xs overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200">
          <h2 className="text-sm font-bold text-slate-900">Reconciliation History</h2>
        </div>
        {logs.length === 0 ? (
          <div className="p-4 text-sm text-slate-500">No reconciliation logs yet.</div>
        ) : (
          <div className="divide-y divide-slate-200">
            {logs.map((log) => (
              <div key={log.id} className="p-4 flex flex-wrap items-center justify-between gap-2 text-sm">
                <div>
                  <span className="font-semibold text-slate-900">{log.record_type}</span>{' '}
                  <span className="font-mono text-xs text-slate-500">({log.match_identifier || '—'})</span>{' '}
                  <span className="rounded-full bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-xs font-semibold text-emerald-700">
                    {log.match_status}
                  </span>
                  {log.notes && <p className="text-xs text-slate-600 mt-1">{log.notes}</p>}
                </div>
                <span className="text-xs text-slate-500">
                  {log.reviewed_at ? new Date(log.reviewed_at).toLocaleString() : ''}
                  {log.reviewer ? ` · ${log.reviewer.username}` : ''}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
