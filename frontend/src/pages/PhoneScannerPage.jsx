import { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { BrowserMultiFormatReader } from '@zxing/browser';
import { BarcodeFormat, DecodeHintType } from '@zxing/library';
import { API_BASE_URL } from '../lib/api';

function playBeep() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = 1046;
    gain.gain.value = 0.08;
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.09);
  } catch {
    // Ignore audio errors on restricted devices.
  }
}

function getCameraError(err) {
  const name = err?.name || '';
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
    return 'Camera permission denied. Allow camera access in your browser settings and tap Retry.';
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return 'No camera detected on this device.';
  }
  if (typeof window !== 'undefined' && !window.isSecureContext) {
    return 'Phone browsers require HTTPS to open the camera. Scan the QR code using the https:// link.';
  }
  return err?.message || 'Unable to start phone camera.';
}

async function phoneRequest(path, options = {}, timeoutMs = 8000) {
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
      headers: {
        Accept: 'application/json',
        ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      },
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

export default function PhoneScannerPage() {
  const [searchParams] = useSearchParams();
  const token = (searchParams.get('token') || '').trim();

  const videoRef = useRef(null);
  const trackRef = useRef(null);
  const lastSentRef = useRef({ value: '', at: 0 });

  const [sessionState, setSessionState] = useState(token ? 'connecting' : 'missing');
  const [sessionInfo, setSessionInfo] = useState({ mode: 'student_entry', label: 'WolloGate PC' });
  const [cameraError, setCameraError] = useState('');
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const [sentScans, setSentScans] = useState([]);
  const [statusBanner, setStatusBanner] = useState('');
  const [manualValue, setManualValue] = useState('');
  const [sendingManual, setSendingManual] = useState(false);
  const [retryKey, setRetryKey] = useState(0);
  const [heartbeatRetryKey, setHeartbeatRetryKey] = useState(0);

  const sendScan = useCallback(
    async (rawValue) => {
      const cleaned = String(rawValue || '').replace(/[\r\n\t]+/g, '').trim();
      if (!cleaned || !token) return;

      const now = Date.now();
      if (
        lastSentRef.current.value.toLowerCase() === cleaned.toLowerCase() &&
        now - lastSentRef.current.at < 1500
      ) {
        return;
      }

      lastSentRef.current = { value: cleaned, at: now };

      try {
        const data = await phoneRequest(`/api/scanner-sessions/${encodeURIComponent(token)}/scan`, {
          method: 'POST',
          body: JSON.stringify({ value: cleaned }),
        });

        playBeep();
        navigator.vibrate?.(70);
        setStatusBanner(data.deduplicated ? `Already sent: ${cleaned}` : `Sent to PC: ${cleaned}`);

        if (!data.deduplicated) {
          setSentScans((prev) => [
            { id: data.scan?.id || `${now}`, value: cleaned, time: new Date().toLocaleTimeString() },
            ...prev.slice(0, 7),
          ]);
        }

        window.setTimeout(() => {
          setStatusBanner((current) => (current.endsWith(cleaned) ? '' : current));
        }, 2500);
      } catch (err) {
        if (err.status === 404) {
          setSessionState('expired');
        } else {
          setStatusBanner(err.message || 'Failed to send barcode.');
        }
      }
    },
    [token],
  );

  // Pair & sequential heartbeat loop
  useEffect(() => {
    if (!token) return undefined;
    let active = true;
    let timeoutId = null;
    let currentController = null;

    async function ping() {
      if (!active) return;
      currentController = new AbortController();

      try {
        const data = await phoneRequest(
          `/api/scanner-sessions/${encodeURIComponent(token)}/heartbeat`,
          { method: 'POST', signal: currentController.signal },
        );
        if (!active) return;
        setSessionInfo({ mode: data.mode, label: data.label });
        setSessionState('connected');
      } catch (err) {
        if (!active) return;
        if (err.status === 404) {
          setSessionState('expired');
          return;
        }
        setSessionState('error');
      } finally {
        currentController = null;
      }

      if (active) {
        timeoutId = window.setTimeout(ping, 5000);
      }
    }

    ping();
    return () => {
      active = false;
      if (timeoutId !== null) {
        window.clearTimeout(timeoutId);
      }
      currentController?.abort();
    };
  }, [token, heartbeatRetryKey]);

  // Rear camera scanner loop
  useEffect(() => {
    if (sessionState !== 'connected') return undefined;
    let active = true;
    let controls = null;
    let localStream = null;

    async function startCamera() {
      setCameraError('');
      try {
        if (!navigator.mediaDevices?.getUserMedia) {
          throw new Error('Camera API unavailable on this browser.');
        }

        localStream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: 'environment' },
            width: { ideal: 1280 },
            height: { ideal: 720 },
          },
          audio: false,
        });

        if (!active) {
          localStream.getTracks().forEach((t) => t.stop());
          return;
        }

        const track = localStream.getVideoTracks()[0];
        trackRef.current = track || null;
        const caps = track?.getCapabilities?.();
        setTorchSupported(Boolean(caps?.torch));

        if (videoRef.current) {
          videoRef.current.srcObject = localStream;
          await videoRef.current.play().catch(() => {});
        }

        const hints = new Map();
        hints.set(DecodeHintType.TRY_HARDER, true);
        hints.set(DecodeHintType.POSSIBLE_FORMATS, [
          BarcodeFormat.CODE_128,
          BarcodeFormat.CODE_39,
          BarcodeFormat.CODE_93,
          BarcodeFormat.CODABAR,
          BarcodeFormat.EAN_13,
          BarcodeFormat.EAN_8,
          BarcodeFormat.ITF,
          BarcodeFormat.UPC_A,
          BarcodeFormat.UPC_E,
          BarcodeFormat.QR_CODE,
        ]);

        const reader = new BrowserMultiFormatReader(hints, {
          delayBetweenScanAttempts: 120,
          delayBetweenScanSuccess: 600,
        });

        controls = await reader.decodeFromStream(localStream, videoRef.current, (result) => {
          if (!active || !result) return;
          const text = result.getText?.() || '';
          if (text) {
            sendScan(text);
          }
        });
      } catch (err) {
        if (active) {
          setCameraError(getCameraError(err));
        }
      }
    }

    startCamera();

    return () => {
      active = false;
      setTorchOn(false);
      setTorchSupported(false);
      trackRef.current = null;
      controls?.stop?.();
      if (localStream) {
        localStream.getTracks().forEach((t) => t.stop());
      }
    };
  }, [sessionState, retryKey, sendScan]);

  async function toggleTorch() {
    const track = trackRef.current;
    if (!track) return;
    const next = !torchOn;
    try {
      await track.applyConstraints({ advanced: [{ torch: next }] });
      setTorchOn(next);
    } catch {
      // Ignore if device refuses torch toggle.
    }
  }

  async function handleManualSubmit(event) {
    event.preventDefault();
    if (!manualValue.trim() || sendingManual) return;
    setSendingManual(true);
    try {
      await sendScan(manualValue);
      setManualValue('');
    } finally {
      setSendingManual(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#071322] text-white flex flex-col">
      <header className="px-4 py-3.5 border-b border-white/10 bg-[#0f2942] flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <img
            src="/wollo-university-logo.png"
            alt="Wollo University"
            className="h-8 w-8 rounded-full bg-white p-0.5 shrink-0"
          />
          <div className="min-w-0">
            <p className="text-sm font-bold leading-tight">
              Wollo<span className="text-[#f5b700]">Gate</span> Scanner
            </p>
            <p className="text-[11px] text-slate-300 truncate">{sessionInfo.label}</p>
          </div>
        </div>
        <span
          className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-semibold ${
            sessionState === 'connected'
              ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/40'
              : 'bg-amber-500/20 text-amber-200 border border-amber-400/40'
          }`}
        >
          {sessionState === 'connected'
            ? 'Paired'
            : sessionState === 'connecting'
              ? 'Connecting…'
              : 'Disconnected'}
        </span>
      </header>

      <main className="flex-1 p-4 space-y-4 max-w-md w-full mx-auto">
        {sessionState === 'missing' || sessionState === 'expired' ? (
          <div className="rounded-2xl border border-rose-400/30 bg-rose-500/10 p-6 text-center space-y-2 mt-10">
            <h1 className="text-base font-bold text-rose-200">
              {sessionState === 'missing' ? 'Missing Pairing Code' : 'Pairing Session Expired'}
            </h1>
            <p className="text-xs text-slate-300">
              Click <strong>Connect Phone</strong> on the WolloGate PC screen and scan the fresh QR code to connect again.
            </p>
          </div>
        ) : sessionState === 'error' ? (
          <div className="rounded-2xl border border-amber-400/30 bg-amber-500/10 p-6 text-center space-y-3 mt-10">
            <h1 className="text-base font-bold text-amber-200">Cannot Reach WolloGate PC</h1>
            <p className="text-xs text-slate-300">
              Make sure your phone and PC are on the same Wi-Fi network or hotspot.
            </p>
            <button
              type="button"
              onClick={() => {
                setSessionState('connecting');
                setHeartbeatRetryKey((k) => k + 1);
              }}
              className="rounded-lg bg-[#f5b700] px-4 py-2 text-xs font-bold text-[#0f2942] cursor-pointer"
            >
              Retry Connection
            </button>
          </div>
        ) : (
          <>
            <div className="relative rounded-2xl overflow-hidden bg-black border border-white/15 aspect-[4/3]">
              <video
                ref={videoRef}
                playsInline
                muted
                className="h-full w-full object-cover"
              />
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-6">
                <div className="w-full h-24 rounded-xl border-2 border-[#f5b700]/90 shadow-[0_0_0_9999px_rgba(0,0,0,0.35)]" />
              </div>
              {statusBanner && (
                <div className="absolute bottom-3 inset-x-3 rounded-xl bg-emerald-600/95 px-3 py-2 text-center text-xs font-bold text-white shadow-lg">
                  {statusBanner}
                </div>
              )}
              {torchSupported && (
                <button
                  type="button"
                  onClick={toggleTorch}
                  className="absolute top-3 right-3 rounded-full bg-black/60 border border-white/20 px-3 py-1.5 text-[11px] font-semibold text-white cursor-pointer"
                >
                  {torchOn ? 'Flash Off' : 'Flash On'}
                </button>
              )}
            </div>

            {cameraError && (
              <div className="rounded-xl border border-amber-400/40 bg-amber-500/15 p-3 text-xs text-amber-100 space-y-2">
                <p>{cameraError}</p>
                <button
                  type="button"
                  onClick={() => setRetryKey((k) => k + 1)}
                  className="rounded-lg bg-amber-400 px-3 py-1.5 text-xs font-bold text-slate-900 cursor-pointer"
                >
                  Retry Camera
                </button>
              </div>
            )}

            <p className="text-center text-xs text-slate-300">
              Point your camera at the{' '}
              <strong>
                {sessionInfo.mode === 'computer_serial' ? 'laptop serial barcode' : 'student ID barcode'}
              </strong>
              . It sends to your PC automatically.
            </p>

            <form onSubmit={handleManualSubmit} className="flex gap-2">
              <input
                type="text"
                maxLength={255}
                value={manualValue}
                onChange={(e) => setManualValue(e.target.value)}
                placeholder={
                  sessionInfo.mode === 'computer_serial'
                    ? 'Or type serial number…'
                    : 'Or type student ID…'
                }
                className="flex-1 rounded-xl border border-white/20 bg-white/10 px-3.5 py-2.5 text-sm text-white placeholder:text-slate-400 focus:outline-none focus:border-[#f5b700]"
              />
              <button
                type="submit"
                disabled={sendingManual || !manualValue.trim()}
                className="rounded-xl bg-[#f5b700] px-4 py-2.5 text-xs font-bold text-[#0f2942] disabled:opacity-50 cursor-pointer"
              >
                Send
              </button>
            </form>

            {sentScans.length > 0 && (
              <div className="rounded-2xl border border-white/10 bg-white/5 p-3.5 space-y-2">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                  Sent to PC
                </p>
                <div className="divide-y divide-white/10">
                  {sentScans.map((item) => (
                    <div key={item.id} className="py-1.5 flex items-center justify-between text-xs">
                      <span className="font-mono font-semibold text-white">{item.value}</span>
                      <span className="text-slate-400">{item.time}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </>
        )}
      </main>
    </div>
  );
}
