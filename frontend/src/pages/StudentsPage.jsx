import { useCallback, useEffect, useState } from 'react';
import ProtectedPhoto from '../components/ProtectedPhoto';
import { useAuth } from '../context/authContext';
import { apiRequest } from '../lib/api';

const EMPTY_STUDENT_FORM = {
  student_number: '',
  full_name: '',
  email: '',
  phone: '',
  department: '',
  faculty_college: '',
  program: '',
  year_batch: '',
  academic_status: 'active',
  is_temporary: false,
  reason: '',
};

const EMPTY_STAFF_MEMBER_FORM = {
  staff_number: '',
  full_name: '',
  email: '',
  phone: '',
  department: '',
  job_title: '',
  is_temporary: false,
};

function statusBadgeClass(code) {
  if (code === 'active') {
    return 'bg-emerald-50 text-emerald-700 border-emerald-200';
  }
  if (code === 'pending_verification') {
    return 'bg-amber-50 text-amber-800 border-amber-200';
  }
  return 'bg-rose-50 text-rose-700 border-rose-200';
}

function extractError(err) {
  const firstError = err.data?.errors
    ? Object.values(err.data.errors).flat()[0]
    : null;
  return firstError || err.message || 'Operation failed.';
}

export default function StudentsPage() {
  const { hasPermission } = useAuth();
  const canManage = hasPermission('students.manage');

  const [activeTab, setActiveTab] = useState('students');
  const [feedback, setFeedback] = useState({ type: '', text: '' });

  // Student state
  const [students, setStudents] = useState([]);
  const [statuses, setStatuses] = useState([]);
  const [studentSearch, setStudentSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [tempFilter, setTempFilter] = useState('');
  const [loadingStudents, setLoadingStudents] = useState(true);

  const [showCreateStudent, setShowCreateStudent] = useState(false);
  const [createStudentForm, setCreateStudentForm] = useState(EMPTY_STUDENT_FORM);
  const [editingStudent, setEditingStudent] = useState(null);
  const [editStudentForm, setEditStudentForm] = useState(EMPTY_STUDENT_FORM);

  const [historyTarget, setHistoryTarget] = useState(null);
  const [historyItems, setHistoryItems] = useState([]);

  // Staff member state
  const [staffMembers, setStaffMembers] = useState([]);
  const [staffSearch, setStaffSearch] = useState('');
  const [loadingStaff, setLoadingStaff] = useState(true);
  const [showCreateStaff, setShowCreateStaff] = useState(false);
  const [createStaffForm, setCreateStaffForm] = useState(EMPTY_STAFF_MEMBER_FORM);
  const [editingStaff, setEditingStaff] = useState(null);
  const [editStaffForm, setEditStaffForm] = useState(EMPTY_STAFF_MEMBER_FORM);

  // Photo modal state
  const [photoTarget, setPhotoTarget] = useState(null); // { type: 'student' | 'staff', record }
  const [photoFile, setPhotoFile] = useState(null);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);

  const fetchStudents = useCallback(
    async (searchVal = studentSearch, statusVal = statusFilter, tempVal = tempFilter) => {
      const params = new URLSearchParams();
      if (searchVal.trim()) params.set('search', searchVal.trim());
      if (statusVal) params.set('academic_status', statusVal);
      if (tempVal !== '') params.set('is_temporary', tempVal);
      const query = params.toString() ? `?${params.toString()}` : '';
      const data = await apiRequest(`/api/students${query}`);
      setStudents(data.students || []);
      if (Array.isArray(data.academic_statuses)) {
        setStatuses(data.academic_statuses);
      }
    },
    [studentSearch, statusFilter, tempFilter],
  );

  const fetchStaffMembers = useCallback(
    async (searchVal = staffSearch) => {
      const params = new URLSearchParams();
      if (searchVal.trim()) params.set('search', searchVal.trim());
      const query = params.toString() ? `?${params.toString()}` : '';
      const data = await apiRequest(`/api/staff-members${query}`);
      setStaffMembers(data.staff_members || []);
    },
    [staffSearch],
  );

  useEffect(() => {
    let active = true;

    async function init() {
      try {
        const [studentData, staffData] = await Promise.all([
          apiRequest('/api/students'),
          apiRequest('/api/staff-members'),
        ]);
        if (!active) return;
        setStudents(studentData.students || []);
        setStatuses(studentData.academic_statuses || []);
        setStaffMembers(staffData.staff_members || []);
      } catch (err) {
        if (!active) return;
        setFeedback({ type: 'error', text: extractError(err) });
      } finally {
        if (active) {
          setLoadingStudents(false);
          setLoadingStaff(false);
        }
      }
    }

    init();
    return () => {
      active = false;
    };
  }, []);

  async function handleCreateStudent(event) {
    event.preventDefault();
    setFeedback({ type: '', text: '' });
    try {
      const data = await apiRequest('/api/students', {
        method: 'POST',
        body: JSON.stringify(createStudentForm),
      });
      setFeedback({ type: 'success', text: data.message });
      setCreateStudentForm(EMPTY_STUDENT_FORM);
      setShowCreateStudent(false);
      await fetchStudents();
    } catch (err) {
      setFeedback({ type: 'error', text: extractError(err) });
    }
  }

  function startEditStudent(student) {
    setEditingStudent(student);
    setEditStudentForm({
      student_number: student.student_number || '',
      full_name: student.full_name || '',
      email: student.email || '',
      phone: student.phone || '',
      department: student.department || '',
      faculty_college: student.faculty_college || '',
      program: student.program || '',
      year_batch: student.year_batch || '',
      academic_status: student.academic_status || 'active',
      is_temporary: Boolean(student.is_temporary),
      reason: '',
    });
  }

  async function handleEditStudent(event) {
    event.preventDefault();
    setFeedback({ type: '', text: '' });
    try {
      const data = await apiRequest(`/api/students/${editingStudent.id}`, {
        method: 'PUT',
        body: JSON.stringify(editStudentForm),
      });
      setFeedback({ type: 'success', text: data.message });
      setEditingStudent(null);
      await fetchStudents();
    } catch (err) {
      setFeedback({ type: 'error', text: extractError(err) });
    }
  }

  async function openHistory(student) {
    setHistoryTarget(student);
    setHistoryItems([]);
    try {
      const data = await apiRequest(`/api/students/${student.id}/history`);
      setHistoryItems(data.status_history || []);
    } catch (err) {
      setFeedback({ type: 'error', text: extractError(err) });
    }
  }

  async function handleCreateStaff(event) {
    event.preventDefault();
    setFeedback({ type: '', text: '' });
    try {
      const data = await apiRequest('/api/staff-members', {
        method: 'POST',
        body: JSON.stringify(createStaffForm),
      });
      setFeedback({ type: 'success', text: data.message });
      setCreateStaffForm(EMPTY_STAFF_MEMBER_FORM);
      setShowCreateStaff(false);
      await fetchStaffMembers();
    } catch (err) {
      setFeedback({ type: 'error', text: extractError(err) });
    }
  }

  function startEditStaff(member) {
    setEditingStaff(member);
    setEditStaffForm({
      staff_number: member.staff_number || '',
      full_name: member.full_name || '',
      email: member.email || '',
      phone: member.phone || '',
      department: member.department || '',
      job_title: member.job_title || '',
      is_temporary: Boolean(member.is_temporary),
    });
  }

  async function handleEditStaff(event) {
    event.preventDefault();
    setFeedback({ type: '', text: '' });
    try {
      const data = await apiRequest(`/api/staff-members/${editingStaff.id}`, {
        method: 'PUT',
        body: JSON.stringify(editStaffForm),
      });
      setFeedback({ type: 'success', text: data.message });
      setEditingStaff(null);
      await fetchStaffMembers();
    } catch (err) {
      setFeedback({ type: 'error', text: extractError(err) });
    }
  }

  async function handleUploadPhoto(event) {
    event.preventDefault();
    if (!photoFile || !photoTarget) return;

    setUploadingPhoto(true);
    setFeedback({ type: '', text: '' });

    try {
      const formData = new FormData();
      formData.append('photo', photoFile);

      const endpoint =
        photoTarget.type === 'student'
          ? `/api/students/${photoTarget.record.id}/photo`
          : `/api/staff-members/${photoTarget.record.id}/photo`;

      const data = await apiRequest(endpoint, {
        method: 'POST',
        body: formData,
      });

      const updatedRecord =
        photoTarget.type === 'student' ? data.student : data.staff_member;
      setPhotoTarget({ ...photoTarget, record: updatedRecord });
      setPhotoFile(null);
      setFeedback({ type: 'success', text: data.message });

      if (photoTarget.type === 'student') {
        await fetchStudents();
      } else {
        await fetchStaffMembers();
      }
    } catch (err) {
      setFeedback({ type: 'error', text: extractError(err) });
    } finally {
      setUploadingPhoto(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => setActiveTab('students')}
            className={`rounded-lg px-4 py-2 text-sm font-semibold cursor-pointer transition ${
              activeTab === 'students'
                ? 'bg-[#0f2942] text-white'
                : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
            }`}
          >
            Students ({students.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('staff')}
            className={`rounded-lg px-4 py-2 text-sm font-semibold cursor-pointer transition ${
              activeTab === 'staff'
                ? 'bg-[#0f2942] text-white'
                : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
            }`}
          >
            Staff Owners ({staffMembers.length})
          </button>
        </div>

        {canManage && activeTab === 'students' && (
          <button
            type="button"
            onClick={() => setShowCreateStudent((prev) => !prev)}
            className="rounded-lg bg-[#0f2942] hover:bg-[#173a5c] px-4 py-2 text-sm font-semibold text-white cursor-pointer"
          >
            {showCreateStudent ? 'Close Form' : '+ Add Student / Temporary Record'}
          </button>
        )}

        {canManage && activeTab === 'staff' && (
          <button
            type="button"
            onClick={() => setShowCreateStaff((prev) => !prev)}
            className="rounded-lg bg-[#0f2942] hover:bg-[#173a5c] px-4 py-2 text-sm font-semibold text-white cursor-pointer"
          >
            {showCreateStaff ? 'Close Form' : '+ Add Staff Owner'}
          </button>
        )}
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

      {photoTarget && (
        <section className="rounded-xl bg-white p-6 border border-[#2f5d8c] shadow-sm space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-bold text-slate-900">
                Protected Photo: {photoTarget.record.full_name}
              </h3>
              <p className="text-xs text-slate-500">
                Stored privately on the server and streamed only via permission-checked API routes.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setPhotoTarget(null);
                setPhotoFile(null);
              }}
              className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 cursor-pointer"
            >
              Close
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-6">
            <ProtectedPhoto
              path={photoTarget.record.photo_url}
              alt={photoTarget.record.full_name}
              className="h-32 w-28 rounded-xl object-cover border border-slate-200"
            />

            {canManage && (
              <form onSubmit={handleUploadPhoto} className="flex-1 min-w-64 space-y-3">
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  required
                  onChange={(e) => setPhotoFile(e.target.files?.[0] || null)}
                  className="block w-full text-sm text-slate-700 file:mr-3 file:rounded-lg file:border-0 file:bg-slate-100 file:px-3 file:py-2 file:text-xs file:font-semibold"
                />
                <button
                  type="submit"
                  disabled={uploadingPhoto || !photoFile}
                  className="rounded-lg bg-[#0f2942] hover:bg-[#173a5c] disabled:opacity-60 px-4 py-2 text-sm font-semibold text-white cursor-pointer"
                >
                  {uploadingPhoto ? 'Uploading...' : 'Upload Protected Photo'}
                </button>
              </form>
            )}
          </div>
        </section>
      )}

      {activeTab === 'students' && (
        <div className="space-y-5">
          {showCreateStudent && (
            <form
              onSubmit={handleCreateStudent}
              className="rounded-xl bg-white p-6 border border-slate-200 shadow-xs space-y-4"
            >
              <h3 className="text-base font-semibold text-slate-900">
                Create Student Record
              </h3>
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                <input
                  type="text"
                  required
                  placeholder="University ID (e.g. WU/1001/16)"
                  value={createStudentForm.student_number}
                  onChange={(e) =>
                    setCreateStudentForm({ ...createStudentForm, student_number: e.target.value })
                  }
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
                <input
                  type="text"
                  required
                  placeholder="Full Name"
                  value={createStudentForm.full_name}
                  onChange={(e) =>
                    setCreateStudentForm({ ...createStudentForm, full_name: e.target.value })
                  }
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
                <input
                  type="email"
                  placeholder="Email (optional; required for PC)"
                  value={createStudentForm.email}
                  onChange={(e) =>
                    setCreateStudentForm({ ...createStudentForm, email: e.target.value })
                  }
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
                <input
                  type="text"
                  placeholder="Phone (optional)"
                  value={createStudentForm.phone}
                  onChange={(e) =>
                    setCreateStudentForm({ ...createStudentForm, phone: e.target.value })
                  }
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
                <input
                  type="text"
                  placeholder="Department"
                  value={createStudentForm.department}
                  onChange={(e) =>
                    setCreateStudentForm({ ...createStudentForm, department: e.target.value })
                  }
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
                <input
                  type="text"
                  placeholder="College / Faculty"
                  value={createStudentForm.faculty_college}
                  onChange={(e) =>
                    setCreateStudentForm({ ...createStudentForm, faculty_college: e.target.value })
                  }
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
                <input
                  type="text"
                  placeholder="Program (e.g. BSc)"
                  value={createStudentForm.program}
                  onChange={(e) =>
                    setCreateStudentForm({ ...createStudentForm, program: e.target.value })
                  }
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
                <input
                  type="text"
                  placeholder="Year / Batch"
                  value={createStudentForm.year_batch}
                  onChange={(e) =>
                    setCreateStudentForm({ ...createStudentForm, year_batch: e.target.value })
                  }
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
                <select
                  value={createStudentForm.academic_status}
                  onChange={(e) =>
                    setCreateStudentForm({ ...createStudentForm, academic_status: e.target.value })
                  }
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
                >
                  {statuses.map((st) => (
                    <option key={st.code} value={st.code}>
                      {st.name}
                    </option>
                  ))}
                </select>
              </div>

              <label className="flex items-center gap-2 text-sm text-slate-700">
                <input
                  type="checkbox"
                  checked={createStudentForm.is_temporary}
                  onChange={(e) =>
                    setCreateStudentForm({
                      ...createStudentForm,
                      is_temporary: e.target.checked,
                      academic_status: e.target.checked ? 'pending_verification' : 'active',
                    })
                  }
                  className="rounded border-slate-300"
                />
                Mark as unofficial temporary record (for computer registration prior to official import)
              </label>

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowCreateStudent(false)}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rounded-lg bg-[#0f2942] hover:bg-[#173a5c] px-4 py-2 text-sm font-semibold text-white cursor-pointer"
                >
                  Save Student
                </button>
              </div>
            </form>
          )}

          {editingStudent && (
            <form
              onSubmit={handleEditStudent}
              className="rounded-xl bg-white p-6 border border-[#2f5d8c] shadow-sm space-y-4"
            >
              <h3 className="text-base font-semibold text-slate-900">
                Update Student: {editingStudent.full_name}
              </h3>
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                <input
                  type="text"
                  required
                  value={editStudentForm.student_number}
                  onChange={(e) =>
                    setEditStudentForm({ ...editStudentForm, student_number: e.target.value })
                  }
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
                <input
                  type="text"
                  required
                  value={editStudentForm.full_name}
                  onChange={(e) =>
                    setEditStudentForm({ ...editStudentForm, full_name: e.target.value })
                  }
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
                <input
                  type="email"
                  placeholder="Email"
                  value={editStudentForm.email}
                  onChange={(e) =>
                    setEditStudentForm({ ...editStudentForm, email: e.target.value })
                  }
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
                <input
                  type="text"
                  placeholder="Department"
                  value={editStudentForm.department}
                  onChange={(e) =>
                    setEditStudentForm({ ...editStudentForm, department: e.target.value })
                  }
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
                <input
                  type="text"
                  placeholder="College / Faculty"
                  value={editStudentForm.faculty_college}
                  onChange={(e) =>
                    setEditStudentForm({ ...editStudentForm, faculty_college: e.target.value })
                  }
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
                <select
                  value={editStudentForm.academic_status}
                  onChange={(e) =>
                    setEditStudentForm({ ...editStudentForm, academic_status: e.target.value })
                  }
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
                >
                  {statuses.map((st) => (
                    <option key={st.code} value={st.code}>
                      {st.name}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  placeholder="Reason for update / status change"
                  value={editStudentForm.reason}
                  onChange={(e) =>
                    setEditStudentForm({ ...editStudentForm, reason: e.target.value })
                  }
                  className="sm:col-span-2 lg:col-span-3 rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEditingStudent(null)}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rounded-lg bg-[#0f2942] hover:bg-[#173a5c] px-4 py-2 text-sm font-semibold text-white cursor-pointer"
                >
                  Save Changes
                </button>
              </div>
            </form>
          )}

          {historyTarget && (
            <section className="rounded-xl bg-white p-6 border border-slate-200 shadow-xs space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-base font-bold text-slate-900">
                  Academic Status History — {historyTarget.full_name} ({historyTarget.student_number})
                </h3>
                <button
                  type="button"
                  onClick={() => setHistoryTarget(null)}
                  className="rounded-lg border border-slate-300 px-3 py-1 text-xs font-medium text-slate-700 cursor-pointer"
                >
                  Close
                </button>
              </div>

              {historyItems.length === 0 ? (
                <p className="text-sm text-slate-500">No status history entries recorded yet.</p>
              ) : (
                <div className="divide-y divide-slate-200">
                  {historyItems.map((entry) => (
                    <div key={entry.id} className="py-2.5 flex flex-wrap items-center justify-between gap-2 text-sm">
                      <div>
                        <span className="font-mono text-xs text-slate-500">
                          {entry.previous_status || 'initial'} &rarr;{' '}
                        </span>
                        <span className="font-semibold text-slate-900">{entry.new_status}</span>
                        {entry.reason && (
                          <span className="ml-2 text-xs text-slate-600">({entry.reason})</span>
                        )}
                      </div>
                      <span className="text-xs text-slate-500">
                        {entry.changed_at ? new Date(entry.changed_at).toLocaleString() : ''}
                        {entry.changed_by ? ` · ${entry.changed_by.username}` : ''}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}

          <section className="rounded-xl bg-white border border-slate-200 shadow-xs overflow-hidden">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                fetchStudents(studentSearch, statusFilter, tempFilter).catch((err) =>
                  setFeedback({ type: 'error', text: extractError(err) }),
                );
              }}
              className="p-4 border-b border-slate-200 flex flex-wrap gap-2"
            >
              <input
                type="text"
                value={studentSearch}
                onChange={(e) => setStudentSearch(e.target.value)}
                placeholder="Search by university ID, name, email, or department..."
                className="flex-1 min-w-56 rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
              <select
                value={statusFilter}
                onChange={(e) => {
                  const next = e.target.value;
                  setStatusFilter(next);
                  fetchStudents(studentSearch, next, tempFilter).catch((err) =>
                    setFeedback({ type: 'error', text: extractError(err) }),
                  );
                }}
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
              >
                <option value="">All Statuses</option>
                {statuses.map((st) => (
                  <option key={st.code} value={st.code}>
                    {st.name}
                  </option>
                ))}
              </select>
              <select
                value={tempFilter}
                onChange={(e) => {
                  const next = e.target.value;
                  setTempFilter(next);
                  fetchStudents(studentSearch, statusFilter, next).catch((err) =>
                    setFeedback({ type: 'error', text: extractError(err) }),
                  );
                }}
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
              >
                <option value="">All Sources</option>
                <option value="false">Official Only</option>
                <option value="true">Temporary Only</option>
              </select>
              <button
                type="submit"
                className="rounded-lg bg-[#0f2942] hover:bg-[#173a5c] px-4 py-2 text-sm font-medium text-white cursor-pointer"
              >
                Filter
              </button>
            </form>

            {loadingStudents ? (
              <div className="p-6 text-sm text-slate-500">Loading students...</div>
            ) : students.length === 0 ? (
              <div className="p-6 text-sm text-slate-500">
                No student records found yet. Add a student or import an Excel sheet.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="bg-slate-50 text-xs uppercase text-slate-500 border-b border-slate-200">
                    <tr>
                      <th className="px-4 py-3">Student</th>
                      <th className="px-4 py-3">Department / College</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-4 py-3">Source</th>
                      <th className="px-4 py-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {students.map((student) => (
                      <tr key={student.id} className="hover:bg-slate-50">
                        <td className="px-4 py-3">
                          <span className="font-semibold text-slate-900">
                            {student.full_name}
                          </span>
                          <span className="block font-mono text-xs text-slate-500">
                            {student.student_number}
                          </span>
                          {student.email && (
                            <span className="block text-xs text-slate-500">{student.email}</span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-slate-700">
                          <span>{student.department || '—'}</span>
                          <span className="block text-xs text-slate-500">
                            {[student.faculty_college, student.year_batch].filter(Boolean).join(' · ') || '—'}
                          </span>
                        </td>
                        <td className="px-4 py-3">
                          <span
                            className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold ${statusBadgeClass(
                              student.academic_status,
                            )}`}
                          >
                            {student.status_definition?.name || student.academic_status}
                          </span>
                        </td>
                        <td className="px-4 py-3">
                          {student.is_temporary ? (
                            <span className="rounded-full bg-amber-100 border border-amber-200 px-2.5 py-0.5 text-xs font-semibold text-amber-900">
                              Temporary
                            </span>
                          ) : (
                            <span className="text-xs text-slate-600">{student.data_source}</span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-right space-x-3 whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => setPhotoTarget({ type: 'student', record: student })}
                            className="text-xs font-medium text-[#0f2942] hover:underline cursor-pointer"
                          >
                            {student.has_photo ? 'Photo' : 'Add Photo'}
                          </button>
                          <button
                            type="button"
                            onClick={() => openHistory(student)}
                            className="text-xs font-medium text-slate-700 hover:underline cursor-pointer"
                          >
                            History
                          </button>
                          {canManage && (
                            <button
                              type="button"
                              onClick={() => startEditStudent(student)}
                              className="text-xs font-medium text-[#0f2942] hover:underline cursor-pointer"
                            >
                              Edit
                            </button>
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
      )}

      {activeTab === 'staff' && (
        <div className="space-y-5">
          {showCreateStaff && (
            <form
              onSubmit={handleCreateStaff}
              className="rounded-xl bg-white p-6 border border-slate-200 shadow-xs space-y-4"
            >
              <h3 className="text-base font-semibold text-slate-900">
                New University Staff Owner Record
              </h3>
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                <input
                  type="text"
                  placeholder="Staff Number (optional for temporary)"
                  value={createStaffForm.staff_number}
                  onChange={(e) =>
                    setCreateStaffForm({ ...createStaffForm, staff_number: e.target.value })
                  }
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
                <input
                  type="text"
                  required
                  placeholder="Full Name"
                  value={createStaffForm.full_name}
                  onChange={(e) =>
                    setCreateStaffForm({ ...createStaffForm, full_name: e.target.value })
                  }
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
                <input
                  type="email"
                  placeholder="Email"
                  value={createStaffForm.email}
                  onChange={(e) =>
                    setCreateStaffForm({ ...createStaffForm, email: e.target.value })
                  }
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
                <input
                  type="text"
                  placeholder="Phone"
                  value={createStaffForm.phone}
                  onChange={(e) =>
                    setCreateStaffForm({ ...createStaffForm, phone: e.target.value })
                  }
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
                <input
                  type="text"
                  placeholder="Department"
                  value={createStaffForm.department}
                  onChange={(e) =>
                    setCreateStaffForm({ ...createStaffForm, department: e.target.value })
                  }
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
                <input
                  type="text"
                  placeholder="Job Title"
                  value={createStaffForm.job_title}
                  onChange={(e) =>
                    setCreateStaffForm({ ...createStaffForm, job_title: e.target.value })
                  }
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <label className="flex items-center gap-2 text-sm text-slate-700">
                <input
                  type="checkbox"
                  checked={createStaffForm.is_temporary}
                  onChange={(e) =>
                    setCreateStaffForm({ ...createStaffForm, is_temporary: e.target.checked })
                  }
                  className="rounded border-slate-300"
                />
                Mark as temporary staff owner record
              </label>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowCreateStaff(false)}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rounded-lg bg-[#0f2942] hover:bg-[#173a5c] px-4 py-2 text-sm font-semibold text-white cursor-pointer"
                >
                  Save Staff Owner
                </button>
              </div>
            </form>
          )}

          {editingStaff && (
            <form
              onSubmit={handleEditStaff}
              className="rounded-xl bg-white p-6 border border-[#2f5d8c] shadow-sm space-y-4"
            >
              <h3 className="text-base font-semibold text-slate-900">
                Edit Staff Owner: {editingStaff.full_name}
              </h3>
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                <input
                  type="text"
                  placeholder="Staff Number"
                  value={editStaffForm.staff_number}
                  onChange={(e) =>
                    setEditStaffForm({ ...editStaffForm, staff_number: e.target.value })
                  }
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
                <input
                  type="text"
                  required
                  value={editStaffForm.full_name}
                  onChange={(e) =>
                    setEditStaffForm({ ...editStaffForm, full_name: e.target.value })
                  }
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
                <input
                  type="email"
                  placeholder="Email"
                  value={editStaffForm.email}
                  onChange={(e) =>
                    setEditStaffForm({ ...editStaffForm, email: e.target.value })
                  }
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
                <input
                  type="text"
                  placeholder="Department"
                  value={editStaffForm.department}
                  onChange={(e) =>
                    setEditStaffForm({ ...editStaffForm, department: e.target.value })
                  }
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
                <input
                  type="text"
                  placeholder="Job Title"
                  value={editStaffForm.job_title}
                  onChange={(e) =>
                    setEditStaffForm({ ...editStaffForm, job_title: e.target.value })
                  }
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEditingStaff(null)}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rounded-lg bg-[#0f2942] hover:bg-[#173a5c] px-4 py-2 text-sm font-semibold text-white cursor-pointer"
                >
                  Save Changes
                </button>
              </div>
            </form>
          )}

          <section className="rounded-xl bg-white border border-slate-200 shadow-xs overflow-hidden">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                fetchStaffMembers(staffSearch).catch((err) =>
                  setFeedback({ type: 'error', text: extractError(err) }),
                );
              }}
              className="p-4 border-b border-slate-200 flex gap-2"
            >
              <input
                type="text"
                value={staffSearch}
                onChange={(e) => setStaffSearch(e.target.value)}
                placeholder="Search staff owners by staff ID, name, email, or department..."
                className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
              <button
                type="submit"
                className="rounded-lg bg-[#0f2942] hover:bg-[#173a5c] px-4 py-2 text-sm font-medium text-white cursor-pointer"
              >
                Search
              </button>
            </form>

            {loadingStaff ? (
              <div className="p-6 text-sm text-slate-500">Loading staff owner records...</div>
            ) : staffMembers.length === 0 ? (
              <div className="p-6 text-sm text-slate-500">
                No university staff owner records added yet.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="bg-slate-50 text-xs uppercase text-slate-500 border-b border-slate-200">
                    <tr>
                      <th className="px-4 py-3">Staff Member</th>
                      <th className="px-4 py-3">Department / Title</th>
                      <th className="px-4 py-3">Source</th>
                      <th className="px-4 py-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {staffMembers.map((member) => (
                      <tr key={member.id} className="hover:bg-slate-50">
                        <td className="px-4 py-3">
                          <span className="font-semibold text-slate-900">{member.full_name}</span>
                          <span className="block font-mono text-xs text-slate-500">
                            {member.staff_number || 'No staff ID'}
                          </span>
                          {member.email && (
                            <span className="block text-xs text-slate-500">{member.email}</span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-slate-700">
                          <span>{member.department || '—'}</span>
                          <span className="block text-xs text-slate-500">
                            {member.job_title || '—'}
                          </span>
                        </td>
                        <td className="px-4 py-3">
                          {member.is_temporary ? (
                            <span className="rounded-full bg-amber-100 border border-amber-200 px-2.5 py-0.5 text-xs font-semibold text-amber-900">
                              Temporary
                            </span>
                          ) : (
                            <span className="text-xs text-slate-600">{member.data_source}</span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-right space-x-3 whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => setPhotoTarget({ type: 'staff', record: member })}
                            className="text-xs font-medium text-[#0f2942] hover:underline cursor-pointer"
                          >
                            {member.has_photo ? 'Photo' : 'Add Photo'}
                          </button>
                          {canManage && (
                            <button
                              type="button"
                              onClick={() => startEditStaff(member)}
                              className="text-xs font-medium text-[#0f2942] hover:underline cursor-pointer"
                            >
                              Edit
                            </button>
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
      )}
    </div>
  );
}
