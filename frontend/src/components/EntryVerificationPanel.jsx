import { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import { checkpointRequest } from '../lib/checkpointApi';
import ProtectedPhoto from './ProtectedPhoto';

const CameraBarcodeScanner = lazy(() => import('./CameraBarcodeScanner'));

const AUTO_RESET_SECONDS = 5;

function formatShortTime(isoString) {
  if (!isoString) return '—';
  return new Date(isoString).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatDate(isoString) {
  if (!isoString) return 'Not synced';
  return new Date(isoString).toLocaleDateString([], {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export default function EntryVerificationPanel({
  checkpoint,
  onCheckpointInvalid,
  onOfflineError,
}) {
  const inputRef = useRef(null);

  const [method, setMethod] = useState('barcode'); // 'barcode' | 'manual_search'
  const [query, setQuery] = useState('');
  const [lookingUp, setLookingUp] = useState(false);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [submittingDecision, setSubmittingDecision] = useState(false);

  const [lookupResult, setLookupResult] = useState(null);
  const [decisionNote, setDecisionNote] = useState('');
  const [confirmedDecision, setConfirmedDecision] = useState(null);
  const [resetSecondsLeft, setResetSecondsLeft] = useState(0);
  const [recentList, setRecentList] = useState([]);
  const [actionError, setActionError] = useState('');

  const checkpointId = checkpoint?.id;

  const focusScannerInput = useCallback(() => {
    window.setTimeout(() => {
      inputRef.current?.focus();
    }, 30);
  }, []);

  const fetchRecent = useCallback(async () => {
    if (!checkpointId) return;
    try {
      const data = await checkpointRequest(
        `/api/checkpoint/student-verifications/recent?checkpoint_id=${encodeURIComponent(checkpointId)}`,
      );
      setRecentList(data.verifications || []);
    } catch {
      // Keep quiet on transient recent list refresh failure.
    }
  }, [checkpointId]);

  useEffect(() => {
    if (!checkpointId) {
      return;
    }

    let active = true;

    async function loadInitialRecent() {
      setLookupResult(null);
      setConfirmedDecision(null);
      setCameraOpen(false);
      setDecisionNote('');
      setQuery('');
      setActionError('');
      setResetSecondsLeft(0);

      try {
        const data = await checkpointRequest(
          `/api/checkpoint/student-verifications/recent?checkpoint_id=${encodeURIComponent(checkpointId)}`,
        );
        if (!active) return;
        setRecentList(data.verifications || []);
      } catch (err) {
        if (!active) return;
        if (err.status === 422 && err.data?.errors?.checkpoint_id) {
          onCheckpointInvalid?.(err.data.errors.checkpoint_id[0]);
        }
      }
    }

    loadInitialRecent();
    focusScannerInput();

    return () => {
      active = false;
    };
  }, [checkpointId, focusScannerInput, onCheckpointInvalid]);

  // Countdown timer to reset screen 5 seconds after Allow / Reject decision.
  useEffect(() => {
    if (!confirmedDecision || resetSecondsLeft <= 0) {
      return;
    }

    const timerId = window.setTimeout(() => {
      if (resetSecondsLeft <= 1) {
        setConfirmedDecision(null);
        setLookupResult(null);
        setDecisionNote('');
        setQuery('');
        setResetSecondsLeft(0);
        setMethod('barcode');
        focusScannerInput();
      } else {
        setResetSecondsLeft((prev) => prev - 1);
      }
    }, 1000);

    return () => window.clearTimeout(timerId);
  }, [confirmedDecision, resetSecondsLeft, focusScannerInput]);

  function resetToReadyState() {
    setConfirmedDecision(null);
    setLookupResult(null);
    setCameraOpen(false);
    setDecisionNote('');
    setQuery('');
    setActionError('');
    setResetSecondsLeft(0);
    setMethod('barcode');
    focusScannerInput();
  }

  function switchMethod(nextMethod) {
    setMethod(nextMethod);
    setCameraOpen(false);
    setActionError('');
    setLookupResult(null);
    setConfirmedDecision(null);
    setResetSecondsLeft(0);
    setQuery('');
    focusScannerInput();
  }

  const performLookup = useCallback(
    async (rawQuery, lookupMethod) => {
      const trimmed = rawQuery.trim();
      if (!trimmed || !checkpointId) return;

      setLookingUp(true);
      setActionError('');
      setConfirmedDecision(null);
      setResetSecondsLeft(0);
      setDecisionNote('');

      try {
        const data = await checkpointRequest('/api/checkpoint/student-verifications/lookup', {
          method: 'POST',
          body: JSON.stringify({
            checkpoint_id: checkpointId,
            query: trimmed,
            method: lookupMethod,
          }),
        });
        setLookupResult(data);
      } catch (err) {
        if (err.isNetworkError) {
          onOfflineError?.(err.message);
          setActionError(err.message);
        } else if (err.status === 422 && err.data?.errors?.checkpoint_id) {
          onCheckpointInvalid?.(err.data.errors.checkpoint_id[0]);
        } else {
          setActionError(err.message || 'Unable to look up student record.');
        }
      } finally {
        setLookingUp(false);
      }
    },
    [checkpointId, onCheckpointInvalid, onOfflineError],
  );

  async function handleLookup(event) {
    event.preventDefault();
    await performLookup(query, method);
  }

  const handleCameraDetected = useCallback(
    async (scannedText) => {
      setCameraOpen(false);
      setMethod('barcode');
      setQuery(scannedText);
      await performLookup(scannedText, 'barcode');
    },
    [performLookup],
  );

  async function handleDecision(decision) {
    if (!lookupResult || submittingDecision || !checkpointId) return;

    setSubmittingDecision(true);
    setActionError('');

    try {
      const data = await checkpointRequest('/api/checkpoint/student-verifications', {
        method: 'POST',
        body: JSON.stringify({
          checkpoint_id: checkpointId,
          scanned_value: lookupResult.scanned_value,
          extracted_student_number: lookupResult.extracted_student_number,
          student_id: lookupResult.student?.id ?? null,
          method: lookupResult.method,
          decision,
          reason: decisionNote.trim() || null,
        }),
      });

      setConfirmedDecision(data.verification);
      setLookupResult(null);
      setDecisionNote('');
      setQuery('');
      setResetSecondsLeft(AUTO_RESET_SECONDS);
      await fetchRecent();
    } catch (err) {
      if (err.isNetworkError) {
        onOfflineError?.(err.message);
        setActionError(err.message);
      } else if (err.status === 422 && err.data?.errors?.checkpoint_id) {
        onCheckpointInvalid?.(err.data.errors.checkpoint_id[0]);
      } else {
        setActionError(err.message || 'Failed to record entry decision.');
      }
    } finally {
      setSubmittingDecision(false);
    }
  }

  if (!checkpointId) {
    return (
      <div className="rounded-xl border border-amber-200 bg-amber-50 p-6 text-sm text-amber-900">
        Please select an active checkpoint before verifying students.
      </div>
    );
  }

  let statusBanner = null;
  if (lookupResult) {
    if (!lookupResult.found) {
      statusBanner = {
        box: 'bg-rose-50 border-rose-200 text-rose-900',
        title: 'STUDENT RECORD NOT FOUND',
      };
    } else if (!lookupResult.is_eligible) {
      statusBanner = {
        box: 'bg-rose-50 border-rose-200 text-rose-900',
        title: `ENTRY RESTRICTED — ${lookupResult.student?.academic_status_name?.toUpperCase()}`,
      };
    } else if (!lookupResult.has_photo) {
      statusBanner = {
        box: 'bg-amber-50 border-amber-200 text-amber-900',
        title: 'ELIGIBLE — OFFICIAL PHOTO UNAVAILABLE',
      };
    } else {
      statusBanner = {
        box: 'bg-emerald-50 border-emerald-200 text-emerald-900',
        title: 'ELIGIBLE FOR ENTRY',
      };
    }
  }

  return (
    <div className="space-y-6">
      <section className="rounded-xl bg-white p-5 border border-slate-200 shadow-xs space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label
            htmlFor="student-scan-input"
            className="text-[11px] font-semibold uppercase tracking-wide text-slate-500"
          >
            {method === 'barcode'
              ? 'Scan student ID barcode'
              : 'Manual student search by university ID number'}
          </label>

          <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5 text-xs">
            <button
              type="button"
              onClick={() => switchMethod('barcode')}
              className={`rounded-md px-3 py-1 font-semibold cursor-pointer transition ${
                method === 'barcode'
                  ? 'bg-[#0f2942] text-white'
                  : 'text-slate-700 hover:text-slate-900'
              }`}
            >
              Barcode Scan
            </button>
            <button
              type="button"
              onClick={() => switchMethod('manual_search')}
              className={`rounded-md px-3 py-1 font-semibold cursor-pointer transition ${
                method === 'manual_search'
                  ? 'bg-[#0f2942] text-white'
                  : 'text-slate-700 hover:text-slate-900'
              }`}
            >
              Manual ID Search
            </button>
          </div>
        </div>

        <form onSubmit={handleLookup} className="flex flex-col sm:flex-row gap-3">
          <input
            ref={inputRef}
            id="student-scan-input"
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={
              method === 'barcode'
                ? 'Focus here and scan student ID card barcode...'
                : 'Enter student university ID (e.g. WU/1001/15)...'
            }
            autoComplete="off"
            className="flex-1 rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm focus:border-[#0f2942] focus:outline-none focus:ring-2 focus:ring-[#0f2942]/15"
          />
          <button
            type="submit"
            disabled={lookingUp || !query.trim()}
            className="rounded-lg bg-[#0f2942] hover:bg-[#173a5c] disabled:opacity-60 px-6 py-2.5 text-sm font-semibold text-white cursor-pointer"
          >
            {lookingUp ? 'Checking...' : method === 'barcode' ? 'Verify' : 'Search'}
          </button>
          {method === 'barcode' && (
            <button
              type="button"
              onClick={() => setCameraOpen((prev) => !prev)}
              className="rounded-lg border border-slate-300 bg-slate-50 hover:bg-slate-100 px-4 py-2.5 text-sm font-semibold text-[#0f2942] cursor-pointer whitespace-nowrap"
            >
              {cameraOpen ? 'Stop Camera' : 'Use PC Camera'}
            </button>
          )}
        </form>

        {method === 'barcode' && cameraOpen && (
          <Suspense
            fallback={
              <div className="rounded-xl border border-slate-200 bg-slate-900 px-4 py-6 text-center text-xs text-slate-200">
                Loading PC camera scanner...
              </div>
            }
          >
            <CameraBarcodeScanner
              onDetected={handleCameraDetected}
              onClose={() => {
                setCameraOpen(false);
                focusScannerInput();
              }}
            />
          </Suspense>
        )}

        {actionError && (
          <div className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2 text-sm text-rose-700">
            {actionError}
          </div>
        )}
      </section>

      <div className="grid gap-6 lg:grid-cols-3">
        <section className="lg:col-span-2 rounded-xl bg-white p-6 border border-slate-200 shadow-xs space-y-5">
          {confirmedDecision && (
            <div
              className={`rounded-xl border p-6 space-y-4 ${
                confirmedDecision.result === 'entry_allowed'
                  ? 'bg-emerald-50 border-emerald-300 text-emerald-950'
                  : 'bg-rose-50 border-rose-300 text-rose-950'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-xl font-bold">
                  {confirmedDecision.result === 'entry_allowed'
                    ? 'ENTRY ALLOWED — RECORDED'
                    : 'ENTRY REJECTED — RECORDED'}
                </h2>
                <span className="rounded-full bg-white/80 px-3 py-1 text-xs font-semibold">
                  Resetting in {resetSecondsLeft}s
                </span>
              </div>

              <div className="text-sm space-y-1">
                <p>
                  <strong>Student:</strong>{' '}
                  {confirmedDecision.student_name
                    ? `${confirmedDecision.student_name} (${confirmedDecision.student_number})`
                    : confirmedDecision.scanned_value}
                </p>
                <p>
                  <strong>Checkpoint:</strong> {confirmedDecision.checkpoint?.name} (
                  {confirmedDecision.checkpoint?.code}) · <strong>Method:</strong>{' '}
                  {confirmedDecision.method === 'manual_search' ? 'Manual ID Search' : 'Barcode Scan'}
                </p>
                {confirmedDecision.reason && (
                  <p>
                    <strong>Note:</strong> {confirmedDecision.reason}
                  </p>
                )}
              </div>

              <button
                type="button"
                onClick={resetToReadyState}
                className="rounded-lg bg-[#0f2942] hover:bg-[#173a5c] px-4 py-2 text-xs font-semibold text-white cursor-pointer"
              >
                Ready for Next Student Now
              </button>
            </div>
          )}

          {!confirmedDecision && !lookupResult && (
            <div className="py-10 text-center space-y-2">
              <p className="text-base font-semibold text-slate-800">
                Ready for student entry verification at {checkpoint.name}
              </p>
              <p className="text-sm text-slate-500">
                Scan the student&apos;s university ID barcode above, or switch to{' '}
                <strong>Manual ID Search</strong> if the barcode cannot be read.
              </p>
            </div>
          )}

          {!confirmedDecision && lookupResult && (
            <div className="space-y-5">
              {statusBanner && (
                <div className={`rounded-lg border px-4 py-3 text-base font-bold ${statusBanner.box}`}>
                  {statusBanner.title}
                </div>
              )}

              {lookupResult.warning && (
                <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs font-medium text-amber-900">
                  {lookupResult.warning}
                </div>
              )}

              {lookupResult.found && lookupResult.student ? (
                <div className="flex flex-col sm:flex-row gap-6 items-start">
                  <ProtectedPhoto
                    key={lookupResult.student.id}
                    path={lookupResult.student.photo_url}
                    alt={lookupResult.student.full_name}
                    publicCheckpoint
                    className="h-48 w-36 rounded-xl object-cover border border-slate-200 shrink-0"
                  />

                  <dl className="grid grid-cols-3 gap-x-4 gap-y-2.5 text-sm flex-1 w-full">
                    <dt className="text-slate-500">Full name</dt>
                    <dd className="col-span-2 font-semibold text-slate-900">
                      {lookupResult.student.full_name}
                    </dd>

                    <dt className="text-slate-500">University ID</dt>
                    <dd className="col-span-2 font-mono font-medium text-slate-900">
                      {lookupResult.student.student_number}
                    </dd>

                    <dt className="text-slate-500">Department</dt>
                    <dd className="col-span-2 text-slate-800">
                      {lookupResult.student.department || '—'}
                    </dd>

                    <dt className="text-slate-500">College</dt>
                    <dd className="col-span-2 text-slate-800">
                      {lookupResult.student.faculty_college || '—'}
                    </dd>

                    <dt className="text-slate-500">Year / Program</dt>
                    <dd className="col-span-2 text-slate-800">
                      {[lookupResult.student.program, lookupResult.student.year_batch]
                        .filter(Boolean)
                        .join(' · ') || '—'}
                    </dd>

                    <dt className="text-slate-500">Status</dt>
                    <dd className="col-span-2">
                      <span
                        className={`inline-block rounded-full border px-2.5 py-0.5 text-xs font-semibold ${
                          lookupResult.is_eligible
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                            : 'bg-rose-50 text-rose-700 border-rose-200'
                        }`}
                      >
                        {lookupResult.student.academic_status_name}
                      </span>
                    </dd>

                    <dt className="text-slate-500">Data synced</dt>
                    <dd className="col-span-2 text-slate-600">
                      {formatDate(lookupResult.student.last_synced_at)}
                    </dd>
                  </dl>
                </div>
              ) : (
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 text-sm text-slate-700 space-y-1">
                  <p>
                    <strong>Scanned / Searched ID:</strong>{' '}
                    <span className="font-mono">{lookupResult.scanned_value}</span>
                  </p>
                  <p className="text-xs text-slate-500">
                    No matching student record exists in the database. Unrecognized students cannot be allowed campus entry.
                  </p>
                </div>
              )}

              {lookupResult.found && lookupResult.has_photo && (
                <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs font-medium text-amber-900">
                  Compare the person with the official photo before confirming entry.
                </div>
              )}

              <div className="space-y-3 pt-1">
                <input
                  type="text"
                  value={decisionNote}
                  onChange={(e) => setDecisionNote(e.target.value)}
                  placeholder="Optional officer note or rejection reason..."
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />

                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    disabled={submittingDecision || !lookupResult.is_eligible}
                    onClick={() => handleDecision('allow')}
                    className="rounded-lg bg-emerald-700 hover:bg-emerald-800 disabled:opacity-40 disabled:cursor-not-allowed px-6 py-2.5 text-sm font-semibold text-white cursor-pointer"
                  >
                    Allow Entry
                  </button>

                  <button
                    type="button"
                    disabled={submittingDecision}
                    onClick={() => handleDecision('reject')}
                    className="rounded-lg bg-rose-700 hover:bg-rose-800 disabled:opacity-60 px-6 py-2.5 text-sm font-semibold text-white cursor-pointer"
                  >
                    Reject Entry
                  </button>

                  <button
                    type="button"
                    disabled={submittingDecision}
                    onClick={resetToReadyState}
                    className="ml-auto text-xs font-medium text-slate-500 hover:text-slate-800 cursor-pointer"
                  >
                    Cancel / Clear
                  </button>
                </div>

                {!lookupResult.is_eligible && (
                  <p className="text-xs font-medium text-rose-700">
                    Allow Entry is restricted by authorization rules for this record. Record Reject Entry to log the attempt.
                  </p>
                )}
              </div>
            </div>
          )}
        </section>

        <section className="rounded-xl bg-white p-5 border border-slate-200 shadow-xs space-y-3">
          <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            Recent at {checkpoint.name}
          </h2>

          {recentList.length === 0 ? (
            <p className="text-xs text-slate-500">No entries recorded at this gate yet.</p>
          ) : (
            <div className="divide-y divide-slate-200">
              {recentList.map((item) => (
                <div key={item.id} className="py-2 flex items-center justify-between gap-2 text-xs">
                  <div className="min-w-0">
                    <p className="font-mono font-semibold text-slate-900 truncate">
                      {item.student_number || item.scanned_value}
                    </p>
                    <p className="text-slate-500">
                      {formatShortTime(item.verified_at)} ·{' '}
                      {item.method === 'manual_search' ? 'Manual' : 'Barcode'}
                    </p>
                  </div>
                  <span
                    className={`shrink-0 rounded-full border px-2.5 py-0.5 font-semibold ${
                      item.result === 'entry_allowed'
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                        : 'bg-rose-50 text-rose-700 border-rose-200'
                    }`}
                  >
                    {item.result === 'entry_allowed' ? 'Allowed' : 'Rejected'}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
