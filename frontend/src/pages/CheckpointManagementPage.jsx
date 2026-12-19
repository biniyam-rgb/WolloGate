import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../context/authContext';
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

const EMPTY_DEVICE_FORM = {
  device_code: '',
  name: '',
  checkpoint_id: '',
  notes: '',
};

function extractErrorMessage(err) {
  const firstError = err.data?.errors
    ? Object.values(err.data.errors).flat()[0]
    : null;
  return firstError || err.message || 'Operation failed.';
}

function formatDateTime(isoValue) {
  if (!isoValue) return 'Never';
  return new Date(isoValue).toLocaleString();
}

export default function CheckpointManagementPage() {
  const { hasPermission } = useAuth();
  const canManageCheckpoints = hasPermission('checkpoints.manage');
  const canManageDevices = hasPermission('checkpoint_devices.manage');

  const [checkpoints, setCheckpoints] = useState([]);
  const [allowedTypes, setAllowedTypes] = useState(Object.keys(CHECKPOINT_TYPE_LABELS));
  const [devices, setDevices] = useState([]);
  const [assignableCheckpoints, setAssignableCheckpoints] = useState([]);

  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState({ type: '', text: '' });
  const [issuedCredential, setIssuedCredential] = useState(null);
  const [copiedToken, setCopiedToken] = useState(false);

  const [cpSearch, setCpSearch] = useState('');
  const [cpStatusFilter, setCpStatusFilter] = useState('');
  const [showCreateCheckpoint, setShowCreateCheckpoint] = useState(false);
  const [createCheckpointForm, setCreateCheckpointForm] = useState(EMPTY_CHECKPOINT_FORM);
  const [editingCheckpoint, setEditingCheckpoint] = useState(null);
  const [editCheckpointForm, setEditCheckpointForm] = useState(EMPTY_CHECKPOINT_FORM);

  const [devSearch, setDevSearch] = useState('');
  const [devCheckpointFilter, setDevCheckpointFilter] = useState('');
  const [devStatusFilter, setDevStatusFilter] = useState('');
  const [showCreateDevice, setShowCreateDevice] = useState(false);
  const [createDeviceForm, setCreateDeviceForm] = useState(EMPTY_DEVICE_FORM);
  const [editingDevice, setEditingDevice] = useState(null);
  const [editDeviceForm, setEditDeviceForm] = useState(EMPTY_DEVICE_FORM);

  const fetchCheckpoints = useCallback(
    async (searchValue = cpSearch, statusValue = cpStatusFilter) => {
      if (!canManageCheckpoints) return;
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
    [canManageCheckpoints, cpSearch, cpStatusFilter],
  );

  const fetchDevices = useCallback(
    async (
      searchValue = devSearch,
      checkpointValue = devCheckpointFilter,
      statusValue = devStatusFilter,
    ) => {
      if (!canManageDevices) return;
      const params = new URLSearchParams();
      if (searchValue.trim()) params.set('search', searchValue.trim());
      if (checkpointValue) params.set('checkpoint_id', checkpointValue);
      if (statusValue !== '') params.set('is_active', statusValue);
      const query = params.toString() ? `?${params.toString()}` : '';
      const data = await apiRequest(`/api/checkpoint-devices${query}`);
      setDevices(data.devices || []);
      setAssignableCheckpoints(data.checkpoints || []);
    },
    [canManageDevices, devSearch, devCheckpointFilter, devStatusFilter],
  );

  useEffect(() => {
    let active = true;

    async function init() {
      try {
        const requests = [];
        if (canManageCheckpoints) {
          requests.push(apiRequest('/api/checkpoints'));
        }
        if (canManageDevices) {
          requests.push(apiRequest('/api/checkpoint-devices'));
        }

        const results = await Promise.all(requests);
        if (!active) return;

        let index = 0;
        if (canManageCheckpoints) {
          const cpData = results[index++];
          setCheckpoints(cpData.checkpoints || []);
          if (Array.isArray(cpData.allowed_types) && cpData.allowed_types.length > 0) {
            setAllowedTypes(cpData.allowed_types);
          }
        }
        if (canManageDevices) {
          const devData = results[index++];
          setDevices(devData.devices || []);
          setAssignableCheckpoints(devData.checkpoints || []);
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
  }, [canManageCheckpoints, canManageDevices]);

  async function refreshAll() {
    await Promise.all([fetchCheckpoints(), fetchDevices()]);
  }

  async function handleCopyToken() {
    if (!issuedCredential?.plain_token) return;
    try {
      await navigator.clipboard.writeText(issuedCredential.plain_token);
      setCopiedToken(true);
      setTimeout(() => setCopiedToken(false), 2500);
    } catch {
      setFeedback({
        type: 'error',
        text: 'Clipboard unavailable. Please copy the credential manually from the box above.',
      });
    }
  }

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
      await refreshAll();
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
      await refreshAll();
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
      await refreshAll();
    } catch (err) {
      setFeedback({ type: 'error', text: extractErrorMessage(err) });
    }
  }

  async function handleCreateDevice(event) {
    event.preventDefault();
    setFeedback({ type: '', text: '' });

    try {
      const data = await apiRequest('/api/checkpoint-devices', {
        method: 'POST',
        body: JSON.stringify({
          ...createDeviceForm,
          checkpoint_id: Number(createDeviceForm.checkpoint_id),
        }),
      });
      setFeedback({ type: 'success', text: data.message });
      setIssuedCredential({
        title: 'New Checkpoint Device Registered',
        device: data.device,
        plain_token: data.plain_token,
      });
      setCopiedToken(false);
      setCreateDeviceForm(EMPTY_DEVICE_FORM);
      setShowCreateDevice(false);
      await refreshAll();
    } catch (err) {
      setFeedback({ type: 'error', text: extractErrorMessage(err) });
    }
  }

  function startEditDevice(device) {
    setEditingDevice(device);
    setEditDeviceForm({
      device_code: device.device_code || '',
      name: device.name || '',
      checkpoint_id: device.checkpoint_id ? String(device.checkpoint_id) : '',
      notes: device.notes || '',
    });
  }

  async function handleEditDevice(event) {
    event.preventDefault();
    setFeedback({ type: '', text: '' });

    try {
      const data = await apiRequest(`/api/checkpoint-devices/${editingDevice.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          ...editDeviceForm,
          checkpoint_id: Number(editDeviceForm.checkpoint_id),
        }),
      });
      setFeedback({ type: 'success', text: data.message });
      setEditingDevice(null);
      await refreshAll();
    } catch (err) {
      setFeedback({ type: 'error', text: extractErrorMessage(err) });
    }
  }

  async function handleRotateToken(device) {
    setFeedback({ type: '', text: '' });

    try {
      const data = await apiRequest(`/api/checkpoint-devices/${device.id}/rotate-token`, {
        method: 'POST',
        body: JSON.stringify({}),
      });
      setFeedback({ type: 'success', text: data.message });
      setIssuedCredential({
        title: 'Device Credential Rotated',
        device: data.device,
        plain_token: data.plain_token,
      });
      setCopiedToken(false);
      await fetchDevices();
    } catch (err) {
      setFeedback({ type: 'error', text: extractErrorMessage(err) });
    }
  }

  async function handleToggleDevice(device) {
    setFeedback({ type: '', text: '' });

    try {
      const endpoint = device.is_active
        ? `/api/checkpoint-devices/${device.id}/deactivate`
        : `/api/checkpoint-devices/${device.id}/reactivate`;
      const data = await apiRequest(endpoint, { method: 'PATCH' });
      setFeedback({ type: 'success', text: data.message });
      await refreshAll();
    } catch (err) {
      setFeedback({ type: 'error', text: extractErrorMessage(err) });
    }
  }

  const activeCheckpointsList = assignableCheckpoints.filter((cp) => cp.is_active);
  const activeCheckpointsCount = checkpoints.filter((cp) => cp.is_active).length;
  const activeDevicesCount = devices.filter((d) => d.is_active).length;

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <p className="text-sm text-slate-600">
          Configure campus gates, pair dedicated checkpoint computers, and rotate or revoke device credentials.
        </p>

        <div className="flex flex-wrap items-center gap-3">
          <span className="rounded-lg bg-white border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700">
            Active Gates: <strong>{activeCheckpointsCount}</strong> · Active Devices:{' '}
            <strong>{activeDevicesCount}</strong>
          </span>
          <Link
            to="/checkpoint"
            target="_blank"
            rel="noreferrer"
            className="rounded-lg border border-slate-300 bg-white hover:bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-800"
          >
            Open Checkpoint Terminal &rarr;
          </Link>
        </div>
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

      {issuedCredential && (
        <section className="rounded-xl border-2 border-amber-400 bg-amber-50 p-6 shadow-sm space-y-3">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="text-xs font-bold uppercase tracking-wide text-amber-800">
                One-Time Device Credential
              </p>
              <h3 className="text-lg font-bold text-slate-900">{issuedCredential.title}</h3>
              <p className="text-sm text-slate-700">
                Device <strong>{issuedCredential.device?.device_code}</strong> (
                {issuedCredential.device?.name}) is bound to{' '}
                <strong>
                  {issuedCredential.device?.checkpoint?.name} (
                  {issuedCredential.device?.checkpoint?.code})
                </strong>
                .
              </p>
            </div>
            <button
              type="button"
              onClick={() => setIssuedCredential(null)}
              className="rounded-lg border border-amber-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-amber-100 cursor-pointer"
            >
              Dismiss
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <code className="flex-1 min-w-64 rounded-lg border border-amber-300 bg-white px-3 py-2.5 text-sm font-mono text-slate-900 select-all break-all">
              {issuedCredential.plain_token}
            </code>
            <button
              type="button"
              onClick={handleCopyToken}
              className="rounded-lg bg-slate-900 hover:bg-slate-800 px-4 py-2.5 text-sm font-semibold text-white cursor-pointer"
            >
              {copiedToken ? 'Copied!' : 'Copy Credential'}
            </button>
          </div>

          <p className="text-xs text-amber-900">
            Save or paste this credential on the dedicated gate computer at{' '}
            <span className="font-mono font-semibold">/checkpoint/setup</span>. Only a SHA-256 hash is stored in the database, so this secret cannot be viewed again after dismissal.
          </p>
        </section>
      )}

      {canManageCheckpoints && (
        <section className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-lg font-bold text-slate-900">Campus Checkpoints</h3>
              <p className="text-xs text-slate-600">
                Deactivating a checkpoint immediately blocks all terminals assigned to it.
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

          {showCreateCheckpoint && (
            <form
              onSubmit={handleCreateCheckpoint}
              className="rounded-xl bg-white p-6 border border-slate-200 shadow-sm space-y-4"
            >
              <h4 className="text-base font-semibold text-slate-900">New Checkpoint</h4>
              <div className="grid gap-4 sm:grid-cols-2">
                <input
                  type="text"
                  required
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
                  placeholder="Checkpoint Name (e.g. Main Gate)"
                  value={createCheckpointForm.name}
                  onChange={(e) =>
                    setCreateCheckpointForm({ ...createCheckpointForm, name: e.target.value })
                  }
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
                <input
                  type="text"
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
              className="rounded-xl bg-white p-6 border border-[#2f5d8c] shadow-sm space-y-4"
            >
              <h4 className="text-base font-semibold text-slate-900">
                Edit Checkpoint: {editingCheckpoint.name}
              </h4>
              <div className="grid gap-4 sm:grid-cols-2">
                <input
                  type="text"
                  required
                  value={editCheckpointForm.code}
                  onChange={(e) =>
                    setEditCheckpointForm({ ...editCheckpointForm, code: e.target.value })
                  }
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm uppercase"
                />
                <input
                  type="text"
                  required
                  value={editCheckpointForm.name}
                  onChange={(e) =>
                    setEditCheckpointForm({ ...editCheckpointForm, name: e.target.value })
                  }
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
                <input
                  type="text"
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

          <div className="rounded-xl bg-white border border-slate-200 shadow-sm overflow-hidden">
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
                className="rounded-lg bg-slate-800 hover:bg-slate-900 px-4 py-2 text-sm font-medium text-white cursor-pointer"
              >
                Filter
              </button>
            </form>

            {loading ? (
              <div className="p-6 text-sm text-slate-500">Loading checkpoints...</div>
            ) : checkpoints.length === 0 ? (
              <div className="p-6 text-sm text-slate-500">
                No checkpoints created yet. Add your first campus gate above.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="bg-slate-50 text-xs uppercase text-slate-500 border-b border-slate-200">
                    <tr>
                      <th className="px-4 py-3">Checkpoint</th>
                      <th className="px-4 py-3">Location / Type</th>
                      <th className="px-4 py-3">Terminals</th>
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
                        <td className="px-4 py-3 text-slate-700">
                          <span className="text-xs font-medium">
                            {cp.active_devices_count} active / {cp.devices_count} total
                          </span>
                        </td>
                        <td className="px-4 py-3">
                          <span
                            className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                              cp.is_active
                                ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                : 'bg-red-50 text-red-700 border border-red-200'
                            }`}
                          >
                            {cp.is_active ? 'Active' : 'Deactivated'}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-right space-x-3 whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => startEditCheckpoint(cp)}
                            className="text-xs font-medium text-[#0f2942] hover:underline cursor-pointer"
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => handleToggleCheckpoint(cp)}
                            className={`text-xs font-medium hover:underline cursor-pointer ${
                              cp.is_active ? 'text-red-700' : 'text-emerald-700'
                            }`}
                          >
                            {cp.is_active ? 'Deactivate' : 'Reactivate'}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </section>
      )}

      {canManageDevices && (
        <section className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-lg font-bold text-slate-900">
                Registered Checkpoint Devices
              </h3>
              <p className="text-xs text-slate-600">
                Each gate terminal authenticates using a hashed credential that locks it to one checkpoint.
              </p>
            </div>

            <button
              type="button"
              onClick={() => {
                setShowCreateDevice((prev) => !prev);
                if (!createDeviceForm.checkpoint_id && activeCheckpointsList[0]?.id) {
                  setCreateDeviceForm((prev) => ({
                    ...prev,
                    checkpoint_id: String(activeCheckpointsList[0].id),
                  }));
                }
              }}
              className="rounded-lg bg-[#0f2942] hover:bg-[#173a5c] px-4 py-2 text-sm font-semibold text-white cursor-pointer"
            >
              {showCreateDevice ? 'Close Form' : '+ Register Device'}
            </button>
          </div>

          {showCreateDevice && (
            <form
              onSubmit={handleCreateDevice}
              className="rounded-xl bg-white p-6 border border-slate-200 shadow-sm space-y-4"
            >
              <h4 className="text-base font-semibold text-slate-900">
                Register Checkpoint Terminal Device
              </h4>
              <div className="grid gap-4 sm:grid-cols-2">
                <input
                  type="text"
                  required
                  placeholder="Device Code (e.g. DEVICE-001)"
                  value={createDeviceForm.device_code}
                  onChange={(e) =>
                    setCreateDeviceForm({ ...createDeviceForm, device_code: e.target.value })
                  }
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm uppercase"
                />
                <input
                  type="text"
                  required
                  placeholder="Terminal Name (e.g. Main Gate Kiosk 1)"
                  value={createDeviceForm.name}
                  onChange={(e) =>
                    setCreateDeviceForm({ ...createDeviceForm, name: e.target.value })
                  }
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
                <select
                  required
                  value={createDeviceForm.checkpoint_id}
                  onChange={(e) =>
                    setCreateDeviceForm({ ...createDeviceForm, checkpoint_id: e.target.value })
                  }
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
                >
                  <option value="">Select Active Checkpoint</option>
                  {activeCheckpointsList.map((cp) => (
                    <option key={cp.id} value={cp.id}>
                      {cp.name} ({cp.code})
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  placeholder="Notes (optional)"
                  value={createDeviceForm.notes}
                  onChange={(e) =>
                    setCreateDeviceForm({ ...createDeviceForm, notes: e.target.value })
                  }
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowCreateDevice(false)}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rounded-lg bg-[#0f2942] hover:bg-[#173a5c] px-4 py-2 text-sm font-semibold text-white cursor-pointer"
                >
                  Register &amp; Generate Credential
                </button>
              </div>
            </form>
          )}

          {editingDevice && (
            <form
              onSubmit={handleEditDevice}
              className="rounded-xl bg-white p-6 border border-[#2f5d8c] shadow-sm space-y-4"
            >
              <h4 className="text-base font-semibold text-slate-900">
                Edit / Reassign Device: {editingDevice.device_code}
              </h4>
              <div className="grid gap-4 sm:grid-cols-2">
                <input
                  type="text"
                  required
                  value={editDeviceForm.device_code}
                  onChange={(e) =>
                    setEditDeviceForm({ ...editDeviceForm, device_code: e.target.value })
                  }
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm uppercase"
                />
                <input
                  type="text"
                  required
                  value={editDeviceForm.name}
                  onChange={(e) =>
                    setEditDeviceForm({ ...editDeviceForm, name: e.target.value })
                  }
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
                <select
                  required
                  value={editDeviceForm.checkpoint_id}
                  onChange={(e) =>
                    setEditDeviceForm({ ...editDeviceForm, checkpoint_id: e.target.value })
                  }
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
                >
                  <option value="">Select Checkpoint</option>
                  {assignableCheckpoints.map((cp) => (
                    <option key={cp.id} value={cp.id} disabled={!cp.is_active}>
                      {cp.name} ({cp.code}){cp.is_active ? '' : ' — Inactive'}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  placeholder="Notes"
                  value={editDeviceForm.notes}
                  onChange={(e) =>
                    setEditDeviceForm({ ...editDeviceForm, notes: e.target.value })
                  }
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEditingDevice(null)}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rounded-lg bg-[#0f2942] hover:bg-[#173a5c] px-4 py-2 text-sm font-semibold text-white cursor-pointer"
                >
                  Save Device
                </button>
              </div>
            </form>
          )}

          <div className="rounded-xl bg-white border border-slate-200 shadow-sm overflow-hidden">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                fetchDevices(devSearch, devCheckpointFilter, devStatusFilter).catch((err) =>
                  setFeedback({ type: 'error', text: extractErrorMessage(err) }),
                );
              }}
              className="p-4 border-b border-slate-200 flex flex-wrap gap-2"
            >
              <input
                type="text"
                value={devSearch}
                onChange={(e) => setDevSearch(e.target.value)}
                placeholder="Search by device code, name, or checkpoint..."
                className="flex-1 min-w-56 rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
              <select
                value={devCheckpointFilter}
                onChange={(e) => {
                  const next = e.target.value;
                  setDevCheckpointFilter(next);
                  fetchDevices(devSearch, next, devStatusFilter).catch((err) =>
                    setFeedback({ type: 'error', text: extractErrorMessage(err) }),
                  );
                }}
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
              >
                <option value="">All Checkpoints</option>
                {assignableCheckpoints.map((cp) => (
                  <option key={cp.id} value={cp.id}>
                    {cp.name} ({cp.code})
                  </option>
                ))}
              </select>
              <select
                value={devStatusFilter}
                onChange={(e) => {
                  const next = e.target.value;
                  setDevStatusFilter(next);
                  fetchDevices(devSearch, devCheckpointFilter, next).catch((err) =>
                    setFeedback({ type: 'error', text: extractErrorMessage(err) }),
                  );
                }}
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
              >
                <option value="">All Statuses</option>
                <option value="true">Active Only</option>
                <option value="false">Deactivated Only</option>
              </select>
              <button
                type="submit"
                className="rounded-lg bg-slate-800 hover:bg-slate-900 px-4 py-2 text-sm font-medium text-white cursor-pointer"
              >
                Filter
              </button>
            </form>

            {loading ? (
              <div className="p-6 text-sm text-slate-500">Loading checkpoint devices...</div>
            ) : devices.length === 0 ? (
              <div className="p-6 text-sm text-slate-500">
                No checkpoint devices registered yet. Register a gate terminal above to generate its pairing credential.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="bg-slate-50 text-xs uppercase text-slate-500 border-b border-slate-200">
                    <tr>
                      <th className="px-4 py-3">Device</th>
                      <th className="px-4 py-3">Assigned Checkpoint</th>
                      <th className="px-4 py-3">Last Seen</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-4 py-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {devices.map((device) => (
                      <tr key={device.id} className="hover:bg-slate-50">
                        <td className="px-4 py-3">
                          <span className="font-mono text-xs font-semibold text-slate-900">
                            {device.device_code}
                          </span>
                          <span className="block font-medium text-slate-800">
                            {device.name}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-slate-700">
                          {device.checkpoint ? (
                            <div>
                              <span className="font-medium text-slate-900">
                                {device.checkpoint.name}
                              </span>
                              <span className="ml-1.5 font-mono text-xs text-slate-500">
                                ({device.checkpoint.code})
                              </span>
                              {!device.checkpoint.is_active && (
                                <span className="block text-xs font-semibold text-amber-700">
                                  Checkpoint Inactive (Blocked)
                                </span>
                              )}
                            </div>
                          ) : (
                            'Unassigned'
                          )}
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-600">
                          <span>{formatDateTime(device.last_seen_at)}</span>
                          {device.registered_by && (
                            <span className="block text-slate-400">
                              By {device.registered_by.username}
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          <span
                            className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                              device.is_active
                                ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                : 'bg-red-50 text-red-700 border border-red-200'
                            }`}
                          >
                            {device.is_active ? 'Active' : 'Deactivated'}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-right space-x-3 whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => startEditDevice(device)}
                            className="text-xs font-medium text-[#0f2942] hover:underline cursor-pointer"
                          >
                            Edit / Reassign
                          </button>
                          <button
                            type="button"
                            onClick={() => handleRotateToken(device)}
                            className="text-xs font-medium text-amber-700 hover:underline cursor-pointer"
                          >
                            Rotate Token
                          </button>
                          <button
                            type="button"
                            onClick={() => handleToggleDevice(device)}
                            className={`text-xs font-medium hover:underline cursor-pointer ${
                              device.is_active ? 'text-red-700' : 'text-emerald-700'
                            }`}
                          >
                            {device.is_active ? 'Deactivate' : 'Reactivate'}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </section>
      )}
    </div>
  );
}
