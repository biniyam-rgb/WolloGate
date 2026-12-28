import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import QRCode from 'qrcode';
import { API_BASE_URL } from '../lib/api';

const POLL_DELAY_MS = 800;
const POLL_RETRY_BASE_MS = 1500;
const POLL_RETRY_MAX_MS = 3000;
const REQUEST_TIMEOUT_MS = 6000;

function readStoredSession(storageKey) {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(storageKey);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed.token === 'string' && /^[a-f0-9]{48}$/.test(parsed.token)) {
      return parsed;
    }
  } catch {
    // Ignore corrupted storage entries.
  }
  return null;
}

function writeStoredSession(storageKey, value) {
  if (typeof window === 'undefined') return;
  try {
    if (!value) {
      window.sessionStorage.removeItem(storageKey);
    } else {
      window.sessionStorage.setItem(storageKey, JSON.stringify(value));
    }
  } catch {
    // Ignore storage quota or privacy-mode errors.
  }
}

async function sessionRequest(path, options = {}, timeoutMs = REQUEST_TIMEOUT_MS) {
  const method = (options.method || 'GET').toUpperCase();
  const headers = {
    Accept: 'application/json',
    ...(options.body ? { 'Content-Type': 'application/json' } : {}),
    ...options.headers,
  };

  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), timeoutMs);
  const callerSignal = options.signal;
  const abortFromCaller = () => controller.abort();

  if (callerSignal) {
    if (callerSignal.aborted) {
      controller.abort();
    } else {
      callerSignal.addEventListener('abort', abortFromCaller, { once: true });
    }
  }

  try {
    const response = await fetch(`${API_BASE_URL}${path}`, {
      ...options,
      method,
      headers,
      credentials: 'omit',
      signal: controller.signal,
    });
    const data = await response.json().catch(() => null);
    if (!response.ok) {
      const err = new Error(data?.message || `HTTP Error ${response.status}`);
      err.status = response.status;
      throw err;
    }
    return data;
  } finally {
    window.clearTimeout(timeoutId);
    if (callerSignal) {
      callerSignal.removeEventListener('abort', abortFromCaller);
    }
  }
}

export default function PhoneScannerModal({
  mode = 'student_entry',
  label = 'WolloGate Checkpoint',
  onScan,
  buttonClassName = '',
}) {
  const storageKey = `wollogate-phone-scanner:${mode}:${label}`;
  const [initialStored] = useState(() => readStoredSession(storageKey));

  const [modalOpen, setModalOpen] = useState(false);
  const [session, setSession] = useState(() =>
    initialStored
      ? { token: initialStored.token, mode: initialStored.mode || mode, label: initialStored.label || label }
      : null,
  );
  const [lanIps, setLanIps] = useState(() =>
    Array.isArray(initialStored?.lanIps) ? initialStored.lanIps : [],
  );
  const [selectedHost, setSelectedHost] = useState(() =>
    typeof initialStored?.selectedHost === 'string' ? initialStored.selectedHost : '',
  );
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [phoneConnected, setPhoneConnected] = useState(false);
  const [lastScanValue, setLastScanValue] = useState('');
  const [pollWarning, setPollWarning] = useState('');
  const [connecting, setConnecting] = useState(false);
  const [error, setError] = useState('');

  const onScanRef = useRef(onScan);
  const modalOpenRef = useRef(modalOpen);
  const lastProcessedScanIdRef = useRef('');
  const manualHostEditedRef = useRef(false);

  useEffect(() => {
    onScanRef.current = onScan;
  }, [onScan]);

  useEffect(() => {
    modalOpenRef.current = modalOpen;
  }, [modalOpen]);

  const token = session?.token || '';

  useEffect(() => {
    if (!session?.token) {
      writeStoredSession(storageKey, null);
      return;
    }
    writeStoredSession(storageKey, {
      token: session.token,
      mode: session.mode,
      label: session.label,
      lanIps,
      selectedHost,
    });
  }, [storageKey, session, lanIps, selectedHost]);

  const pairingUrl = useMemo(() => {
    if (!token || typeof window === 'undefined') return '';
    const protocol = window.location.protocol;
    const port = window.location.port ? `:${window.location.port}` : '';
    const host = (selectedHost || window.location.hostname).trim();
    return `${protocol}//${host}${port}/phone-scanner?token=${encodeURIComponent(token)}`;
  }, [token, selectedHost]);

  useEffect(() => {
    if (!pairingUrl) return undefined;
    let active = true;

    QRCode.toDataURL(pairingUrl, {
      width: 240,
      margin: 2,
      color: { dark: '#0f2942', light: '#ffffff' },
    })
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {
        if (active) setQrDataUrl('');
      });

    return () => {
      active = false;
    };
  }, [pairingUrl]);

  // Sequential polling loop so requests never pile up on slow/single-threaded servers.
  useEffect(() => {
    if (!token) return undefined;
    let active = true;
    let timeoutId = null;
    let currentController = null;
    let consecutiveErrors = 0;

    async function poll() {
      if (!active) return;
      currentController = new AbortController();
      let nextDelay = POLL_DELAY_MS;

      try {
        const data = await sessionRequest(
          `/api/scanner-sessions/${encodeURIComponent(token)}/status?consume=1`,
          { signal: currentController.signal },
        );
        if (!active) return;

        consecutiveErrors = 0;
        setPollWarning('');
        setPhoneConnected(Boolean(data.phone_connected));

        if (Array.isArray(data.lan_ips) && data.lan_ips.length > 0) {
          setLanIps((prev) =>
            prev.length === data.lan_ips.length && prev.every((ip, i) => ip === data.lan_ips[i])
              ? prev
              : data.lan_ips,
          );
          const currentHost = window.location.hostname;
          const isLocalhost =
            currentHost === 'localhost' || currentHost === '127.0.0.1' || currentHost === '::1';
          if (isLocalhost && !manualHostEditedRef.current) {
            setSelectedHost((prev) => {
              if (!prev || prev === 'localhost' || prev === '127.0.0.1' || prev === '::1') {
                return data.lan_ips[0];
              }
              return data.lan_ips.includes(prev) ? prev : data.lan_ips[0];
            });
          }
        }

        if (data.last_scan_value) {
          setLastScanValue(data.last_scan_value);
        }

        if (Array.isArray(data.scans) && data.scans.length > 0) {
          const latestScan = data.scans[data.scans.length - 1];
          if (latestScan?.value && latestScan.id !== lastProcessedScanIdRef.current) {
            lastProcessedScanIdRef.current = latestScan.id || `${Date.now()}:${latestScan.value}`;
            setLastScanValue(latestScan.value);
            if (modalOpenRef.current) {
              setModalOpen(false);
            }
            onScanRef.current?.(latestScan.value);
          }
        }
      } catch (err) {
        if (!active) return;

        if (err.status === 404) {
          writeStoredSession(storageKey, null);
          setSession(null);
          setQrDataUrl('');
          setPhoneConnected(false);
          setPollWarning('');
          setError('Pairing session expired. Click New QR Code to reconnect your phone.');
          return;
        }

        consecutiveErrors += 1;
        if (consecutiveErrors >= 2) {
          setPollWarning('Connection interrupted — reconnecting to WolloGate server…');
        }
        nextDelay = Math.min(POLL_RETRY_BASE_MS * consecutiveErrors, POLL_RETRY_MAX_MS);
      } finally {
        currentController = null;
      }

      if (active) {
        timeoutId = window.setTimeout(poll, nextDelay);
      }
    }

    poll();

    return () => {
      active = false;
      if (timeoutId !== null) {
        window.clearTimeout(timeoutId);
      }
      currentController?.abort();
    };
  }, [token, storageKey]);

  const startSession = useCallback(async () => {
    setConnecting(true);
    setError('');
    setPollWarning('');
    const previousToken = token;

    try {
      const data = await sessionRequest('/api/scanner-sessions', {
        method: 'POST',
        body: JSON.stringify({ mode, label }),
      });
      const detectedIps = Array.isArray(data.lan_ips) ? data.lan_ips : [];
      setLanIps(detectedIps);
      const currentHost = window.location.hostname;
      const isLocalhost = currentHost === 'localhost' || currentHost === '127.0.0.1' || currentHost === '::1';
      manualHostEditedRef.current = false;
      setSelectedHost(isLocalhost && detectedIps.length > 0 ? detectedIps[0] : currentHost);
      setPhoneConnected(false);
      setLastScanValue('');
      lastProcessedScanIdRef.current = '';
      setSession({ token: data.token, mode: data.mode, label: data.label });

      if (previousToken && previousToken !== data.token) {
        sessionRequest(`/api/scanner-sessions/${encodeURIComponent(previousToken)}`, {
          method: 'DELETE',
        }).catch(() => {});
      }
    } catch (err) {
      setError(err.message || 'Unable to start phone scanner session.');
    } finally {
      setConnecting(false);
    }
  }, [mode, label, token]);

  async function handleOpen() {
    setModalOpen(true);
    if (!session) {
      await startSession();
    }
  }

  async function handleDisconnect() {
    const oldToken = token;
    writeStoredSession(storageKey, null);
    setSession(null);
    setQrDataUrl('');
    setPhoneConnected(false);
    setLastScanValue('');
    setPollWarning('');
    setError('');
    lastProcessedScanIdRef.current = '';
    setModalOpen(false);
    if (oldToken) {
      sessionRequest(`/api/scanner-sessions/${encodeURIComponent(oldToken)}`, {
        method: 'DELETE',
      }).catch(() => {});
    }
  }

  const isLocalHostWarning =
    selectedHost === 'localhost' || selectedHost === '127.0.0.1' || selectedHost === '::1';

  return (
    <div className="inline-flex flex-wrap items-center gap-2">
      <button
        type="button"
        onClick={handleOpen}
        className={
          buttonClassName ||
          `inline-flex items-center justify-center gap-1.5 rounded-lg border px-4 py-2.5 text-xs font-semibold transition cursor-pointer ${
            pollWarning
              ? 'border-rose-300 bg-rose-50 text-rose-800 hover:bg-rose-100'
              : phoneConnected
                ? 'border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                : session
                  ? 'border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100'
                  : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
          }`
        }
      >
        <span
          aria-hidden="true"
          className={`h-2 w-2 rounded-full ${
            pollWarning
              ? 'bg-rose-500 animate-pulse'
              : phoneConnected
                ? 'bg-emerald-500 animate-pulse'
                : session
                  ? 'bg-amber-500'
                  : 'bg-slate-400'
          }`}
        />
        {pollWarning ? 'Reconnecting…' : phoneConnected ? 'Phone Connected' : 'Connect Phone'}
      </button>

      {!modalOpen && session && lastScanValue && (
        <span
          title={`Last barcode received from phone: ${lastScanValue}`}
          className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] font-medium text-emerald-800"
        >
          Last: <span className="font-mono font-semibold">{lastScanValue}</span>
        </span>
      )}

      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Connect Phone Scanner"
        >
          <div className="w-full max-w-md rounded-2xl bg-white border border-slate-200 shadow-2xl p-6 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-slate-900">Connect Phone Scanner</h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Scan this QR code with your phone camera to turn your phone into a wireless barcode scanner.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="rounded-lg px-2 py-1 text-xs font-semibold text-slate-500 hover:bg-slate-100 hover:text-slate-800 cursor-pointer"
              >
                Close
              </button>
            </div>

            {error && (
              <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
                {error}
              </div>
            )}

            {pollWarning && !error && (
              <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                {pollWarning}
              </div>
            )}

            <div className="flex flex-col items-center gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4">
              {connecting ? (
                <div className="h-56 w-56 flex items-center justify-center text-xs text-slate-500">
                  Generating pairing QR code…
                </div>
              ) : qrDataUrl ? (
                <img
                  src={qrDataUrl}
                  alt="Phone scanner pairing QR code"
                  className="h-56 w-56 rounded-lg bg-white p-2 border border-slate-200"
                />
              ) : (
                <div className="h-56 w-56 flex items-center justify-center text-xs text-slate-500">
                  QR code unavailable
                </div>
              )}

              <div
                className={`inline-flex items-center gap-2 rounded-full border px-3 py-1 text-xs font-semibold ${
                  phoneConnected
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                    : 'border-amber-200 bg-amber-50 text-amber-800'
                }`}
              >
                <span
                  className={`h-2 w-2 rounded-full ${
                    phoneConnected ? 'bg-emerald-500 animate-pulse' : 'bg-amber-500'
                  }`}
                />
                {phoneConnected ? 'Phone connected & ready to scan' : 'Waiting for phone to scan QR…'}
              </div>

              {lastScanValue && (
                <p className="text-[11px] text-slate-600">
                  Last scan received:{' '}
                  <span className="font-mono font-semibold text-slate-900">{lastScanValue}</span>
                </p>
              )}

              {pairingUrl && (
                <p className="text-[10px] font-mono text-slate-500 break-all text-center max-w-full px-2">
                  {pairingUrl}
                </p>
              )}
            </div>

            {session && (
              <div className="space-y-1.5">
                <label htmlFor="phone-scanner-host" className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  PC Wi-Fi IP Address
                </label>
                {lanIps.length > 1 ? (
                  <select
                    id="phone-scanner-host"
                    value={selectedHost}
                    onChange={(e) => {
                      manualHostEditedRef.current = true;
                      setSelectedHost(e.target.value);
                    }}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-mono text-slate-800"
                  >
                    {lanIps.map((ip) => (
                      <option key={ip} value={ip}>
                        {ip}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    id="phone-scanner-host"
                    type="text"
                    value={selectedHost}
                    onChange={(e) => {
                      manualHostEditedRef.current = true;
                      setSelectedHost(e.target.value);
                    }}
                    placeholder="e.g. 192.168.1.25"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs font-mono text-slate-800"
                  />
                )}
                {isLocalHostWarning && (
                  <p className="text-[11px] text-amber-700">
                    Connect your PC to Wi-Fi or hotspot and enter the PC&apos;s IP address above — <code>localhost</code> won&apos;t work on a phone.
                  </p>
                )}
                <p className="text-[11px] text-slate-500 leading-relaxed">
                  Keep your phone and PC on the same Wi-Fi (or hotspot). On first open, tap <strong>Advanced → Proceed</strong> if your phone warns about the local HTTPS certificate.
                </p>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={handleDisconnect}
                className="rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 px-3.5 py-2 text-xs font-semibold text-rose-700 cursor-pointer"
              >
                Disconnect Phone
              </button>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={startSession}
                  disabled={connecting}
                  className="rounded-lg border border-slate-300 bg-white hover:bg-slate-50 px-3.5 py-2 text-xs font-semibold text-slate-700 cursor-pointer disabled:opacity-60"
                >
                  New QR Code
                </button>
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="rounded-lg bg-[#0f2942] hover:bg-[#173a5c] px-4 py-2 text-xs font-semibold text-white cursor-pointer"
                >
                  Keep Active &amp; Close
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
