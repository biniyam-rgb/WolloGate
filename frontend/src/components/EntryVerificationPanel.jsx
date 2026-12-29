import { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import { useDisplayPreferences } from '../context/displayPreferencesContext';
import { checkpointRequest } from '../lib/checkpointApi';
import { decodeBarcodeImageFile } from '../lib/decodeBarcodeImage';
import { ButtonSpinner } from './LoadingUI';
import PhoneScannerModal from './PhoneScannerModal';
import ProtectedPhoto from './ProtectedPhoto';

const CameraBarcodeScanner = lazy(() => import('./CameraBarcodeScanner'));

const AUTO_RESET_SECONDS = 5;
const LATE_REASON_CHIPS = [
  'Transport delay',
  'Library / Study',
  'Medical',
  'Permission slip',
  'Other',
];
const SCAN_MAX_GAP_MS = 60;
const SCAN_AUTO_SUBMIT_GAP_MS = 45;
const SCAN_MIN_LENGTH = 3;
const SCAN_IDLE_MS = 160;
const MANUAL_BLOCK_MESSAGE =
  'Manual typing and pasting are disabled in Barcode Scan. Use a barcode scanner, Upload Barcode, Use PC Camera, or switch to Manual ID Search.';
const MODIFIER_KEYS = new Set(['Shift', 'Control', 'Alt', 'Meta', 'CapsLock', 'Dead']);

function normalizeManualStudentId(raw) {
  const cleaned = String(raw || '').trim().replace(/\s+/g, ' ');
  if (!cleaned) return '';

  // Keep non-WU full IDs (e.g. ABC/1003/16) as typed if ever imported later.
  if (/^[A-Za-z]+\//.test(cleaned) && !/^wu\//i.test(cleaned)) {
    return cleaned.replace(/\s+/g, '').toUpperCase();
  }

  // Allow pasting a full WU ID without creating WU/WU/...
  const withoutPrefix = cleaned.replace(/^wu[\s/-]+/i, '').trim();

  // Separated ID and 2-digit batch (e.g. "1003 16", "1003/16", "1003-16", "850 15", "12345 16")
  const separatedMatch = withoutPrefix.match(/^(\d+)[\s/-]+(\d{2})$/);
  if (separatedMatch) {
    return `WU/${separatedMatch[1]}/${separatedMatch[2]}`;
  }

  // Continuous digits (e.g. "100316" -> "WU/1003/16", "85015" -> "WU/850/15", "1234516" -> "WU/12345/16")
  if (/^\d{5,}$/.test(withoutPrefix)) {
    return `WU/${withoutPrefix.slice(0, -2)}/${withoutPrefix.slice(-2)}`;
  }

  if (/^wu\//i.test(cleaned)) {
    return cleaned.replace(/\s+/g, '').toUpperCase();
  }

  return '';
}

export default function EntryVerificationPanel({
  checkpoint,
  initialCurfew = null,
  onCheckpointInvalid,
  onOfflineError,
}) {
  const { formatDate, formatTime: formatShortTime } = useDisplayPreferences();
  const inputRef = useRef(null);
  const fileInputRef = useRef(null);
  const lookingUpRef = useRef(false);
  const scanBufferRef = useRef('');
  const scanTimestampsRef = useRef([]);
  const scanTimerRef = useRef(null);

  const [method, setMethod] = useState('barcode'); // 'barcode' | 'manual_search'
  const [query, setQuery] = useState('');
  const [lookingUp, setLookingUp] = useState(false);
  const [uploadingBarcode, setUploadingBarcode] = useState(false);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [submittingDecision, setSubmittingDecision] = useState(false);

  const [lookupResult, setLookupResult] = useState(null);
  const [lateReason, setLateReason] = useState('');
  const [decisionNote, setDecisionNote] = useState('');
  const [confirmedDecision, setConfirmedDecision] = useState(null);
  const [resetSecondsLeft, setResetSecondsLeft] = useState(0);
  const [recentList, setRecentList] = useState([]);
  const [actionError, setActionError] = useState('');
  const [scanBlockedHint, setScanBlockedHint] = useState('');

  const resetScanBuffer = useCallback(() => {
    scanBufferRef.current = '';
    scanTimestampsRef.current = [];
    if (scanTimerRef.current) {
      window.clearTimeout(scanTimerRef.current);
      scanTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      if (scanTimerRef.current) {
        window.clearTimeout(scanTimerRef.current);
        scanTimerRef.current = null;
      }
    };
  }, []);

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
    resetScanBuffer();
    setScanBlockedHint('');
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
    resetScanBuffer();
    setScanBlockedHint('');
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
      if (!trimmed || !checkpointId || lookingUpRef.current) return;

      lookingUpRef.current = true;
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
        lookingUpRef.current = false;
        setLookingUp(false);
      }
    },
    [checkpointId, onCheckpointInvalid, onOfflineError],
  );

  async function handleLookup(event) {
    event.preventDefault();
    if (method === 'manual_search') {
      const normalized = normalizeManualStudentId(query);
      if (!normalized) {
        setActionError('Enter the student ID number and 2-digit batch (for example: 1003 16 or 100316).');
        return;
      }
      await performLookup(normalized, 'manual_search');
      return;
    }
    await performLookup(query, method);
  }

  const handleCameraDetected = useCallback(
    async (scannedText) => {
      resetScanBuffer();
      setScanBlockedHint('');
      setCameraOpen(false);
      setMethod('barcode');
      setQuery(scannedText);
      await performLookup(scannedText, 'barcode');
    },
    [performLookup, resetScanBuffer],
  );

  async function handleBarcodeFileChange(event) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || uploadingBarcode || lookingUpRef.current) return;

    resetScanBuffer();
    setScanBlockedHint('');
    setCameraOpen(false);
    setActionError('');
    setUploadingBarcode(true);

    try {
      const decodedText = await decodeBarcodeImageFile(file);
      setMethod('barcode');
      setQuery(decodedText);
      await performLookup(decodedText, 'barcode');
    } catch (err) {
      setActionError(err.message || 'Unable to decode barcode from image.');
    } finally {
      setUploadingBarcode(false);
    }
  }

  function maxGapMs(timestamps) {
    let maxGap = 0;
    for (let i = 1; i < timestamps.length; i += 1) {
      const gap = timestamps[i] - timestamps[i - 1];
      if (gap > maxGap) maxGap = gap;
    }
    return maxGap;
  }

  function handleBarcodeKeyDown(event) {
    if (method !== 'barcode') return;

    if (event.ctrlKey || event.metaKey || event.altKey) {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'v') {
        event.preventDefault();
        resetScanBuffer();
        setScanBlockedHint(MANUAL_BLOCK_MESSAGE);
      }
      return;
    }

    if (MODIFIER_KEYS.has(event.key)) {
      return;
    }

    if (event.key === 'Enter' || (event.key === 'Tab' && scanBufferRef.current.length > 0)) {
      event.preventDefault();
      const buffered = scanBufferRef.current.trim();
      const timestamps = scanTimestampsRef.current;
      const gapOk = timestamps.length <= 1 || maxGapMs(timestamps) <= SCAN_MAX_GAP_MS;

      if (buffered.length >= SCAN_MIN_LENGTH && gapOk) {
        resetScanBuffer();
        setScanBlockedHint('');
        setQuery(buffered);
        performLookup(buffered, 'barcode');
        return;
      }

      if (buffered.length === 0 && query.trim()) {
        performLookup(query, 'barcode');
        return;
      }

      resetScanBuffer();
      setScanBlockedHint(MANUAL_BLOCK_MESSAGE);
      return;
    }

    if (event.key === 'Backspace' || event.key === 'Delete') {
      event.preventDefault();
      resetScanBuffer();
      setScanBlockedHint(MANUAL_BLOCK_MESSAGE);
      return;
    }

    if (event.key.length === 1) {
      event.preventDefault();
      const now = performance.now();
      const timestamps = scanTimestampsRef.current;
      const lastTime = timestamps.length > 0 ? timestamps[timestamps.length - 1] : null;

      if (lastTime !== null && now - lastTime > SCAN_MAX_GAP_MS) {
        scanBufferRef.current = '';
        scanTimestampsRef.current = [];
        setScanBlockedHint(MANUAL_BLOCK_MESSAGE);
      }

      scanBufferRef.current += event.key;
      scanTimestampsRef.current.push(now);

      if (scanTimerRef.current) {
        window.clearTimeout(scanTimerRef.current);
      }

      scanTimerRef.current = window.setTimeout(() => {
        const buffered = scanBufferRef.current.trim();
        const times = scanTimestampsRef.current;
        const fastBurst =
          buffered.length >= 4 && times.length >= 4 && maxGapMs(times) <= SCAN_AUTO_SUBMIT_GAP_MS;

        resetScanBuffer();

        if (fastBurst) {
          setScanBlockedHint('');
          setQuery(buffered);
          performLookup(buffered, 'barcode');
        } else if (buffered.length > 0) {
          setScanBlockedHint(MANUAL_BLOCK_MESSAGE);
        }
      }, SCAN_IDLE_MS);
    }
  }

  function handleBarcodePasteOrDrop(event) {
    if (method !== 'barcode') return;
    event.preventDefault();
    resetScanBuffer();
    setScanBlockedHint(MANUAL_BLOCK_MESSAGE);
  }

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
          late_reason: lateReason.trim() || null,
          reason: decisionNote.trim() || null,
        }),
      });

      setConfirmedDecision(data.verification);
      setLookupResult(null);
      setLateReason('');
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
    } else if (lookupResult.curfew_blocked) {
      statusBanner = {
        box: 'bg-rose-50 border-rose-300 text-rose-900',
        title: 'ENTRY BLOCKED — EXCEEDED MAXIMUM LATE TIME',
      };
    } else if (!lookupResult.is_eligible) {
      statusBanner = {
        box: 'bg-rose-50 border-rose-200 text-rose-900',
        title: `ENTRY RESTRICTED — ${lookupResult.student?.academic_status_name?.toUpperCase()}`,
      };
    } else if (lookupResult.curfew?.is_late) {
      statusBanner = {
        box: 'bg-amber-50 border-amber-300 text-amber-900',
        title: lookupResult.curfew.is_repeated_offender
          ? `LATE ENTRY — REPEATED OFFENSE #${lookupResult.curfew.offense_number}`
          : 'LATE ENTRY — ALLOWED WITH ADMIN ALERT',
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

  const activeCurfew = lookupResult?.curfew || initialCurfew;

  return (
    <div className="space-y-6">
      {activeCurfew?.enabled && activeCurfew?.is_late && (
        <div
          className={`rounded-xl border px-4 py-2.5 text-xs font-semibold flex flex-wrap items-center justify-between gap-2 ${
            activeCurfew.is_blocked
              ? 'border-rose-300 bg-rose-50 text-rose-800'
              : 'border-amber-300 bg-amber-50 text-amber-900'
          }`}
        >
          <span>
            {activeCurfew.is_blocked
              ? `Curfew hard-block active (${activeCurfew.minutes_late} min past ${activeCurfew.start_time}; limit is ${activeCurfew.max_late_minutes} min). Entry cannot be allowed.`
              : `Curfew active — late entries allowed (${activeCurfew.minutes_late} min past ${activeCurfew.start_time}; ${activeCurfew.minutes_remaining_before_block} min until hard block).`}
          </span>
          <span className="font-mono opacity-80">
            Cutoff: {activeCurfew.start_time} · Limit: {activeCurfew.max_late_minutes} min
          </span>
        </div>
      )}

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

          <div className="flex flex-wrap items-center gap-2">
            <PhoneScannerModal
              key={`student_entry:${checkpoint?.id || 'default'}`}
              mode="student_entry"
              label={checkpoint?.name ? `${checkpoint.name} (${checkpoint.code})` : 'Student Entry Checkpoint'}
              onScan={(scannedCode) => {
                if (!scannedCode || lookingUpRef.current) return;
                setCameraOpen(false);
                setScanBlockedHint('');
                setMethod('barcode');
                setQuery(scannedCode);
                performLookup(scannedCode, 'barcode');
              }}
            />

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
        </div>

        <form onSubmit={handleLookup} className="space-y-2">
          <div className="flex flex-col sm:flex-row gap-3">
            {method === 'manual_search' ? (
              <div className="flex-1 flex items-stretch rounded-lg border border-slate-300 bg-white overflow-hidden focus-within:border-[#0f2942] focus-within:ring-2 focus-within:ring-[#0f2942]/15">
                <span
                  aria-hidden="true"
                  className="inline-flex items-center select-none bg-slate-100 border-r border-slate-300 px-3.5 text-sm font-mono font-bold text-[#0f2942]"
                >
                  WU /
                </span>
                <input
                  ref={inputRef}
                  id="student-scan-input"
                  type="text"
                  maxLength={32}
                  value={query}
                  onChange={(e) => {
                    setActionError('');
                    setQuery(e.target.value);
                  }}
                  placeholder="Type ID & batch (e.g. 1003 16 or 100316)"
                  autoComplete="off"
                  className="flex-1 min-w-0 bg-white px-3.5 py-2.5 text-sm font-mono text-slate-900 focus:outline-none"
                />
              </div>
            ) : (
              <input
                ref={inputRef}
                id="student-scan-input"
                type="text"
                value={query}
                readOnly
                inputMode="none"
                onKeyDown={handleBarcodeKeyDown}
                onPaste={handleBarcodePasteOrDrop}
                onDrop={handleBarcodePasteOrDrop}
                placeholder="Scanner ready — scan barcode, upload image, or use camera"
                autoComplete="off"
                className="flex-1 rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm bg-slate-50 text-slate-800 cursor-default focus:border-[#0f2942] focus:outline-none focus:ring-2 focus:ring-[#0f2942]/15"
              />
            )}
            <button
              type="submit"
              disabled={lookingUp || uploadingBarcode || !query.trim()}
              className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#0f2942] hover:bg-[#173a5c] disabled:opacity-60 disabled:cursor-not-allowed px-6 py-2.5 text-sm font-semibold text-white cursor-pointer whitespace-nowrap"
            >
              {lookingUp && <ButtonSpinner className="h-3.5 w-3.5 text-white" />}
              {lookingUp ? 'Verifying…' : method === 'barcode' ? 'Verify' : 'Search'}
            </button>
            {method === 'barcode' && (
              <>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif,image/bmp,image/*"
                  onChange={handleBarcodeFileChange}
                  className="hidden"
                  aria-label="Upload barcode image"
                />
                <button
                  type="button"
                  disabled={lookingUp || uploadingBarcode}
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-60 disabled:cursor-not-allowed px-4 py-2.5 text-sm font-semibold text-[#0f2942] cursor-pointer whitespace-nowrap"
                >
                  {uploadingBarcode && <ButtonSpinner className="h-3.5 w-3.5 text-[#0f2942]" />}
                  {uploadingBarcode ? 'Reading…' : 'Upload Barcode'}
                </button>
                <button
                  type="button"
                  disabled={uploadingBarcode}
                  onClick={() => setCameraOpen((prev) => !prev)}
                  className="rounded-lg border border-slate-300 bg-slate-50 hover:bg-slate-100 disabled:opacity-60 px-4 py-2.5 text-sm font-semibold text-[#0f2942] cursor-pointer whitespace-nowrap"
                >
                  {cameraOpen ? 'Stop Camera' : 'Use PC Camera'}
                </button>
              </>
            )}
          </div>

          {method === 'manual_search' && (() => {
            const preview = normalizeManualStudentId(query);
            if (preview) {
              return (
                <p className="text-xs text-slate-600">
                  Will verify:{' '}
                  <span className="font-mono font-bold text-[#0f2942]">{preview}</span>
                </p>
              );
            }
            if (/^\d{1,4}$/.test(query.trim())) {
              return (
                <p className="text-xs text-amber-700">
                  Add the 2-digit batch number (for example: <span className="font-mono font-semibold">1003 16</span> or <span className="font-mono font-semibold">100316</span>).
                </p>
              );
            }
            return (
              <p className="text-xs text-slate-500">
                Type just the ID number and batch with or without a space (e.g. <span className="font-mono">1003 16</span>, <span className="font-mono">100316</span>, or <span className="font-mono">1003/16</span>). <span className="font-mono">WU/</span> is added automatically.
              </p>
            );
          })()}
        </form>

        {method === 'barcode' && scanBlockedHint && (
          <div
            role="status"
            aria-live="polite"
            className="rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2 text-xs font-medium text-amber-900"
          >
            {scanBlockedHint}
          </div>
        )}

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
                      {formatDate(lookupResult.student.last_synced_at, 'Not synced')}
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

              {lookupResult.found && lookupResult.curfew?.is_late && (lookupResult.is_eligible || lookupResult.curfew_blocked) && (
                <div
                  className={`rounded-lg border p-3.5 text-xs space-y-2.5 ${
                    lookupResult.curfew_blocked
                      ? 'border-rose-300 bg-rose-50 text-rose-900'
                      : 'border-amber-300 bg-amber-50 text-amber-900'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="font-bold">
                      {lookupResult.curfew.minutes_late} min past curfew ({lookupResult.curfew.start_time}) · Offense #{lookupResult.curfew.offense_number} in {lookupResult.curfew.repeat_window_days} days
                    </p>
                    {lookupResult.curfew.is_repeated_offender && (
                      <span className="rounded-full bg-rose-600 px-2.5 py-0.5 text-[10px] font-bold text-white uppercase">
                        Repeatedly Late
                      </span>
                    )}
                  </div>
                  <p>
                    Suggested action: <strong>{lookupResult.curfew.suggested_action}</strong>.{' '}
                    {lookupResult.curfew_blocked
                      ? 'Allow Entry is disabled. Record the blocked attempt to notify the Administrator.'
                      : 'Admin will be notified automatically when entry is allowed.'}
                  </p>
                  <div className="space-y-1.5">
                    <p className="font-semibold">Late reason (optional):</p>
                    <div className="flex flex-wrap gap-1.5">
                      {LATE_REASON_CHIPS.map((chip) => (
                        <button
                          key={chip}
                          type="button"
                          onClick={() => setLateReason((prev) => (prev === chip ? '' : chip))}
                          className={`rounded-full border px-2.5 py-1 text-[11px] font-semibold cursor-pointer transition ${
                            lateReason === chip
                              ? 'bg-[#0f2942] border-[#0f2942] text-white'
                              : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
                          }`}
                        >
                          {chip}
                        </button>
                      ))}
                    </div>
                  </div>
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
                    className={`rounded-lg disabled:opacity-40 disabled:cursor-not-allowed px-6 py-2.5 text-sm font-semibold text-white cursor-pointer ${
                      lookupResult.curfew?.is_late && lookupResult.is_eligible
                        ? 'bg-amber-600 hover:bg-amber-700'
                        : 'bg-emerald-700 hover:bg-emerald-800'
                    }`}
                  >
                    {lookupResult.curfew?.is_late && lookupResult.is_eligible
                      ? 'Allow Late Entry'
                      : 'Allow Entry'}
                  </button>

                  <button
                    type="button"
                    disabled={submittingDecision}
                    onClick={() => handleDecision('reject')}
                    className="rounded-lg bg-rose-700 hover:bg-rose-800 disabled:opacity-60 px-6 py-2.5 text-sm font-semibold text-white cursor-pointer"
                  >
                    {lookupResult.curfew_blocked ? 'Record Blocked Attempt' : 'Reject Entry'}
                  </button>

                  <button
                    type="button"
                    disabled={submittingDecision}
                    onClick={() => {
                      setLateReason('');
                      resetToReadyState();
                    }}
                    className="ml-auto text-xs font-medium text-slate-500 hover:text-slate-800 cursor-pointer"
                  >
                    Cancel / Clear
                  </button>
                </div>

                {!lookupResult.is_eligible && (
                  <p className="text-xs font-medium text-rose-700">
                    {lookupResult.curfew_blocked
                      ? 'Allow Entry is blocked because the student exceeded the maximum late time limit. Click Record Blocked Attempt to log it and notify the Administrator.'
                      : 'Allow Entry is restricted by authorization rules for this record. Record Reject Entry to log the attempt.'}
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
                      item.is_curfew_blocked
                        ? 'bg-rose-100 text-rose-800 border-rose-300'
                        : item.is_late_entry
                          ? 'bg-amber-50 text-amber-800 border-amber-300'
                          : item.result === 'entry_allowed'
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                            : 'bg-rose-50 text-rose-700 border-rose-200'
                    }`}
                  >
                    {item.is_curfew_blocked
                      ? 'Blocked (Late)'
                      : item.is_late_entry
                        ? 'Allowed (Late)'
                        : item.result === 'entry_allowed'
                          ? 'Allowed'
                          : 'Rejected'}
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
