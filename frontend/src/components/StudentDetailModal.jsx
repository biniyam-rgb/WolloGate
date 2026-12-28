import { useEffect, useState } from 'react';
import { useAuth } from '../context/authContext';
import { useDisplayPreferences } from '../context/displayPreferencesContext';
import ProtectedPhoto from './ProtectedPhoto';
import { apiRequest } from '../lib/api';

function statusBadgeClass(code) {
  if (code === 'active') return 'bg-emerald-50 text-emerald-700 border-emerald-200';
  if (code === 'pending_verification') return 'bg-amber-50 text-amber-800 border-amber-200';
  return 'bg-rose-50 text-rose-700 border-rose-200';
}

function movementStateLabel(state) {
  if (state === 'recorded_outside') return 'Outside campus';
  if (state === 'recorded_inside') return 'Inside campus';
  return 'No movements yet';
}

export default function StudentDetailModal({
  studentId,
  onClose,
  onEdit = null,
  onManagePhoto = null,
  onDelete = null,
}) {
  const { hasPermission } = useAuth();
  const { formatDateTime } = useDisplayPreferences();
  const canViewEntries = hasPermission('reports.view_all');
  const [detail, setDetail] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!studentId) return undefined;

    let active = true;

    async function load() {
      try {
        const data = await apiRequest(`/api/students/${studentId}`);
        if (!active) return;
        setDetail(data);
        setError('');
      } catch (err) {
        if (!active) return;
        setError(err.message || 'Unable to load student information.');
      } finally {
        if (active) setLoading(false);
      }
    }

    load();
    return () => {
      active = false;
    };
  }, [studentId]);

  useEffect(() => {
    function handleKeyDown(event) {
      if (event.key === 'Escape') onClose();
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  if (!studentId) return null;

  const student = detail?.student || null;
  const computers = detail?.computers || [];
  const verifications = detail?.recent_verifications || [];
  const statusHistory = detail?.status_history || [];
  const allowsEntry = Boolean(student?.status_definition?.allows_campus_entry) && !student?.is_temporary;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Student information"
    >
      <div
        className="w-full max-w-3xl max-h-[90vh] overflow-y-auto rounded-2xl bg-white shadow-2xl border border-slate-200"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sticky top-0 z-10 bg-white border-b border-slate-200 px-6 py-4 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-lg font-bold text-slate-900 truncate">
              {student ? student.full_name : 'Student Information'}
            </h2>
            {student && (
              <p className="font-mono text-xs text-slate-500">{student.student_number}</p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-300 bg-white hover:bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 cursor-pointer shrink-0"
          >
            Close
          </button>
        </div>

        <div className="p-6 space-y-6">
          {loading ? (
            <p className="text-sm text-slate-500 py-8 text-center">Loading student information...</p>
          ) : error ? (
            <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
              {error}
            </div>
          ) : student ? (
            <>
              <div className="flex flex-col sm:flex-row gap-6">
                <div className="shrink-0 flex flex-col items-center gap-2">
                  <ProtectedPhoto
                    path={student.photo_url}
                    alt={student.full_name}
                    className="h-40 w-32 rounded-xl object-cover border border-slate-200"
                  />
                  <span className="text-[11px] text-slate-500">
                    {student.has_photo ? 'Official photo on file' : 'No photo uploaded'}
                  </span>
                </div>

                <div className="flex-1 space-y-4">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold ${statusBadgeClass(student.academic_status)}`}
                    >
                      {student.status_definition?.name || student.academic_status}
                    </span>
                    <span
                      className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold ${
                        allowsEntry
                          ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                          : 'bg-rose-50 text-rose-700 border-rose-200'
                      }`}
                    >
                      {allowsEntry ? 'Campus Entry Allowed' : 'Campus Entry Restricted'}
                    </span>
                    <span className="rounded-full bg-slate-100 border border-slate-200 px-2.5 py-0.5 text-xs font-medium text-slate-700">
                      {student.is_temporary ? 'Temporary Record' : student.data_source}
                    </span>
                  </div>

                  <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-3 text-sm">
                    <div>
                      <dt className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                        University ID
                      </dt>
                      <dd className="font-mono font-medium text-slate-900">
                        {student.student_number}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                        Full Name
                      </dt>
                      <dd className="font-medium text-slate-900">{student.full_name}</dd>
                    </div>
                    <div>
                      <dt className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                        Email
                      </dt>
                      <dd className="text-slate-700 break-all">{student.email || '—'}</dd>
                    </div>
                    <div>
                      <dt className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                        Phone
                      </dt>
                      <dd className="text-slate-700">{student.phone || '—'}</dd>
                    </div>
                    <div>
                      <dt className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                        Department
                      </dt>
                      <dd className="text-slate-700">{student.department || '—'}</dd>
                    </div>
                    <div>
                      <dt className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                        College / Faculty
                      </dt>
                      <dd className="text-slate-700">{student.faculty_college || '—'}</dd>
                    </div>
                    <div>
                      <dt className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                        Program
                      </dt>
                      <dd className="text-slate-700">{student.program || '—'}</dd>
                    </div>
                    <div>
                      <dt className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                        Year / Batch
                      </dt>
                      <dd className="text-slate-700">{student.year_batch || '—'}</dd>
                    </div>
                    <div>
                      <dt className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                        Last Synced
                      </dt>
                      <dd className="text-xs text-slate-600">{formatDateTime(student.last_synced_at)}</dd>
                    </div>
                    <div>
                      <dt className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                        Last Updated
                      </dt>
                      <dd className="text-xs text-slate-600">{formatDateTime(student.updated_at)}</dd>
                    </div>
                  </dl>
                </div>
              </div>

              {(onManagePhoto || onEdit || onDelete) && (
                <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-slate-200">
                  {onManagePhoto && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onManagePhoto(student);
                      }}
                      className="rounded-lg border border-slate-300 bg-white hover:bg-slate-50 px-3.5 py-1.5 text-xs font-semibold text-slate-700 cursor-pointer"
                    >
                      {student.has_photo ? 'Change Photo' : 'Add Photo'}
                    </button>
                  )}
                  {onEdit && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onEdit(student);
                      }}
                      className="rounded-lg bg-[#0f2942] hover:bg-[#173a5c] px-3.5 py-1.5 text-xs font-semibold text-white cursor-pointer"
                    >
                      Edit Student
                    </button>
                  )}
                  {onDelete && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onDelete(student);
                      }}
                      className="rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 px-3.5 py-1.5 text-xs font-semibold text-rose-700 cursor-pointer ml-auto"
                    >
                      Delete Student
                    </button>
                  )}
                </div>
              )}

              <section className="space-y-2">
                <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500">
                  Registered Computers ({student.computers_count ?? computers.length})
                </h3>
                {computers.length === 0 ? (
                  <p className="text-xs text-slate-500 rounded-lg bg-slate-50 border border-slate-200 px-3 py-2.5">
                    No personal computers registered for this student.
                  </p>
                ) : (
                  <div className="overflow-x-auto border border-slate-200 rounded-lg">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-50 text-slate-500 border-b border-slate-200">
                        <tr>
                          <th className="px-3 py-2">Code</th>
                          <th className="px-3 py-2">Device</th>
                          <th className="px-3 py-2">Serial</th>
                          <th className="px-3 py-2">Status</th>
                          <th className="px-3 py-2">Location</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {computers.map((pc) => (
                          <tr key={pc.id}>
                            <td className="px-3 py-2 font-mono font-medium text-slate-900">
                              {pc.registration_code}
                            </td>
                            <td className="px-3 py-2 text-slate-700">
                              {pc.brand} {pc.model}
                            </td>
                            <td className="px-3 py-2 font-mono text-slate-600">{pc.serial_number}</td>
                            <td className="px-3 py-2 capitalize text-slate-700">{pc.status}</td>
                            <td className="px-3 py-2 text-slate-600">
                              {movementStateLabel(pc.current_movement_state)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>

              {canViewEntries && (
                <section className="space-y-2">
                  <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500">
                    Recent Campus Entry Verifications ({student.verifications_count ?? verifications.length})
                  </h3>
                  {verifications.length === 0 ? (
                    <p className="text-xs text-slate-500 rounded-lg bg-slate-50 border border-slate-200 px-3 py-2.5">
                      No gate entry scans recorded yet.
                    </p>
                  ) : (
                    <div className="overflow-x-auto border border-slate-200 rounded-lg">
                      <table className="w-full text-left text-xs">
                        <thead className="bg-slate-50 text-slate-500 border-b border-slate-200">
                          <tr>
                            <th className="px-3 py-2">Time</th>
                            <th className="px-3 py-2">Checkpoint</th>
                            <th className="px-3 py-2">Method</th>
                            <th className="px-3 py-2">Result</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {verifications.map((v) => (
                            <tr key={v.id}>
                              <td className="px-3 py-2 text-slate-600 whitespace-nowrap">
                                {formatDateTime(v.verified_at)}
                              </td>
                              <td className="px-3 py-2 text-slate-700">
                                {v.checkpoint ? `${v.checkpoint.name} (${v.checkpoint.code})` : '—'}
                              </td>
                              <td className="px-3 py-2 text-slate-600">
                                {v.method === 'manual_search' ? 'Manual search' : 'Barcode'}
                              </td>
                              <td className="px-3 py-2">
                                <span
                                  className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                                    v.result === 'entry_allowed'
                                      ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                      : 'bg-rose-50 text-rose-700 border-rose-200'
                                  }`}
                                >
                                  {v.result === 'entry_allowed' ? 'Allowed' : 'Rejected'}
                                </span>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </section>
              )}

              <section className="space-y-2">
                <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500">
                  Academic Status &amp; Import History ({statusHistory.length})
                </h3>
                {statusHistory.length === 0 ? (
                  <p className="text-xs text-slate-500 rounded-lg bg-slate-50 border border-slate-200 px-3 py-2.5">
                    No status history recorded yet.
                  </p>
                ) : (
                  <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg px-3">
                    {statusHistory.map((entry) => (
                      <div key={entry.id} className="py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                        <div>
                          <span className="font-mono text-slate-500">
                            {entry.previous_status || 'initial'} &rarr;{' '}
                          </span>
                          <span className="font-semibold text-slate-900">{entry.new_status}</span>
                          {entry.reason && (
                            <span className="ml-2 text-slate-600">({entry.reason})</span>
                          )}
                          {entry.data_import?.file_name && (
                            <span className="ml-2 text-slate-500">
                              [Import: {entry.data_import.file_name}]
                            </span>
                          )}
                        </div>
                        <span className="text-slate-500">
                          {formatDateTime(entry.changed_at)}
                          {entry.changed_by ? ` · ${entry.changed_by.username}` : ''}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
}
