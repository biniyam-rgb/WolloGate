import { useEffect, useState } from 'react';
import { useAuth } from '../context/authContext';
import { apiRequest } from '../lib/api';

const EMPTY_CREATE_FORM = {
  name: '',
  username: '',
  employee_code: '',
  email: '',
  phone: '',
  role_id: '',
  password: '',
  password_confirmation: '',
};

export default function StaffManagementPage() {
  const { user: currentUser } = useAuth();

  const [users, setUsers] = useState([]);
  const [roles, setRoles] = useState([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState({ type: '', text: '' });

  const [showCreate, setShowCreate] = useState(false);
  const [createForm, setCreateForm] = useState(EMPTY_CREATE_FORM);

  const [editingUser, setEditingUser] = useState(null);
  const [editForm, setEditForm] = useState({
    name: '',
    username: '',
    employee_code: '',
    email: '',
    phone: '',
    role_id: '',
  });

  const [resetTarget, setResetTarget] = useState(null);
  const [resetForm, setResetForm] = useState({ password: '', password_confirmation: '' });

  async function fetchStaffList(searchQuery = search) {
    const query = searchQuery ? `?search=${encodeURIComponent(searchQuery)}` : '';
    const data = await apiRequest(`/api/users${query}`);
    setUsers(data.users || []);
    setRoles(data.assignable_roles || []);
    return data;
  }

  useEffect(() => {
    let active = true;

    async function init() {
      try {
        const data = await apiRequest('/api/users');
        if (!active) return;
        setUsers(data.users || []);
        setRoles(data.assignable_roles || []);
      } catch (err) {
        if (!active) return;
        setFeedback({ type: 'error', text: err.message });
      } finally {
        if (active) setLoading(false);
      }
    }

    init();
    return () => {
      active = false;
    };
  }, []);

  async function handleSearch(event) {
    event.preventDefault();
    setFeedback({ type: '', text: '' });
    try {
      await fetchStaffList(search);
    } catch (err) {
      setFeedback({ type: 'error', text: err.message });
    }
  }

  async function handleCreateSubmit(event) {
    event.preventDefault();
    setFeedback({ type: '', text: '' });

    try {
      const data = await apiRequest('/api/users', {
        method: 'POST',
        body: JSON.stringify({
          ...createForm,
          role_id: Number(createForm.role_id),
        }),
      });
      setFeedback({ type: 'success', text: data.message });
      setCreateForm({
        ...EMPTY_CREATE_FORM,
        role_id: roles[0]?.id ? String(roles[0].id) : '',
      });
      setShowCreate(false);
      await fetchStaffList(search);
    } catch (err) {
      const firstError = err.data?.errors
        ? Object.values(err.data.errors).flat()[0]
        : null;
      setFeedback({ type: 'error', text: firstError || err.message });
    }
  }

  function startEdit(staff) {
    setEditingUser(staff);
    setEditForm({
      name: staff.name || '',
      username: staff.username || '',
      employee_code: staff.employee_code || '',
      email: staff.email || '',
      phone: staff.phone || '',
      role_id: staff.role?.id ? String(staff.role.id) : '',
    });
  }

  async function handleEditSubmit(event) {
    event.preventDefault();
    setFeedback({ type: '', text: '' });

    try {
      const data = await apiRequest(`/api/users/${editingUser.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          ...editForm,
          role_id: Number(editForm.role_id),
        }),
      });
      setFeedback({ type: 'success', text: data.message });
      setEditingUser(null);
      await fetchStaffList(search);
    } catch (err) {
      const firstError = err.data?.errors
        ? Object.values(err.data.errors).flat()[0]
        : null;
      setFeedback({ type: 'error', text: firstError || err.message });
    }
  }

  async function handleToggleActive(staff) {
    setFeedback({ type: '', text: '' });

    try {
      const endpoint = staff.is_active
        ? `/api/users/${staff.id}/deactivate`
        : `/api/users/${staff.id}/reactivate`;

      const data = await apiRequest(endpoint, { method: 'PATCH' });
      setFeedback({ type: 'success', text: data.message });
      await fetchStaffList(search);
    } catch (err) {
      setFeedback({ type: 'error', text: err.message });
    }
  }

  async function handleResetPassword(event) {
    event.preventDefault();
    setFeedback({ type: '', text: '' });

    try {
      const data = await apiRequest(`/api/users/${resetTarget.id}/reset-password`, {
        method: 'POST',
        body: JSON.stringify(resetForm),
      });
      setFeedback({ type: 'success', text: data.message });
      setResetTarget(null);
      setResetForm({ password: '', password_confirmation: '' });
    } catch (err) {
      const firstError = err.data?.errors
        ? Object.values(err.data.errors).flat()[0]
        : null;
      setFeedback({ type: 'error', text: firstError || err.message });
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold text-slate-900">Staff Accounts</h2>
          <p className="text-sm text-slate-600">
            Manage interactive accounts for System Administrators and IT Officers. (Security Officers use shared checkpoint terminals.)
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            setShowCreate((prev) => !prev);
            if (!createForm.role_id && roles[0]?.id) {
              setCreateForm((prev) => ({ ...prev, role_id: String(roles[0].id) }));
            }
          }}
          className="rounded-lg bg-sky-600 hover:bg-sky-700 px-4 py-2 text-sm font-semibold text-white cursor-pointer"
        >
          {showCreate ? 'Close Form' : '+ Add Staff Account'}
        </button>
      </div>

      {feedback.text && (
        <div
          className={`rounded-lg border px-4 py-3 text-sm ${
            feedback.type === 'error'
              ? 'border-red-200 bg-red-50 text-red-700'
              : 'border-emerald-200 bg-emerald-50 text-emerald-700'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {showCreate && (
        <form
          onSubmit={handleCreateSubmit}
          className="rounded-xl bg-white p-6 border border-slate-200 shadow-sm space-y-4"
        >
          <h3 className="text-base font-semibold text-slate-900">New Staff Account</h3>
          <div className="grid gap-4 sm:grid-cols-2">
            <input
              type="text"
              required
              placeholder="Full Name"
              value={createForm.name}
              onChange={(e) => setCreateForm({ ...createForm, name: e.target.value })}
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            <input
              type="text"
              required
              placeholder="Username (e.g. it_abebe)"
              value={createForm.username}
              onChange={(e) => setCreateForm({ ...createForm, username: e.target.value })}
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            <input
              type="email"
              required
              placeholder="Email Address"
              value={createForm.email}
              onChange={(e) => setCreateForm({ ...createForm, email: e.target.value })}
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            <select
              required
              value={createForm.role_id}
              onChange={(e) => setCreateForm({ ...createForm, role_id: e.target.value })}
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
            >
              <option value="">Select Role</option>
              {roles.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
            <input
              type="text"
              placeholder="Employee Code (optional)"
              value={createForm.employee_code}
              onChange={(e) => setCreateForm({ ...createForm, employee_code: e.target.value })}
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            <input
              type="text"
              placeholder="Phone (optional)"
              value={createForm.phone}
              onChange={(e) => setCreateForm({ ...createForm, phone: e.target.value })}
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            <input
              type="password"
              required
              minLength={8}
              placeholder="Password (min 8 chars)"
              value={createForm.password}
              onChange={(e) => setCreateForm({ ...createForm, password: e.target.value })}
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            <input
              type="password"
              required
              minLength={8}
              placeholder="Confirm Password"
              value={createForm.password_confirmation}
              onChange={(e) =>
                setCreateForm({ ...createForm, password_confirmation: e.target.value })
              }
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowCreate(false)}
              className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-lg bg-sky-600 hover:bg-sky-700 px-4 py-2 text-sm font-semibold text-white cursor-pointer"
            >
              Create Account
            </button>
          </div>
        </form>
      )}

      {editingUser && (
        <form
          onSubmit={handleEditSubmit}
          className="rounded-xl bg-white p-6 border border-sky-300 shadow-sm space-y-4"
        >
          <h3 className="text-base font-semibold text-slate-900">
            Edit Staff: {editingUser.name}
          </h3>
          <div className="grid gap-4 sm:grid-cols-2">
            <input
              type="text"
              required
              value={editForm.name}
              onChange={(e) => setEditForm({ ...editForm, name: e.target.value })}
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            <input
              type="text"
              required
              value={editForm.username}
              onChange={(e) => setEditForm({ ...editForm, username: e.target.value })}
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            <input
              type="email"
              required
              value={editForm.email}
              onChange={(e) => setEditForm({ ...editForm, email: e.target.value })}
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            <select
              required
              value={editForm.role_id}
              onChange={(e) => setEditForm({ ...editForm, role_id: e.target.value })}
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
            >
              {roles.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
            <input
              type="text"
              placeholder="Employee Code"
              value={editForm.employee_code}
              onChange={(e) => setEditForm({ ...editForm, employee_code: e.target.value })}
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            <input
              type="text"
              placeholder="Phone"
              value={editForm.phone}
              onChange={(e) => setEditForm({ ...editForm, phone: e.target.value })}
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setEditingUser(null)}
              className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-lg bg-sky-600 hover:bg-sky-700 px-4 py-2 text-sm font-semibold text-white cursor-pointer"
            >
              Save Changes
            </button>
          </div>
        </form>
      )}

      {resetTarget && (
        <form
          onSubmit={handleResetPassword}
          className="rounded-xl bg-amber-50 p-6 border border-amber-300 space-y-4"
        >
          <h3 className="text-base font-semibold text-slate-900">
            Reset Password for {resetTarget.name}
          </h3>
          <p className="text-xs text-slate-700">
            Setting a new password will immediately revoke all active login sessions for this account.
          </p>
          <div className="grid gap-4 sm:grid-cols-2">
            <input
              type="password"
              required
              minLength={8}
              placeholder="New Password"
              value={resetForm.password}
              onChange={(e) => setResetForm({ ...resetForm, password: e.target.value })}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
            />
            <input
              type="password"
              required
              minLength={8}
              placeholder="Confirm New Password"
              value={resetForm.password_confirmation}
              onChange={(e) =>
                setResetForm({ ...resetForm, password_confirmation: e.target.value })
              }
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setResetTarget(null)}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-lg bg-amber-600 hover:bg-amber-700 px-4 py-2 text-sm font-semibold text-white cursor-pointer"
            >
              Confirm Reset
            </button>
          </div>
        </form>
      )}

      <section className="rounded-xl bg-white border border-slate-200 shadow-sm overflow-hidden">
        <form onSubmit={handleSearch} className="p-4 border-b border-slate-200 flex gap-2">
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by name, username, email, or employee code..."
            className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
          <button
            type="submit"
            className="rounded-lg bg-slate-800 hover:bg-slate-900 px-4 py-2 text-sm font-medium text-white cursor-pointer"
          >
            Search
          </button>
        </form>

        {loading ? (
          <div className="p-6 text-sm text-slate-500">Loading staff accounts...</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 text-xs uppercase text-slate-500 border-b border-slate-200">
                <tr>
                  <th className="px-4 py-3">Name</th>
                  <th className="px-4 py-3">Username / Email</th>
                  <th className="px-4 py-3">Role</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {users.map((staff) => {
                  const isSelf = staff.id === currentUser?.id;
                  return (
                    <tr key={staff.id} className="hover:bg-slate-50">
                      <td className="px-4 py-3 font-medium text-slate-900">
                        {staff.name}
                        {staff.employee_code && (
                          <span className="block text-xs text-slate-500">
                            {staff.employee_code}
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-slate-700">
                        <span className="font-mono text-xs">{staff.username || '—'}</span>
                        <span className="block text-xs text-slate-500">{staff.email}</span>
                      </td>
                      <td className="px-4 py-3">
                        <span className="rounded-md bg-slate-100 px-2 py-1 text-xs font-medium text-slate-700">
                          {staff.role?.name || 'Unassigned'}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                            staff.is_active
                              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                              : 'bg-red-50 text-red-700 border border-red-200'
                          }`}
                        >
                          {staff.is_active ? 'Active' : 'Deactivated'}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right space-x-2 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => startEdit(staff)}
                          className="text-xs font-medium text-sky-700 hover:underline cursor-pointer"
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => setResetTarget(staff)}
                          className="text-xs font-medium text-amber-700 hover:underline cursor-pointer"
                        >
                          Reset Password
                        </button>
                        {!isSelf && (
                          <button
                            type="button"
                            onClick={() => handleToggleActive(staff)}
                            className={`text-xs font-medium hover:underline cursor-pointer ${
                              staff.is_active ? 'text-red-700' : 'text-emerald-700'
                            }`}
                          >
                            {staff.is_active ? 'Deactivate' : 'Reactivate'}
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
