import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { TableSkeletonRows } from '../components/LoadingUI';
import RowActionsMenu from '../components/RowActionsMenu';
import { apiRequest } from '../lib/api';

const CHECKPOINT_TYPE_LABELS = {
  main_gate: 'Main Gate',
  pedestrian_gate: 'Pedestrian Gate',
  vehicle_gate: 'Vehicle Gate',
  building_gate: 'Building Gate',
  other: 'Other',
};

const EMPTY_CHECKPOINT_FORM = {
  code: '',
  name: '',
  location: '',
  type: 'main_gate',
  notes: '',
};

function extractErrorMessage(err) {
  const firstError = err.data?.errors
    ? Object.values(err.data.errors).flat()[0]
    : null;
  return firstError || err.message || 'Operation failed.';
}

export default function CheckpointManagementPage() {
  const [checkpoints, setCheckpoints] = useState([]);
  const [allowedTypes, setAllowedTypes] = useState(Object.keys(CHECKPOINT_TYPE_LABELS));

  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState({ type: '', text: '' });

  const [cpSearch, setCpSearch] = useState('');
  const [cpStatusFilter, setCpStatusFilter] = useState('');
  const [showCreateCheckpoint, setShowCreateCheckpoint] = useState(false);
  const [createCheckpointForm, setCreateCheckpointForm] = useState(EMPTY_CHECKPOINT_FORM);
  const [editingCheckpoint, setEditingCheckpoint] = useState(null);
  const [editCheckpointForm, setEditCheckpointForm] = useState(EMPTY_CHECKPOINT_FORM);

  const fetchCheckpoints = useCallback(
    async (searchValue = cpSearch, statusValue = cpStatusFilter) => {
      const params = new URLSearchParams();
      if (searchValue.trim()) params.set('search', searchValue.trim());
      if (statusValue !== '') params.set('is_active', statusValue);
      const query = params.toString() ? `?${params.toString()}` : '';
      const data = await apiRequest(`/api/checkpoints${query}`);
      setCheckpoints(data.checkpoints || []);
      if (Array.isArray(data.allowed_types) && data.allowed_types.length > 0) {
        setAllowedTypes(data.allowed_types);
      }
    },
    [cpSearch, cpStatusFilter],
  );

  useEffect(() => {
    let active = true;

    async function init() {
      try {
        const data = await apiRequest('/api/checkpoints');
        if (!active) return;
        setCheckpoints(data.checkpoints || []);
        if (Array.isArray(data.allowed_types) && data.allowed_types.length > 0) {
          setAllowedTypes(data.allowed_types);
        }
      } catch (err) {
        if (!active) return;
        setFeedback({ type: 'error', text: extractErrorMessage(err) });
      } finally {
        if (active) setLoading(false);
      }
    }

    init();
    return () => {
      active = false;
    };
  }, []);

  async function handleCreateCheckpoint(event) {
    event.preventDefault();
    setFeedback({ type: '', text: '' });

    try {
      const data = await apiRequest('/api/checkpoints', {
        method: 'POST',
        body: JSON.stringify(createCheckpointForm),
      });
      setFeedback({ type: 'success', text: data.message });
      setCreateCheckpointForm(EMPTY_CHECKPOINT_FORM);
      setShowCreateCheckpoint(false);
      await fetchCheckpoints();
    } catch (err) {
      setFeedback({ type: 'error', text: extractErrorMessage(err) });
    }
  }

  function startEditCheckpoint(cp) {
    setEditingCheckpoint(cp);
    setEditCheckpointForm({
      code: cp.code || '',
      name: cp.name || '',
      location: cp.location || '',
      type: cp.type || 'main_gate',
      notes: cp.notes || '',
    });
  }

  async function handleEditCheckpoint(event) {
    event.preventDefault();
    setFeedback({ type: '', text: '' });

    try {
      const data = await apiRequest(`/api/checkpoints/${editingCheckpoint.id}`, {
        method: 'PUT',
        body: JSON.stringify(editCheckpointForm),
      });
      setFeedback({ type: 'success', text: data.message });
      setEditingCheckpoint(null);
      await fetchCheckpoints();
    } catch (err) {
      setFeedback({ type: 'error', text: extractErrorMessage(err) });
    }
  }

  async function handleToggleCheckpoint(cp) {
    setFeedback({ type: '', text: '' });

    try {
      const endpoint = cp.is_active
        ? `/api/checkpoints/${cp.id}/deactivate`
        : `/api/checkpoints/${cp.id}/reactivate`;
      const data = await apiRequest(endpoint, { method: 'PATCH' });
      setFeedback({ type: 'success', text: data.message });
      await fetchCheckpoints();
    } catch (err) {
      setFeedback({ type: 'error', text: extractErrorMessage(err) });
    }
  }

  return (
    <div className="space-y-6">
      <div className="rounded-xl bg-white p-5 border border-slate-200 shadow-xs flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-base font-bold text-slate-900">
            Campus Checkpoints Management
          </h2>
          <p className="text-xs text-slate-600 mt-1">
            Register, update, activate, and deactivate campus checkpoints. Security Officers select an active checkpoint directly on{' '}
            <Link to="/checkpoint" className="font-semibold text-[#0f2942] hover:underline">
              /checkpoint
            </Link>
            . Deactivating a checkpoint hides it from new selections while preserving historical records.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setShowCreateCheckpoint((prev) => !prev)}
          className="rounded-lg bg-[#0f2942] hover:bg-[#173a5c] px-4 py-2 text-sm font-semibold text-white cursor-pointer"
        >
          {showCreateCheckpoint ? 'Close Form' : '+ Add Checkpoint'}
        </button>
      </div>

      {feedback.text && (
        <div
          className={`rounded-lg border px-4 py-3 text-sm ${
            feedback.type === 'error'
              ? 'border-rose-200 bg-rose-50 text-rose-700'
              : 'border-emerald-200 bg-emerald-50 text-emerald-800'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {showCreateCheckpoint && (
        <form
          onSubmit={handleCreateCheckpoint}
          className="rounded-xl bg-white p-6 border border-slate-200 shadow-xs space-y-4"
        >
          <h3 className="text-base font-semibold text-slate-900">New Checkpoint</h3>
          <div className="grid gap-4 sm:grid-cols-2">
            <input
              type="text"
              required
              minLength={2}
              maxLength={64}
              pattern="[A-Za-z0-9_\-]+"
              title="Use letters, numbers, dashes (-), or underscores (_) only."
              placeholder="Checkpoint Code (e.g. MAIN-GATE)"
              value={createCheckpointForm.code}
              onChange={(e) =>
                setCreateCheckpointForm({ ...createCheckpointForm, code: e.target.value })
              }
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm uppercase"
            />
            <input
              type="text"
              required
              minLength={2}
              maxLength={255}
              placeholder="Checkpoint Name (e.g. Main Gate)"
              value={createCheckpointForm.name}
              onChange={(e) =>
                setCreateCheckpointForm({ ...createCheckpointForm, name: e.target.value })
              }
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            <input
              type="text"
              maxLength={255}
              placeholder="Location (e.g. Main Campus Entrance)"
              value={createCheckpointForm.location}
              onChange={(e) =>
                setCreateCheckpointForm({
                  ...createCheckpointForm,
                  location: e.target.value,
                })
              }
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            <select
              value={createCheckpointForm.type}
              onChange={(e) =>
                setCreateCheckpointForm({ ...createCheckpointForm, type: e.target.value })
              }
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
            >
              {allowedTypes.map((typeValue) => (
                <option key={typeValue} value={typeValue}>
                  {CHECKPOINT_TYPE_LABELS[typeValue] || typeValue}
                </option>
              ))}
            </select>
            <input
              type="text"
              maxLength={1000}
              placeholder="Notes (optional)"
              value={createCheckpointForm.notes}
              onChange={(e) =>
                setCreateCheckpointForm({ ...createCheckpointForm, notes: e.target.value })
              }
              className="sm:col-span-2 rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowCreateCheckpoint(false)}
              className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-lg bg-[#0f2942] hover:bg-[#173a5c] px-4 py-2 text-sm font-semibold text-white cursor-pointer"
            >
              Create Checkpoint
            </button>
          </div>
        </form>
      )}

      {editingCheckpoint && (
        <form
          onSubmit={handleEditCheckpoint}
          className="rounded-xl bg-white p-6 border border-[#2f5d8c] shadow-xs space-y-4"
        >
          <h3 className="text-base font-semibold text-slate-900">
            Edit Checkpoint: {editingCheckpoint.name}
          </h3>
          <div className="grid gap-4 sm:grid-cols-2">
            <input
              type="text"
              required
              minLength={2}
              maxLength={64}
              pattern="[A-Za-z0-9_\-]+"
              title="Use letters, numbers, dashes (-), or underscores (_) only."
              placeholder="Checkpoint Code (e.g. MAIN-GATE)"
              value={editCheckpointForm.code}
              onChange={(e) =>
                setEditCheckpointForm({ ...editCheckpointForm, code: e.target.value })
              }
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm uppercase"
            />
            <input
              type="text"
              required
              minLength={2}
              maxLength={255}
              placeholder="Checkpoint Name (e.g. Main Gate)"
              value={editCheckpointForm.name}
              onChange={(e) =>
                setEditCheckpointForm({ ...editCheckpointForm, name: e.target.value })
              }
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            <input
              type="text"
              maxLength={255}
              placeholder="Location"
              value={editCheckpointForm.location}
              onChange={(e) =>
                setEditCheckpointForm({ ...editCheckpointForm, location: e.target.value })
              }
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            <select
              value={editCheckpointForm.type}
              onChange={(e) =>
                setEditCheckpointForm({ ...editCheckpointForm, type: e.target.value })
              }
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
            >
              {allowedTypes.map((typeValue) => (
                <option key={typeValue} value={typeValue}>
                  {CHECKPOINT_TYPE_LABELS[typeValue] || typeValue}
                </option>
              ))}
            </select>
            <input
              type="text"
              maxLength={1000}
              placeholder="Notes"
              value={editCheckpointForm.notes}
              onChange={(e) =>
                setEditCheckpointForm({ ...editCheckpointForm, notes: e.target.value })
              }
              className="sm:col-span-2 rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setEditingCheckpoint(null)}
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

      <div className="rounded-xl bg-white border border-slate-200 shadow-xs overflow-hidden">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            fetchCheckpoints(cpSearch, cpStatusFilter).catch((err) =>
              setFeedback({ type: 'error', text: extractErrorMessage(err) }),
            );
          }}
          className="p-4 border-b border-slate-200 flex flex-wrap gap-2"
        >
          <input
            type="text"
            value={cpSearch}
            onChange={(e) => setCpSearch(e.target.value)}
            placeholder="Search checkpoints by code, name, or location..."
            className="flex-1 min-w-56 rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
          <select
            value={cpStatusFilter}
            onChange={(e) => {
              const next = e.target.value;
              setCpStatusFilter(next);
              fetchCheckpoints(cpSearch, next).catch((err) =>
                setFeedback({ type: 'error', text: extractErrorMessage(err) }),
              );
            }}
            className="rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
          >
            <option value="">All Statuses</option>
            <option value="true">Active Only</option>
            <option value="false">Inactive Only</option>
          </select>
          <button
            type="submit"
            className="rounded-lg bg-[#0f2942] hover:bg-[#173a5c] px-4 py-2 text-sm font-medium text-white cursor-pointer"
          >
            Filter
          </button>
        </form>

        {loading ? (
          <TableSkeletonRows rows={4} columns={4} />
        ) : checkpoints.length === 0 ? (
          <div className="p-6 text-sm text-slate-500">
            No checkpoints found. Add your first campus gate above (for example, Main Gate, North Gate, or South Gate).
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 text-xs uppercase text-slate-500 border-b border-slate-200">
                <tr>
                  <th className="px-4 py-3">Checkpoint</th>
                  <th className="px-4 py-3">Location / Type</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {checkpoints.map((cp) => (
                  <tr key={cp.id} className="hover:bg-slate-50">
                    <td className="px-4 py-3">
                      <span className="font-semibold text-slate-900">{cp.name}</span>
                      <span className="block font-mono text-xs text-slate-500">
                        {cp.code}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-slate-700">
                      <span>{cp.location || '—'}</span>
                      <span className="block text-xs text-slate-500">
                        {CHECKPOINT_TYPE_LABELS[cp.type] || cp.type}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                          cp.is_active
                            ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                            : 'bg-rose-50 text-rose-700 border border-rose-200'
                        }`}
                      >
                        {cp.is_active ? 'Active' : 'Deactivated'}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <RowActionsMenu
                        label={`Actions for ${cp.name}`}
                        actions={[
                          {
                            label: 'Edit',
                            tone: 'primary',
                            onClick: () => startEditCheckpoint(cp),
                          },
                          {
                            label: cp.is_active ? 'Deactivate' : 'Reactivate',
                            tone: cp.is_active ? 'danger' : 'success',
                            onClick: () => handleToggleCheckpoint(cp),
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
      </div>
    </div>
  );
}
