import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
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

function notificationStatusBadge(status) {
  if (status === 'sent') return 'bg-emerald-50 text-emerald-700 border-emerald-200';
  if (status === 'failed') return 'bg-rose-50 text-rose-700 border-rose-200';
  if (status === 'skipped') return 'bg-slate-100 text-slate-700 border-slate-200';
  if (status === 'processing') return 'bg-sky-50 text-sky-700 border-sky-200';
  return 'bg-amber-50 text-amber-800 border-amber-200';
}

export default function ComputersPage() {
  const { hasPermission } = useAuth();
  const { formatDateTime } = useDisplayPreferences();
  const [searchParams, setSearchParams] = useSearchParams();
  const canManage = hasPermission('computers.manage');
  const canVerify = hasPermission('computers.exit_return');
  const canViewEmailLogs = hasPermission('reports.view_all');
  const lookingUpRef = useRef(false);
  const ownerPickerRef = useRef(null);
  const skipNextAutoSearchRef = useRef(false);

  const requestedTab = searchParams.get('tab');
  const defaultTab = canVerify ? 'verify' : canManage ? 'registry' : 'notifications';
  const validTabs = [
    ...(canVerify ? ['verify'] : []),
    ...(canManage ? ['registry'] : []),
    ...(canViewEmailLogs ? ['notifications'] : []),
  ];
  const initialTab = validTabs.includes(requestedTab) ? requestedTab : defaultTab;

  const [activeTab, setActiveTabState] = useState(initialTab);
  const setActiveTab = useCallback(
    (tab) => {
      setActiveTabState(tab);
      setSearchParams(tab === defaultTab ? {} : { tab }, { replace: true });
    },
    [defaultTab, setSearchParams],
  );
  const [feedback, setFeedback] = useState({ type: '', text: '' });

  // Exit email notification logs state (Admin view)
  const [notifications, setNotifications] = useState([]);
  const [notificationSummary, setNotificationSummary] = useState({
    total: 0,
    sent: 0,
    pending: 0,
    processing: 0,
    skipped: 0,
    failed: 0,
  });
  const [notificationStatusFilter, setNotificationStatusFilter] = useState('');
  const [notificationSearch, setNotificationSearch] = useState('');
  const [loadingNotifications, setLoadingNotifications] = useState(false);
  const [retryingNotificationId, setRetryingNotificationId] = useState(null);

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
  const [selectedStudent, setSelectedStudent] = useState(null);
  const [searchingOwners, setSearchingOwners] = useState(false);
  const [ownerLookupError, setOwnerLookupError] = useState('');
  const [ownerLookupSearched, setOwnerLookupSearched] = useState(false);
  const [showOwnerSuggestions, setShowOwnerSuggestions] = useState(false);
  const [highlightedSuggestionIdx, setHighlightedSuggestionIdx] = useState(-1);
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

  const fetchNotifications = useCallback(
    async (statusVal = notificationStatusFilter, searchVal = notificationSearch) => {
      if (!canViewEmailLogs) return;
      setLoadingNotifications(true);
      try {
        const params = new URLSearchParams();
        if (statusVal) params.set('status', statusVal);
        if (searchVal.trim()) params.set('search', searchVal.trim());
        const q = params.toString() ? `?${params.toString()}` : '';
        const data = await apiRequest(`/api/notifications${q}`);
        setNotifications(data.notifications || []);
        if (data.summary) {
          setNotificationSummary(data.summary);
        }
      } catch (err) {
        setFeedback({ type: 'error', text: extractError(err) });
      } finally {
        setLoadingNotifications(false);
      }
    },
    [canViewEmailLogs, notificationStatusFilter, notificationSearch],
  );

  async function handleRetryNotification(item) {
    if (retryingNotificationId !== null) return;
    setRetryingNotificationId(item.id);
    setFeedback({ type: '', text: '' });
    try {
      const data = await apiRequest(`/api/notifications/${item.id}/retry`, {
        method: 'POST',
      });
      setFeedback({ type: 'success', text: data.message });
      await fetchNotifications();
    } catch (err) {
      setFeedback({ type: 'error', text: extractError(err) });
      await fetchNotifications();
    } finally {
      setRetryingNotificationId(null);
    }
  }

  const applySelectedStudent = useCallback((student) => {
    setSelectedStudent(student || null);
    setRegForm((prev) => ({
      ...prev,
      student_id: student ? String(student.id) : '',
      owner_email: student?.email || '',
      owner_phone: student?.phone || '',
    }));
  }, []);

  const handlePickOwnerSuggestion = useCallback(
    (student) => {
      if (!student) return;
      skipNextAutoSearchRef.current = true;
      setOwnerSearch(student.student_number || student.full_name || '');
      applySelectedStudent(student);
      setOwnerLookupError('');
      setOwnerLookupSearched(false);
      setShowOwnerSuggestions(false);
      setHighlightedSuggestionIdx(-1);
    },
    [applySelectedStudent],
  );

  const ownerSuggestions = useMemo(() => {
    const q = ownerSearch.trim().toLowerCase();
    if (!q) return ownerOptions.slice(0, 8);

    const score = (item) => {
      const id = (item.student_number || '').toLowerCase();
      const name = (item.full_name || '').toLowerCase();
      if (id === q) return 0;
      if (id.startsWith(q)) return 1;
      if (id.includes(q)) return 2;
      if (name.startsWith(q)) return 3;
      return 4;
    };

    return [...ownerOptions]
      .sort((a, b) => {
        const diff = score(a) - score(b);
        if (diff !== 0) return diff;
        return (a.student_number || '').localeCompare(b.student_number || '');
      })
      .slice(0, 8);
  }, [ownerOptions, ownerSearch]);

  const fetchOwnerOptions = useCallback(
    async (queryText, { autoSelect = false } = {}) => {
      const trimmed = queryText.trim();
      setSearchingOwners(true);
      setOwnerLookupError('');

      try {
        const params = new URLSearchParams({ per_page: '20' });
        if (trimmed) {
          params.set('search', trimmed);
        }
        const data = await apiRequest(`/api/students?${params.toString()}`);
        const list = data.students || [];
        setOwnerOptions(list);
        setOwnerLookupSearched(Boolean(trimmed));

        if (autoSelect && trimmed) {
          const exactMatch = list.find(
            (item) => (item.student_number || '').trim().toLowerCase() === trimmed.toLowerCase(),
          );
          const autoTarget = exactMatch || (list.length === 1 ? list[0] : null);
          if (autoTarget) {
            applySelectedStudent(autoTarget);
          }
        }
        return list;
      } catch (err) {
        setOwnerLookupError(extractError(err));
        return [];
      } finally {
        setSearchingOwners(false);
      }
    },
    [applySelectedStudent],
  );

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
    if (!showRegisterForm || !canManage) return undefined;
    if (skipNextAutoSearchRef.current) {
      skipNextAutoSearchRef.current = false;
      return undefined;
    }

    let active = true;
    const trimmed = ownerSearch.trim();
    const delay = trimmed ? 200 : 0;

    const timerId = window.setTimeout(async () => {
      if (!active) return;
      await fetchOwnerOptions(trimmed, { autoSelect: Boolean(trimmed) });
    }, delay);

    return () => {
      active = false;
      window.clearTimeout(timerId);
    };
  }, [showRegisterForm, canManage, ownerSearch, fetchOwnerOptions]);

  useEffect(() => {
    if (activeTab !== 'notifications' || !canViewEmailLogs) return undefined;
    let active = true;

    async function loadLogs() {
      const params = new URLSearchParams();
      if (notificationStatusFilter) params.set('status', notificationStatusFilter);
      if (notificationSearch.trim()) params.set('search', notificationSearch.trim());
      const q = params.toString() ? `?${params.toString()}` : '';
      try {
        const data = await apiRequest(`/api/notifications${q}`);
        if (!active) return;
        setNotifications(data.notifications || []);
        if (data.summary) {
          setNotificationSummary(data.summary);
        }
      } catch (err) {
        if (!active) return;
        setFeedback({ type: 'error', text: extractError(err) });
      }
    }

    loadLogs();
    return () => {
      active = false;
    };
  }, [activeTab, canViewEmailLogs, notificationStatusFilter, notificationSearch]);

  useEffect(() => {
    if (!showOwnerSuggestions) return undefined;

    function handleClickOutside(event) {
      if (ownerPickerRef.current && !ownerPickerRef.current.contains(event.target)) {
        setShowOwnerSuggestions(false);
        setHighlightedSuggestionIdx(-1);
      }
    }

    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [showOwnerSuggestions]);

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
      setOwnerSearch('');
      setSelectedStudent(null);
      setOwnerLookupError('');
      setOwnerLookupSearched(false);
      setShowOwnerSuggestions(false);
      setHighlightedSuggestionIdx(-1);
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
          {canViewEmailLogs && (
            <button
              type="button"
              onClick={() => setActiveTab('notifications')}
              className={`rounded-lg px-4 py-2 text-sm font-semibold cursor-pointer transition ${
                activeTab === 'notifications'
                  ? 'bg-[#0f2942] text-white'
                  : 'text-slate-700 hover:bg-slate-100'
              }`}
            >
              Exit Email Logs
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
                maxLength={255}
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
                <div ref={ownerPickerRef} className="sm:col-span-2 space-y-2 relative">
                  <label htmlFor="reg-student-search" className="block text-xs font-semibold text-slate-600">
                    Search Student (auto-suggests &amp; fills as you type)
                  </label>
                  <div className="flex gap-2">
                    <div className="relative flex-1">
                      <input
                        id="reg-student-search"
                        type="text"
                        role="combobox"
                        aria-autocomplete="list"
                        aria-expanded={showOwnerSuggestions && ownerSuggestions.length > 0}
                        aria-controls="reg-student-suggestions"
                        autoComplete="off"
                        maxLength={120}
                        value={ownerSearch}
                        onFocus={() => setShowOwnerSuggestions(true)}
                        onChange={(e) => {
                          setOwnerSearch(e.target.value);
                          setShowOwnerSuggestions(true);
                          setHighlightedSuggestionIdx(-1);
                        }}
                        onKeyDown={async (e) => {
                          if (e.key === 'ArrowDown') {
                            e.preventDefault();
                            setShowOwnerSuggestions(true);
                            if (ownerSuggestions.length > 0) {
                              setHighlightedSuggestionIdx((prev) =>
                                Math.min(prev + 1, ownerSuggestions.length - 1),
                              );
                            }
                          } else if (e.key === 'ArrowUp') {
                            e.preventDefault();
                            if (ownerSuggestions.length > 0) {
                              setHighlightedSuggestionIdx((prev) => Math.max(prev - 1, 0));
                            }
                          } else if (e.key === 'Escape') {
                            setShowOwnerSuggestions(false);
                            setHighlightedSuggestionIdx(-1);
                          } else if (e.key === 'Enter') {
                            e.preventDefault();
                            if (
                              showOwnerSuggestions &&
                              highlightedSuggestionIdx >= 0 &&
                              ownerSuggestions[highlightedSuggestionIdx]
                            ) {
                              handlePickOwnerSuggestion(ownerSuggestions[highlightedSuggestionIdx]);
                              return;
                            }
                            const list = await fetchOwnerOptions(ownerSearch, { autoSelect: true });
                            const trimmed = ownerSearch.trim().toLowerCase();
                            const exact = list.find(
                              (item) => (item.student_number || '').trim().toLowerCase() === trimmed,
                            );
                            if (exact) {
                              handlePickOwnerSuggestion(exact);
                            } else if (list.length === 1) {
                              handlePickOwnerSuggestion(list[0]);
                            } else {
                              setShowOwnerSuggestions(true);
                            }
                          }
                        }}
                        placeholder="Type student ID (e.g. WU/1003/16) or full name..."
                        className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-[#0f2942] focus:outline-none focus:ring-2 focus:ring-[#0f2942]/15"
                      />

                      {showOwnerSuggestions &&
                        ownerSearch.trim().length > 0 &&
                        !searchingOwners &&
                        ownerSuggestions.length > 0 && (
                          <ul
                            id="reg-student-suggestions"
                            role="listbox"
                            aria-label="Matching student IDs"
                            className="absolute left-0 right-0 top-full mt-1 z-30 max-h-64 overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-lg divide-y divide-slate-100"
                          >
                            {ownerSuggestions.map((item, idx) => {
                              const isHighlighted = idx === highlightedSuggestionIdx;
                              const isSelected = selectedStudent?.id === item.id;
                              return (
                                <li
                                  key={item.id}
                                  role="option"
                                  aria-selected={isHighlighted || isSelected}
                                  onMouseDown={(e) => e.preventDefault()}
                                  onMouseEnter={() => setHighlightedSuggestionIdx(idx)}
                                  onClick={() => handlePickOwnerSuggestion(item)}
                                  className={`px-3.5 py-2.5 flex items-center justify-between gap-3 cursor-pointer text-xs transition ${
                                    isHighlighted
                                      ? 'bg-slate-100'
                                      : isSelected
                                        ? 'bg-emerald-50/70'
                                        : 'hover:bg-slate-50'
                                  }`}
                                >
                                  <div className="min-w-0">
                                    <p className="flex flex-wrap items-center gap-2">
                                      <span className="font-mono font-bold text-[#0f2942]">
                                        {item.student_number}
                                      </span>
                                      <span className="font-medium text-slate-900 truncate">
                                        {item.full_name}
                                      </span>
                                    </p>
                                    <p className="text-[11px] text-slate-500 truncate">
                                      {[item.department, item.email || 'No email on file']
                                        .filter(Boolean)
                                        .join(' · ')}
                                    </p>
                                  </div>
                                  <span className="shrink-0 text-[11px] font-semibold text-slate-400">
                                    {isSelected ? 'Selected' : 'Use'}
                                  </span>
                                </li>
                              );
                            })}
                          </ul>
                        )}
                    </div>

                    <button
                      type="button"
                      disabled={searchingOwners}
                      onClick={() => {
                        setShowOwnerSuggestions(true);
                        fetchOwnerOptions(ownerSearch, { autoSelect: true });
                      }}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-60 px-3.5 py-2 text-xs font-semibold text-slate-700 cursor-pointer whitespace-nowrap"
                    >
                      {searchingOwners && <ButtonSpinner className="h-3 w-3 text-[#0f2942]" />}
                      {searchingOwners ? 'Finding…' : 'Find'}
                    </button>
                    {ownerSearch && (
                      <button
                        type="button"
                        onClick={() => {
                          setOwnerSearch('');
                          setOwnerLookupError('');
                          setOwnerLookupSearched(false);
                          setShowOwnerSuggestions(false);
                          setHighlightedSuggestionIdx(-1);
                        }}
                        className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-500 hover:bg-slate-50 hover:text-slate-800 cursor-pointer"
                      >
                        Clear
                      </button>
                    )}
                  </div>

                  {ownerLookupError && (
                    <p className="text-xs text-rose-700">{ownerLookupError}</p>
                  )}

                  {!searchingOwners && !ownerLookupError && ownerLookupSearched && ownerOptions.length === 0 && (
                    <p className="text-xs text-amber-800">
                      No student found matching &ldquo;{ownerSearch.trim()}&rdquo;. Check the university ID or name.
                    </p>
                  )}
                </div>

                <div className="sm:col-span-2">
                  <label htmlFor="reg-student-select" className="block text-xs font-semibold text-slate-600 mb-1">
                    Select Student Owner *
                  </label>
                  <select
                    id="reg-student-select"
                    required
                    value={regForm.student_id}
                    onChange={(e) => {
                      const nextId = e.target.value;
                      const match =
                        ownerOptions.find((item) => String(item.id) === nextId) ||
                        (selectedStudent && String(selectedStudent.id) === nextId
                          ? selectedStudent
                          : null);
                      applySelectedStudent(match);
                    }}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                  >
                    <option value="">
                      {searchingOwners
                        ? 'Searching students…'
                        : ownerOptions.length === 0
                          ? 'No matching students'
                          : 'Choose a student...'}
                    </option>
                    {selectedStudent &&
                      !ownerOptions.some((item) => item.id === selectedStudent.id) && (
                        <option value={selectedStudent.id}>
                          {selectedStudent.full_name} ({selectedStudent.student_number}) —{' '}
                          {selectedStudent.email || 'No email on file'}
                        </option>
                      )}
                    {ownerOptions.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.full_name} ({item.student_number}) — {item.email || 'No email on file'}
                      </option>
                    ))}
                  </select>
                </div>

                {selectedStudent && (
                  <div className="sm:col-span-2 rounded-xl border border-emerald-200 bg-emerald-50/60 p-3.5 flex flex-col sm:flex-row gap-4 items-start sm:items-center">
                    <ProtectedPhoto
                      key={selectedStudent.id}
                      path={selectedStudent.photo_url}
                      alt={selectedStudent.full_name}
                      className="h-20 w-16 rounded-lg object-cover border border-slate-200 bg-white shrink-0"
                    />
                    <div className="flex-1 min-w-0 space-y-1 text-xs">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-sm font-bold text-slate-900">
                          {selectedStudent.full_name}
                        </p>
                        <span className="rounded-md bg-white border border-slate-200 px-2 py-0.5 font-mono font-semibold text-slate-700">
                          {selectedStudent.student_number}
                        </span>
                        {selectedStudent.status_definition?.name && (
                          <span
                            className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${
                              selectedStudent.status_definition.allows_campus_entry
                                ? 'bg-emerald-100 text-emerald-800 border-emerald-300'
                                : 'bg-rose-100 text-rose-800 border-rose-300'
                            }`}
                          >
                            {selectedStudent.status_definition.name}
                          </span>
                        )}
                      </div>
                      <p className="text-slate-600">
                        {[
                          selectedStudent.department,
                          selectedStudent.faculty_college,
                          selectedStudent.program,
                          selectedStudent.year_batch,
                        ]
                          .filter(Boolean)
                          .join(' · ') || 'Department / program not listed'}
                      </p>
                      <p className="text-slate-500">
                        Email: <strong className="text-slate-700">{selectedStudent.email || 'None on file'}</strong> · Phone:{' '}
                        <strong className="text-slate-700">{selectedStudent.phone || 'None on file'}</strong>
                      </p>
                    </div>
                  </div>
                )}

                <div>
                  <label htmlFor="reg-owner-email" className="block text-xs font-semibold text-slate-600 mb-1">
                    Owner Email (for exit alerts) *
                  </label>
                  <input
                    id="reg-owner-email"
                    type="email"
                    required
                    maxLength={255}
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
                    maxLength={25}
                    pattern="\+?[0-9][0-9\s\-\(\)]{6,19}"
                    title="Enter a valid phone number (7–20 digits, e.g. +251911223344 or 0911223344)."
                    placeholder="e.g. +251911223344"
                    value={regForm.owner_phone}
                    onChange={(e) => setRegForm({ ...regForm, owner_phone: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>

                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={120}
                  pattern="[A-Za-z0-9][A-Za-z0-9\-_\/\. ]{1,119}"
                  title="Serial number may only contain letters, numbers, spaces, dashes, underscores, slashes, and dots."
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
                  minLength={2}
                  maxLength={120}
                  placeholder="Brand (e.g. Lenovo)"
                  value={regForm.brand}
                  onChange={(e) => setRegForm({ ...regForm, brand: e.target.value })}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />

                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={120}
                  placeholder="Model (e.g. ThinkPad E14)"
                  value={regForm.model}
                  onChange={(e) => setRegForm({ ...regForm, model: e.target.value })}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />

                <input
                  type="text"
                  maxLength={1000}
                  placeholder="Notes (optional)"
                  value={regForm.notes}
                  onChange={(e) => setRegForm({ ...regForm, notes: e.target.value })}
                  className="sm:col-span-2 rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setShowRegisterForm(false);
                    setOwnerSearch('');
                    setSelectedStudent(null);
                    setOwnerLookupError('');
                    setOwnerLookupSearched(false);
                    setShowOwnerSuggestions(false);
                    setHighlightedSuggestionIdx(-1);
                  }}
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
                maxLength={120}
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
                  minLength={2}
                  maxLength={120}
                  placeholder="e.g. Dell, HP, Lenovo"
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
                  minLength={2}
                  maxLength={120}
                  placeholder="e.g. Latitude 5420"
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
                  maxLength={255}
                  placeholder="e.g. owner@wollo.edu.et"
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
                  maxLength={25}
                  pattern="\+?[0-9][0-9\s\-\(\)]{6,19}"
                  title="Enter a valid phone number (7–20 digits, e.g. +251911223344 or 0911223344)."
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
                  maxLength={1000}
                  placeholder="Optional notes about this computer"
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

      {activeTab === 'notifications' && canViewEmailLogs && (
        <div className="space-y-4">
          <div className="grid gap-3 grid-cols-2 sm:grid-cols-5">
            {[
              { key: 'total', label: 'Total', cls: 'text-slate-900' },
              { key: 'sent', label: 'Sent', cls: 'text-emerald-700' },
              { key: 'pending', label: 'Pending', cls: 'text-amber-700' },
              { key: 'skipped', label: 'Skipped', cls: 'text-slate-600' },
              { key: 'failed', label: 'Failed', cls: 'text-rose-700' },
            ].map((card) => (
              <div
                key={card.key}
                className="rounded-xl bg-white border border-slate-200 p-4 shadow-xs"
              >
                <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  {card.label}
                </p>
                <p className={`mt-1 text-2xl font-bold ${card.cls}`}>
                  {notificationSummary[card.key] ?? 0}
                </p>
              </div>
            ))}
          </div>

          <div className="rounded-xl bg-white border border-slate-200 shadow-xs overflow-hidden">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                fetchNotifications(notificationStatusFilter, notificationSearch);
              }}
              className="p-4 border-b border-slate-200 flex flex-wrap gap-2 items-center"
            >
              <input
                type="text"
                maxLength={120}
                value={notificationSearch}
                onChange={(e) => setNotificationSearch(e.target.value)}
                placeholder="Search by email, subject, serial, or code..."
                className="flex-1 min-w-56 rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
              <select
                aria-label="Filter email notifications by status"
                value={notificationStatusFilter}
                onChange={(e) => setNotificationStatusFilter(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                <option value="">All Statuses</option>
                <option value="sent">Sent</option>
                <option value="pending">Pending</option>
                <option value="processing">Processing</option>
                <option value="skipped">Skipped</option>
                <option value="failed">Failed</option>
              </select>
              <button
                type="button"
                disabled={loadingNotifications}
                onClick={() => fetchNotifications(notificationStatusFilter, notificationSearch)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#0f2942] hover:bg-[#173a5c] disabled:opacity-60 px-4 py-2 text-sm font-semibold text-white cursor-pointer"
              >
                {loadingNotifications && <ButtonSpinner className="h-3.5 w-3.5 text-white" />}
                {loadingNotifications ? 'Loading…' : 'Refresh'}
              </button>
            </form>

            {loadingNotifications && notifications.length === 0 ? (
              <TableSkeletonRows rows={5} columns={5} />
            ) : notifications.length === 0 ? (
              <div className="p-6 text-sm text-slate-500">
                No exit email notifications match the current filter.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-slate-500 uppercase border-b border-slate-200">
                    <tr>
                      <th className="px-4 py-3">Recipient &amp; Subject</th>
                      <th className="px-4 py-3">Computer</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-4 py-3">Attempts / Time</th>
                      <th className="px-4 py-3 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {notifications.map((item) => (
                      <tr key={item.id} className="hover:bg-slate-50 align-top">
                        <td className="px-4 py-3">
                          <p className="font-semibold text-slate-900">{item.recipient_email}</p>
                          <p className="text-[11px] text-slate-500 mt-0.5">{item.subject}</p>
                          {item.error_message && (
                            <p className="text-[11px] text-rose-700 mt-1">{item.error_message}</p>
                          )}
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <p className="font-mono font-semibold text-slate-900">
                            {item.computer?.registration_code || '—'}
                          </p>
                          <p className="text-[11px] text-slate-500 font-mono">
                            {item.computer?.serial_number || '—'}
                          </p>
                          {item.checkpoint_name && (
                            <p className="text-[11px] text-slate-400">{item.checkpoint_name}</p>
                          )}
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <span
                            className={`inline-block rounded-full border px-2.5 py-0.5 text-[11px] font-semibold capitalize ${notificationStatusBadge(item.status)}`}
                          >
                            {item.status}
                          </span>
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap text-slate-600">
                          <p>{item.attempts} attempt(s)</p>
                          <p className="text-[11px] text-slate-400">
                            {formatDateTime(item.sent_at || item.last_attempted_at || item.created_at)}
                          </p>
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          {item.status === 'failed' ? (
                            <button
                              type="button"
                              disabled={retryingNotificationId === item.id}
                              onClick={() => handleRetryNotification(item)}
                              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-60 px-3 py-1.5 text-xs font-semibold text-[#0f2942] cursor-pointer"
                            >
                              {retryingNotificationId === item.id && (
                                <ButtonSpinner className="h-3 w-3 text-[#0f2942]" />
                              )}
                              {retryingNotificationId === item.id ? 'Retrying…' : 'Retry'}
                            </button>
                          ) : (
                            <span className="text-[11px] text-slate-400">—</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
