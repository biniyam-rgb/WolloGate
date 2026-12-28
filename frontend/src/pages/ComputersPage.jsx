import { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import { ButtonSpinner, TableSkeletonRows } from '../components/LoadingUI';
import ComputerBarcodeModal from '../components/ComputerBarcodeModal';
import PaginationBar from '../components/PaginationBar';
import PhoneScannerModal from '../components/PhoneScannerModal';
import ProtectedPhoto from '../components/ProtectedPhoto';
import RowActionsMenu from '../components/RowActionsMenu';
import { useAuth } from '../context/authContext';
import { useDisplayPreferences } from '../context/displayPreferencesContext';
import { apiRequest } from '../lib/api';

const CameraBarcodeScanner = lazy(() => import('../components/CameraBarcodeScanner'));

const COMPUTER_TYPE_LABELS = {
  laptop: 'Laptop',
  desktop: 'Desktop',
  notebook: 'Notebook',
  other: 'Other',
};

function extractError(err) {
  const firstError = err.data?.errors
    ? Object.values(err.data.errors).flat()[0]
    : null;
  return firstError || err.message || 'Operation failed.';
}

function movementStateBadge(state) {
  if (state === 'recorded_outside') {
    return {
      label: 'Outside Campus',
      cls: 'bg-amber-50 text-amber-800 border-amber-200',
    };
  }
  return {
    label: 'No Recorded Exit',
    cls: 'bg-slate-100 text-slate-700 border-slate-200',
  };
}

export default function ComputersPage() {
  const { hasPermission } = useAuth();
  const { formatDateTime } = useDisplayPreferences();
  const canManage = hasPermission('computers.manage');
  const canVerify = hasPermission('computers.exit_return');
  const lookingUpRef = useRef(false);

  const [activeTab, setActiveTab] = useState(canVerify ? 'verify' : 'registry');
  const [feedback, setFeedback] = useState({ type: '', text: '' });

  // Verification state
  const [checkpoints, setCheckpoints] = useState([]);
  const [selectedCheckpointId, setSelectedCheckpointId] = useState('');
  const [serialQuery, setSerialQuery] = useState('');
  const [cameraOpen, setCameraOpen] = useState(false);
  const [lookingUp, setLookingUp] = useState(false);
  const [lookupResult, setLookupResult] = useState(null);
  const [checkSerialMatches, setCheckSerialMatches] = useState(false);
  const [checkOwnerMatches, setCheckOwnerMatches] = useState(false);
  const [verifyNotes, setVerifyNotes] = useState('');
  const [submittingMovement, setSubmittingMovement] = useState(false);
  const [recentMovements, setRecentMovements] = useState([]);

  // Registry state
  const [computers, setComputers] = useState([]);
  const [computerMeta, setComputerMeta] = useState({ current_page: 1, last_page: 1, per_page: 10, total: 0 });
  const [allowedTypes, setAllowedTypes] = useState(Object.keys(COMPUTER_TYPE_LABELS));
  const [loadingRegistry, setLoadingRegistry] = useState(canManage);
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [showRegisterForm, setShowRegisterForm] = useState(false);

  // Registration form & student owner picker
  const [regForm, setRegForm] = useState({
    student_id: '',
    owner_email: '',
    owner_phone: '',
    serial_number: '',
    brand: '',
    model: '',
    computer_type: 'laptop',
    notes: '',
  });
  const [ownerSearch, setOwnerSearch] = useState('');
  const [ownerOptions, setOwnerOptions] = useState([]);
  const [submittingRegister, setSubmittingRegister] = useState(false);

  const [editComputer, setEditComputer] = useState(null);
  const [editForm, setEditForm] = useState({
    brand: '',
    model: '',
    computer_type: 'laptop',
    owner_email: '',
    owner_phone: '',
    notes: '',
  });
  const [submittingEdit, setSubmittingEdit] = useState(false);
  const [labelComputer, setLabelComputer] = useState(null);

  const [historyComputer, setHistoryComputer] = useState(null);
  const [historyMovements, setHistoryMovements] = useState([]);

  const fetchComputers = useCallback(
    async (
      s = searchTerm,
      st = statusFilter,
      pageVal = 1,
      perPageVal = computerMeta.per_page || 10,
    ) => {
      if (!canManage) return;
      const params = new URLSearchParams();
      if (s.trim()) params.set('search', s.trim());
      if (st) params.set('status', st);
      params.set('page', String(pageVal));
      params.set('per_page', String(perPageVal));
      const q = params.toString() ? `?${params.toString()}` : '';
      const data = await apiRequest(`/api/computers${q}`);
      setComputers(data.computers || []);
      setComputerMeta(
        data.meta || {
          current_page: 1,
          last_page: 1,
          per_page: perPageVal,
          total: (data.computers || []).length,
        },
      );
      if (Array.isArray(data.allowed_types) && data.allowed_types.length > 0) {
        setAllowedTypes(data.allowed_types);
      }
    },
    [canManage, searchTerm, statusFilter, computerMeta.per_page],
  );

  const fetchRecentMovements = useCallback(async () => {
    if (!canVerify) return;
    const data = await apiRequest('/api/computer-verifications/recent');
    setRecentMovements(data.movements || []);
  }, [canVerify]);

  const fetchOwnerOptions = useCallback(async (queryText) => {
    const params = new URLSearchParams({ per_page: '20' });
    if (queryText.trim()) {
      params.set('search', queryText.trim());
    }
    const data = await apiRequest(`/api/students?${params.toString()}`);
    setOwnerOptions(data.students || []);
  }, []);

  useEffect(() => {
    let active = true;

    async function init() {
      try {
        const requests = [apiRequest('/api/checkpoint/options')];
        if (canManage) requests.push(apiRequest('/api/computers?per_page=10'));
        if (canVerify) requests.push(apiRequest('/api/computer-verifications/recent'));

        const results = await Promise.all(requests);
        if (!active) return;

        let idx = 0;
        const cpData = results[idx++];
        const activeCps = cpData.checkpoints || [];
        setCheckpoints(activeCps);
        if (activeCps.length > 0) {
          setSelectedCheckpointId(String(activeCps[0].id));
        }

        if (canManage) {
          const compData = results[idx++];
          setComputers(compData.computers || []);
          setComputerMeta(
            compData.meta || {
              current_page: 1,
              last_page: 1,
              per_page: 10,
              total: (compData.computers || []).length,
            },
          );
          if (Array.isArray(compData.allowed_types) && compData.allowed_types.length > 0) {
            setAllowedTypes(compData.allowed_types);
          }
        }

        if (canVerify) {
          const movData = results[idx++];
          setRecentMovements(movData.movements || []);
        }
      } catch (err) {
        if (!active) return;
        setFeedback({ type: 'error', text: extractError(err) });
      } finally {
        if (active) setLoadingRegistry(false);
      }
    }

    init();
    return () => {
      active = false;
    };
  }, [canManage, canVerify]);

  useEffect(() => {
    if (!showRegisterForm || !canManage) return;
    let active = true;

    async function loadOwners() {
      try {
        const data = await apiRequest('/api/students?per_page=20');
        if (!active) return;
        setOwnerOptions(data.students || []);
      } catch {
        // Keep silent if owner list fails; user can retry search.
      }
    }

    loadOwners();
    return () => {
      active = false;
    };
  }, [showRegisterForm, canManage]);

  const performSerialLookup = useCallback(async (rawSerial) => {
    const trimmed = rawSerial.trim();
    if (!trimmed || lookingUpRef.current) return;

    lookingUpRef.current = true;
    setLookingUp(true);
    setFeedback({ type: '', text: '' });
    setCheckSerialMatches(false);
    setCheckOwnerMatches(false);
    setVerifyNotes('');

    try {
      const data = await apiRequest('/api/computer-verifications/lookup', {
        method: 'POST',
        body: JSON.stringify({ query: trimmed }),
      });
      setLookupResult(data);
    } catch (err) {
      setFeedback({ type: 'error', text: extractError(err) });
    } finally {
      lookingUpRef.current = false;
      setLookingUp(false);
    }
  }, []);

  async function handleLookupSubmit(event) {
    event.preventDefault();
    await performSerialLookup(serialQuery);
  }

  const handleCameraDetected = useCallback(
    async (text) => {
      setCameraOpen(false);
      setSerialQuery(text);
      await performSerialLookup(text);
    },
    [performSerialLookup],
  );

  async function handleRecordMovement(movementType, verificationResult) {
    if (!lookupResult || submittingMovement) return;
    if (!selectedCheckpointId) {
      setFeedback({
        type: 'error',
        text: 'Select an active checkpoint location before recording verification.',
      });
      return;
    }

    setSubmittingMovement(true);
    setFeedback({ type: '', text: '' });

    try {
      const data = await apiRequest('/api/computer-verifications/record', {
        method: 'POST',
        body: JSON.stringify({
          checkpoint_id: Number(selectedCheckpointId),
          scanned_serial: lookupResult.scanned_serial,
          computer_id: lookupResult.computer?.id ?? null,
          movement_type: movementType,
          verification_result: verificationResult,
          notes: verifyNotes.trim() || null,
        }),
      });
      const notifSummary = data.notification
        ? ` Email status (${data.notification.recipient_email}): ${data.notification.status}.`
        : '';
      setFeedback({ type: 'success', text: `${data.message}${notifSummary}` });
      await Promise.all([
        fetchRecentMovements(),
        fetchComputers().catch(() => {}),
        performSerialLookup(lookupResult.scanned_serial),
      ]);
    } catch (err) {
      setFeedback({ type: 'error', text: extractError(err) });
    } finally {
      setSubmittingMovement(false);
    }
  }

  async function handleRegisterComputer(event) {
    event.preventDefault();
    setSubmittingRegister(true);
    setFeedback({ type: '', text: '' });

    try {
      const payload = {
        owner_type: 'student',
        student_id: Number(regForm.student_id),
        owner_email: regForm.owner_email.trim(),
        owner_phone: regForm.owner_phone.trim() || null,
        serial_number: regForm.serial_number,
        brand: regForm.brand,
        model: regForm.model,
        computer_type: regForm.computer_type,
        notes: regForm.notes,
      };
      const data = await apiRequest('/api/computers', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      setFeedback({ type: 'success', text: data.message });
      setRegForm({
        student_id: '',
        owner_email: '',
        owner_phone: '',
        serial_number: '',
        brand: '',
        model: '',
        computer_type: 'laptop',
        notes: '',
      });
      setShowRegisterForm(false);
      if (data.computer) {
        setLabelComputer(data.computer);
      }
      await fetchComputers();
    } catch (err) {
      setFeedback({ type: 'error', text: extractError(err) });
    } finally {
      setSubmittingRegister(false);
    }
  }

  function openEditComputer(computer) {
    setEditComputer(computer);
    setEditForm({
      brand: computer.brand || '',
      model: computer.model || '',
      computer_type: computer.computer_type || 'laptop',
      owner_email: computer.owner_email || computer.owner?.email || '',
      owner_phone: computer.owner_phone || computer.owner?.phone || '',
      notes: computer.notes || '',
    });
    setFeedback({ type: '', text: '' });
  }

  async function handleUpdateComputer(event) {
    event.preventDefault();
    if (!editComputer || submittingEdit) return;
    setSubmittingEdit(true);
    setFeedback({ type: '', text: '' });

    try {
      const data = await apiRequest(`/api/computers/${editComputer.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          brand: editForm.brand,
          model: editForm.model,
          computer_type: editForm.computer_type,
          owner_email: editForm.owner_email.trim(),
          owner_phone: editForm.owner_phone.trim() || null,
          notes: editForm.notes,
        }),
      });
      setFeedback({ type: 'success', text: data.message });
      setEditComputer(null);
      await fetchComputers(searchTerm, statusFilter, computerMeta.current_page || 1);
    } catch (err) {
      setFeedback({ type: 'error', text: extractError(err) });
    } finally {
      setSubmittingEdit(false);
    }
  }

  async function handleDeactivateComputer(computer) {
    const reason = window.prompt(
      `Deactivate ${computer.registration_code} (${computer.serial_number})? Enter reason:`,
      'Owner graduated / replaced computer',
    );
    if (reason === null) return;

    setFeedback({ type: '', text: '' });
    try {
      const data = await apiRequest(`/api/computers/${computer.id}/deactivate`, {
        method: 'PATCH',
        body: JSON.stringify({ reason }),
      });
      setFeedback({ type: 'success', text: data.message });
      await fetchComputers();
    } catch (err) {
      setFeedback({ type: 'error', text: extractError(err) });
    }
  }

  async function openHistory(computer) {
    try {
      const data = await apiRequest(`/api/computers/${computer.id}/movements`);
      setHistoryComputer(computer);
      setHistoryMovements(data.movements || []);
    } catch (err) {
      setFeedback({ type: 'error', text: extractError(err) });
    }
  }

  const checklistReady = Boolean(lookupResult?.found && checkSerialMatches && checkOwnerMatches);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-xl border border-slate-200 bg-white p-1 shadow-xs">
          {canVerify && (
            <button
              type="button"
              onClick={() => setActiveTab('verify')}
              className={`rounded-lg px-4 py-2 text-sm font-semibold cursor-pointer transition ${
                activeTab === 'verify'
                  ? 'bg-[#0f2942] text-white'
                  : 'text-slate-700 hover:bg-slate-100'
              }`}
            >
              Computer Exit Verification
            </button>
          )}
          {canManage && (
            <button
              type="button"
              onClick={() => setActiveTab('registry')}
              className={`rounded-lg px-4 py-2 text-sm font-semibold cursor-pointer transition ${
                activeTab === 'registry'
                  ? 'bg-[#0f2942] text-white'
                  : 'text-slate-700 hover:bg-slate-100'
              }`}
            >
              Registered Computers ({computerMeta.total || computers.length})
            </button>
          )}
        </div>

        {canManage && activeTab === 'registry' && (
          <button
            type="button"
            onClick={() => setShowRegisterForm((prev) => !prev)}
            className="rounded-lg bg-[#0f2942] hover:bg-[#173a5c] px-4 py-2 text-sm font-semibold text-white cursor-pointer"
          >
            {showRegisterForm ? 'Close Form' : '+ Register Computer'}
          </button>
        )}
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

      {activeTab === 'verify' && canVerify && (
        <div className="space-y-6">
          <section className="rounded-xl bg-white p-5 border border-slate-200 shadow-xs space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  IT Officer Computer Exit Verification
                </h2>
                <p className="text-xs text-slate-600 mt-0.5">
                  Look up the computer serial number or registration code, compare the owner photo and physical serial, and record verified exits.
                </p>
              </div>

              <div className="flex items-center gap-2">
                <label
                  htmlFor="computer-verify-checkpoint"
                  className="text-xs font-semibold text-slate-600"
                >
                  Checkpoint:
                </label>
                <select
                  id="computer-verify-checkpoint"
                  value={selectedCheckpointId}
                  onChange={(e) => setSelectedCheckpointId(e.target.value)}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-900"
                >
                  {checkpoints.length === 0 ? (
                    <option value="">No active checkpoints</option>
                  ) : (
                    checkpoints.map((cp) => (
                      <option key={cp.id} value={cp.id}>
                        {cp.name} ({cp.code})
                      </option>
                    ))
                  )}
                </select>
              </div>
            </div>

            <form onSubmit={handleLookupSubmit} className="flex flex-col sm:flex-row gap-3">
              <input
                type="text"
                value={serialQuery}
                onChange={(e) => setSerialQuery(e.target.value)}
                placeholder="Enter or scan computer serial number (e.g. SN-ABC-123 or WG-PC-0001)..."
                className="flex-1 rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm uppercase focus:border-[#0f2942] focus:outline-none focus:ring-2 focus:ring-[#0f2942]/15"
              />
              <button
                type="submit"
                disabled={lookingUp || !serialQuery.trim()}
                className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#0f2942] hover:bg-[#173a5c] disabled:opacity-60 disabled:cursor-not-allowed px-6 py-2.5 text-sm font-semibold text-white cursor-pointer whitespace-nowrap"
              >
                {lookingUp && <ButtonSpinner className="h-3.5 w-3.5 text-white" />}
                {lookingUp ? 'Verifying…' : 'Verify Serial'}
              </button>
              <button
                type="button"
                onClick={() => setCameraOpen((prev) => !prev)}
                className="rounded-lg border border-slate-300 bg-slate-50 hover:bg-slate-100 px-4 py-2.5 text-sm font-semibold text-[#0f2942] cursor-pointer whitespace-nowrap"
              >
                {cameraOpen ? 'Stop Camera' : 'Use PC Camera'}
              </button>
              <PhoneScannerModal
                mode="computer_serial"
                label="Computer Exit Verification"
                onScan={(scannedSerial) => {
                  if (!scannedSerial || lookingUpRef.current) return;
                  setCameraOpen(false);
                  setSerialQuery(scannedSerial);
                  performSerialLookup(scannedSerial);
                }}
              />
            </form>

            {cameraOpen && (
              <Suspense
                fallback={
                  <div className="rounded-xl border border-slate-200 bg-slate-900 px-4 py-6 text-center text-xs text-slate-200">
                    Loading PC camera scanner...
                  </div>
                }
              >
                <CameraBarcodeScanner
                  onDetected={handleCameraDetected}
                  onClose={() => setCameraOpen(false)}
                />
              </Suspense>
            )}
          </section>

          <div className="grid gap-6 lg:grid-cols-3">
            <section className="lg:col-span-2 rounded-xl bg-white p-6 border border-slate-200 shadow-xs space-y-5">
              {!lookupResult ? (
                <div className="py-10 text-center space-y-2">
                  <p className="text-base font-semibold text-slate-800">
                    Ready for IT Officer computer verification
                  </p>
                  <p className="text-sm text-slate-500">
                    Scan or enter a computer serial number above to inspect registration and owner identity.
                  </p>
                </div>
              ) : lookupResult.found && lookupResult.computer ? (
                <div className="space-y-5">
                  <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-base font-bold text-emerald-900 flex flex-wrap items-center justify-between gap-2">
                    <span>REGISTERED — ACTIVE COMPUTER</span>
                    <span
                      className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold ${
                        movementStateBadge(lookupResult.computer.current_movement_state).cls
                      }`}
                    >
                      {movementStateBadge(lookupResult.computer.current_movement_state).label}
                    </span>
                  </div>

                  <div className="flex flex-col sm:flex-row gap-6 items-start">
                    <ProtectedPhoto
                      key={lookupResult.computer.owner?.photo_url || lookupResult.computer.id}
                      path={lookupResult.computer.owner?.photo_url}
                      alt={lookupResult.computer.owner?.full_name || 'Owner photo'}
                      className="h-44 w-36 rounded-xl object-cover border border-slate-200 shrink-0"
                    />

                    <dl className="grid grid-cols-3 gap-x-4 gap-y-2 text-sm flex-1 w-full">
                      <dt className="text-slate-500">Student</dt>
                      <dd className="col-span-2 font-semibold text-slate-900">
                        {lookupResult.computer.owner?.full_name}
                      </dd>

                      <dt className="text-slate-500">Student ID</dt>
                      <dd className="col-span-2 font-mono text-slate-800">
                        {lookupResult.computer.owner?.identifier}
                      </dd>

                      <dt className="text-slate-500">Brand / Model</dt>
                      <dd className="col-span-2 text-slate-800">
                        {lookupResult.computer.brand} {lookupResult.computer.model} (
                        {COMPUTER_TYPE_LABELS[lookupResult.computer.computer_type] ||
                          lookupResult.computer.computer_type}
                        )
                      </dd>

                      <dt className="text-slate-500">Serial</dt>
                      <dd className="col-span-2 font-mono font-bold text-slate-900">
                        {lookupResult.computer.serial_number}
                      </dd>

                      <dt className="text-slate-500">Registration</dt>
                      <dd className="col-span-2 font-mono text-slate-700">
                        {lookupResult.computer.registration_code}
                      </dd>

                      <dt className="text-slate-500">Last verified</dt>
                      <dd className="col-span-2 text-slate-600 text-xs">
                        {lookupResult.computer.latest_movement
                          ? `${lookupResult.computer.latest_movement.movement_type.toUpperCase()} at ${lookupResult.computer.latest_movement.checkpoint?.name} (${formatDateTime(lookupResult.computer.latest_movement.movement_time)})`
                          : 'No exit recorded yet'}
                      </dd>
                    </dl>
                  </div>

                  <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 space-y-2 text-sm">
                    <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                      IT Officer Verification Checklist
                    </p>
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={checkSerialMatches}
                        onChange={(e) => setCheckSerialMatches(e.target.checked)}
                      />
                      <span>Physical serial number on the computer matches the screen</span>
                    </label>
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={checkOwnerMatches}
                        onChange={(e) => setCheckOwnerMatches(e.target.checked)}
                      />
                      <span>Person carrying the computer matches the registered owner photo/ID</span>
                    </label>
                  </div>

                  <div className="space-y-3">
                    <input
                      type="text"
                      value={verifyNotes}
                      onChange={(e) => setVerifyNotes(e.target.value)}
                      placeholder="Optional verification or mismatch note..."
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    />

                    <div className="flex flex-wrap gap-3">
                      <button
                        type="button"
                        disabled={!checklistReady || submittingMovement || !selectedCheckpointId}
                        onClick={() => handleRecordMovement('exit', 'verified')}
                        className="rounded-lg bg-emerald-700 hover:bg-emerald-800 disabled:opacity-40 disabled:cursor-not-allowed px-5 py-2.5 text-sm font-semibold text-white cursor-pointer"
                      >
                        Record Exit
                      </button>

                      <button
                        type="button"
                        disabled={submittingMovement || !selectedCheckpointId}
                        onClick={() => handleRecordMovement('exit', 'serial_mismatch')}
                        className="rounded-lg border border-rose-300 bg-rose-50 hover:bg-rose-100 px-4 py-2.5 text-sm font-semibold text-rose-800 cursor-pointer"
                      >
                        Flag Serial Mismatch
                      </button>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-base font-bold text-rose-900">
                    {lookupResult.has_inactive_history
                      ? 'INACTIVE REGISTRATION ONLY'
                      : 'COMPUTER NOT REGISTERED'}
                  </div>
                  <p className="text-sm text-slate-700">{lookupResult.warning}</p>
                  <p className="text-xs font-mono text-slate-500">
                    Serial queried: {lookupResult.scanned_serial}
                  </p>

                  <div className="space-y-3 pt-2">
                    <input
                      type="text"
                      value={verifyNotes}
                      onChange={(e) => setVerifyNotes(e.target.value)}
                      placeholder="Warning note (optional)..."
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    />
                    <button
                      type="button"
                      disabled={submittingMovement || !selectedCheckpointId}
                      onClick={() => handleRecordMovement('exit', 'not_registered')}
                      className="rounded-lg bg-amber-600 hover:bg-amber-700 px-5 py-2.5 text-sm font-semibold text-white cursor-pointer"
                    >
                      Log Unregistered Computer Warning
                    </button>
                  </div>
                </div>
              )}
            </section>

            <section className="rounded-xl bg-white p-5 border border-slate-200 shadow-xs space-y-3">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                Recent Computer Verifications
              </h3>

              {recentMovements.length === 0 ? (
                <p className="text-xs text-slate-500">No computer movements verified yet.</p>
              ) : (
                <div className="divide-y divide-slate-200">
                  {recentMovements.map((mov) => (
                    <div key={mov.id} className="py-2.5 text-xs space-y-0.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono font-semibold text-slate-900">
                          {mov.scanned_serial}
                        </span>
                        <span
                          className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${
                            mov.is_valid_movement
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                              : 'bg-rose-50 text-rose-700 border-rose-200'
                          }`}
                        >
                          {mov.movement_type} · {mov.verification_result}
                        </span>
                      </div>
                      <p className="text-slate-600">
                        {mov.owner_name || 'Unregistered'} · {mov.checkpoint?.name}
                      </p>
                      <p className="text-slate-400">
                        {formatDateTime(mov.movement_time)}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        </div>
      )}

      {activeTab === 'registry' && canManage && (
        <div className="space-y-6">
          {showRegisterForm && (
            <form
              onSubmit={handleRegisterComputer}
              className="rounded-xl bg-white p-6 border border-slate-200 shadow-xs space-y-4"
            >
              <h3 className="text-base font-semibold text-slate-900">
                Register Student Computer
              </h3>
              <p className="text-xs text-slate-500">
                Active serial numbers cannot be duplicated. Owner email is pre-filled from the student record if available and receives automatic exit alerts.
              </p>

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-600 mb-1">
                    Search Student
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={ownerSearch}
                      onChange={(e) => setOwnerSearch(e.target.value)}
                      placeholder="Search by student name or university ID..."
                      className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    />
                    <button
                      type="button"
                      onClick={() => fetchOwnerOptions(ownerSearch)}
                      className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700 cursor-pointer"
                    >
                      Find
                    </button>
                  </div>
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-600 mb-1">
                    Select Student Owner
                  </label>
                  <select
                    required
                    value={regForm.student_id}
                    onChange={(e) => {
                      const nextId = e.target.value;
                      const match = ownerOptions.find((item) => String(item.id) === nextId);
                      setRegForm({
                        ...regForm,
                        student_id: nextId,
                        owner_email: match?.email || '',
                        owner_phone: match?.phone || '',
                      });
                    }}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                  >
                    <option value="">Choose a student...</option>
                    {ownerOptions.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.full_name} ({item.student_number}) — {item.email || 'No email on file'}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="reg-owner-email" className="block text-xs font-semibold text-slate-600 mb-1">
                    Owner Email (for exit alerts) *
                  </label>
                  <input
                    id="reg-owner-email"
                    type="email"
                    required
                    placeholder="student@wollo.edu.et"
                    value={regForm.owner_email}
                    onChange={(e) => setRegForm({ ...regForm, owner_email: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>

                <div>
                  <label htmlFor="reg-owner-phone" className="block text-xs font-semibold text-slate-600 mb-1">
                    Owner Phone Number (optional)
                  </label>
                  <input
                    id="reg-owner-phone"
                    type="tel"
                    placeholder="e.g. +251911223344"
                    value={regForm.owner_phone}
                    onChange={(e) => setRegForm({ ...regForm, owner_phone: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>

                <input
                  type="text"
                  required
                  placeholder="Serial Number (e.g. SN-LENOVO-001)"
                  value={regForm.serial_number}
                  onChange={(e) => setRegForm({ ...regForm, serial_number: e.target.value })}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm uppercase"
                />

                <select
                  value={regForm.computer_type}
                  onChange={(e) => setRegForm({ ...regForm, computer_type: e.target.value })}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                >
                  {allowedTypes.map((t) => (
                    <option key={t} value={t}>
                      {COMPUTER_TYPE_LABELS[t] || t}
                    </option>
                  ))}
                </select>

                <input
                  type="text"
                  required
                  placeholder="Brand (e.g. Lenovo)"
                  value={regForm.brand}
                  onChange={(e) => setRegForm({ ...regForm, brand: e.target.value })}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />

                <input
                  type="text"
                  required
                  placeholder="Model (e.g. ThinkPad E14)"
                  value={regForm.model}
                  onChange={(e) => setRegForm({ ...regForm, model: e.target.value })}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />

                <input
                  type="text"
                  placeholder="Notes (optional)"
                  value={regForm.notes}
                  onChange={(e) => setRegForm({ ...regForm, notes: e.target.value })}
                  className="sm:col-span-2 rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowRegisterForm(false)}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submittingRegister}
                  className="rounded-lg bg-[#0f2942] hover:bg-[#173a5c] disabled:opacity-60 px-4 py-2 text-sm font-semibold text-white cursor-pointer"
                >
                  {submittingRegister ? 'Registering...' : 'Save Registration'}
                </button>
              </div>
            </form>
          )}

          {historyComputer && (
            <div className="rounded-xl bg-white p-5 border border-[#2f5d8c] shadow-xs space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-slate-900">
                  Movement History: {historyComputer.registration_code} ({historyComputer.serial_number})
                </h3>
                <button
                  type="button"
                  onClick={() => setHistoryComputer(null)}
                  className="text-xs font-semibold text-slate-500 hover:text-slate-900 cursor-pointer"
                >
                  Close
                </button>
              </div>

              {historyMovements.length === 0 ? (
                <p className="text-xs text-slate-500">No recorded exit movements yet.</p>
              ) : (
                <div className="divide-y divide-slate-200 text-xs">
                  {historyMovements.map((m) => (
                    <div key={m.id} className="py-2 flex flex-wrap justify-between gap-2">
                      <div>
                        <strong className="uppercase">{m.movement_type}</strong> ·{' '}
                        {m.verification_result} at {m.checkpoint?.name || '—'}
                        {m.officer ? ` · checked by ${m.officer.name}` : ''}
                      </div>
                      <span className="text-slate-500">{formatDateTime(m.movement_time)}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          <div className="rounded-xl bg-white border border-slate-200 shadow-xs overflow-hidden">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                fetchComputers(searchTerm, statusFilter, 1).catch((err) =>
                  setFeedback({ type: 'error', text: extractError(err) }),
                );
              }}
              className="p-4 border-b border-slate-200 flex flex-wrap gap-2"
            >
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Search by serial number, code, brand, or student..."
                className="flex-1 min-w-56 rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                <option value="">All Statuses</option>
                <option value="active">Active</option>
                <option value="inactive">Inactive</option>
              </select>
              <button
                type="submit"
                className="rounded-lg bg-[#0f2942] hover:bg-[#173a5c] px-4 py-2 text-sm font-medium text-white cursor-pointer"
              >
                Filter
              </button>
            </form>

            {loadingRegistry ? (
              <TableSkeletonRows rows={6} columns={5} />
            ) : computers.length === 0 ? (
              <div className="p-6 text-sm text-slate-500">
                No computers registered yet. Click <strong>+ Register Computer</strong> above to add one.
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
                      <th className="px-4 py-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {computers.map((c) => {
                      const stateInfo = movementStateBadge(c.current_movement_state);
                      return (
                        <tr key={c.id} className="hover:bg-slate-50">
                          <td className="px-4 py-3">
                            <span className="font-semibold text-slate-900">
                              {c.brand} {c.model}
                            </span>
                            <span className="block font-mono text-xs text-slate-500">
                              {c.serial_number} · {c.registration_code}
                            </span>
                          </td>
                          <td className="px-4 py-3">
                            <span className="text-slate-900 font-medium">
                              {c.owner?.full_name || '—'}
                            </span>
                            <span className="block font-mono text-xs text-slate-500">
                              {c.owner?.identifier}
                            </span>
                            {(c.owner_email || c.owner_phone) && (
                              <span className="block text-[11px] text-slate-500">
                                {[c.owner_email, c.owner_phone].filter(Boolean).join(' · ')}
                              </span>
                            )}
                          </td>
                          <td className="px-4 py-3">
                            <span
                              className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold ${stateInfo.cls}`}
                            >
                              {stateInfo.label}
                            </span>
                          </td>
                          <td className="px-4 py-3">
                            <span
                              className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold ${
                                c.status === 'active'
                                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                  : 'bg-rose-50 text-rose-700 border-rose-200'
                              }`}
                            >
                              {c.status === 'active' ? 'Active' : 'Inactive'}
                            </span>
                          </td>
                          <td className="px-4 py-3 text-right whitespace-nowrap">
                            <RowActionsMenu
                              label={`Actions for ${c.registration_code}`}
                              actions={[
                                {
                                  label: 'Barcode Label',
                                  tone: 'primary',
                                  onClick: () => setLabelComputer(c),
                                },
                                {
                                  label: 'Edit',
                                  onClick: () => openEditComputer(c),
                                },
                                {
                                  label: 'History',
                                  onClick: () => openHistory(c),
                                },
                                {
                                  label: 'Deactivate',
                                  tone: 'danger',
                                  hidden: c.status !== 'active',
                                  onClick: () => handleDeactivateComputer(c),
                                },
                              ]}
                            />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                <PaginationBar
                  meta={computerMeta}
                  itemLabel="computer(s)"
                  onPageChange={(nextPage) =>
                    fetchComputers(searchTerm, statusFilter, nextPage).catch((err) =>
                      setFeedback({ type: 'error', text: extractError(err) }),
                    )
                  }
                  onPerPageChange={(nextSize) =>
                    fetchComputers(searchTerm, statusFilter, 1, nextSize).catch((err) =>
                      setFeedback({ type: 'error', text: extractError(err) }),
                    )
                  }
                />
              </div>
            )}
          </div>
        </div>
      )}

      {editComputer && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleUpdateComputer}
            className="w-full max-w-lg rounded-2xl bg-white border border-slate-200 shadow-xl p-6 space-y-4"
          >
            <div>
              <h3 className="text-base font-bold text-slate-900">
                Edit Computer: {editComputer.registration_code}
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Serial: <span className="font-mono font-semibold text-slate-700">{editComputer.serial_number}</span> · Owner: {editComputer.owner?.full_name || '—'}
              </p>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="edit-brand" className="block text-xs font-semibold text-slate-600 mb-1">
                  Brand *
                </label>
                <input
                  id="edit-brand"
                  type="text"
                  required
                  value={editForm.brand}
                  onChange={(e) => setEditForm({ ...editForm, brand: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>

              <div>
                <label htmlFor="edit-model" className="block text-xs font-semibold text-slate-600 mb-1">
                  Model *
                </label>
                <input
                  id="edit-model"
                  type="text"
                  required
                  value={editForm.model}
                  onChange={(e) => setEditForm({ ...editForm, model: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>

              <div>
                <label htmlFor="edit-type" className="block text-xs font-semibold text-slate-600 mb-1">
                  Computer Type
                </label>
                <select
                  id="edit-type"
                  value={editForm.computer_type}
                  onChange={(e) => setEditForm({ ...editForm, computer_type: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                >
                  {allowedTypes.map((t) => (
                    <option key={t} value={t}>
                      {COMPUTER_TYPE_LABELS[t] || t}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="edit-owner-email" className="block text-xs font-semibold text-slate-600 mb-1">
                  Owner Email *
                </label>
                <input
                  id="edit-owner-email"
                  type="email"
                  required
                  value={editForm.owner_email}
                  onChange={(e) => setEditForm({ ...editForm, owner_email: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>

              <div className="sm:col-span-2">
                <label htmlFor="edit-owner-phone" className="block text-xs font-semibold text-slate-600 mb-1">
                  Owner Phone Number (optional)
                </label>
                <input
                  id="edit-owner-phone"
                  type="tel"
                  placeholder="e.g. +251911223344"
                  value={editForm.owner_phone}
                  onChange={(e) => setEditForm({ ...editForm, owner_phone: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>

              <div className="sm:col-span-2">
                <label htmlFor="edit-notes" className="block text-xs font-semibold text-slate-600 mb-1">
                  Notes (optional)
                </label>
                <input
                  id="edit-notes"
                  type="text"
                  value={editForm.notes}
                  onChange={(e) => setEditForm({ ...editForm, notes: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={submittingEdit}
                onClick={() => setEditComputer(null)}
                className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submittingEdit}
                className="rounded-lg bg-[#0f2942] hover:bg-[#173a5c] disabled:opacity-60 px-4 py-2 text-sm font-semibold text-white cursor-pointer"
              >
                {submittingEdit ? 'Saving…' : 'Save Changes'}
              </button>
            </div>
          </form>
        </div>
      )}

      {labelComputer && (
        <ComputerBarcodeModal
          computer={labelComputer}
          onClose={() => setLabelComputer(null)}
        />
      )}
    </div>
  );
}
