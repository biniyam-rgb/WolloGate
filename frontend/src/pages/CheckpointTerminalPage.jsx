import { useCallback, useEffect, useState } from 'react';
import {
  deviceRequest,
  getDeviceToken,
} from '../lib/deviceAuth';

export default function CheckpointTerminalPage() {
  const [terminalInfo, setTerminalInfo] = useState(null);
  const [loading, setLoading] = useState(() => Boolean(getDeviceToken()));
  const [error, setError] = useState(() =>
    getDeviceToken()
      ? ''
      : 'This checkpoint computer is not configured yet. Please contact your System Administrator.',
  );
  const [offlineNotice, setOfflineNotice] = useState('');
  const [activeTab, setActiveTab] = useState('entry');

  const verifyCurrentDevice = useCallback(async (existingToken) => {
    try {
      const data = await deviceRequest('/api/checkpoint/status', {}, existingToken);
      setTerminalInfo(data);
      setError('');
      setOfflineNotice('');
    } catch (err) {
      if (err.isNetworkError) {
        setOfflineNotice(
          err.message ||
            'Network connection lost. Do not treat stale screen data as live verification.',
        );
        return;
      }

      setTerminalInfo(null);
      setOfflineNotice('');
      setError(err.message || 'Checkpoint terminal is inactive or unrecognized.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const existingToken = getDeviceToken();
    if (!existingToken) {
      return;
    }

    let active = true;

    async function initialCheck() {
      try {
        const data = await deviceRequest('/api/checkpoint/status', {}, existingToken);
        if (!active) return;
        setTerminalInfo(data);
        setError('');
        setOfflineNotice('');
      } catch (err) {
        if (!active) return;
        if (err.isNetworkError) {
          setOfflineNotice(err.message);
        } else {
          setTerminalInfo(null);
          setError(err.message || 'Checkpoint terminal is inactive or unrecognized.');
        }
      } finally {
        if (active) setLoading(false);
      }
    }

    initialCheck();

    const intervalId = window.setInterval(() => {
      const token = getDeviceToken();
      if (token && active) {
        verifyCurrentDevice(token);
      }
    }, 30000);

    function handleFocusOrOnline() {
      const token = getDeviceToken();
      if (token && active) {
        verifyCurrentDevice(token);
      }
    }

    function handleBrowserOffline() {
      if (active) {
        setOfflineNotice(
          'Browser is offline. Follow the approved manual checkpoint procedure until connection returns.',
        );
      }
    }

    window.addEventListener('focus', handleFocusOrOnline);
    window.addEventListener('online', handleFocusOrOnline);
    window.addEventListener('offline', handleBrowserOffline);

    return () => {
      active = false;
      window.clearInterval(intervalId);
      window.removeEventListener('focus', handleFocusOrOnline);
      window.removeEventListener('online', handleFocusOrOnline);
      window.removeEventListener('offline', handleBrowserOffline);
    };
  }, [verifyCurrentDevice]);

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#0f2942] text-slate-100 text-sm">
        Connecting checkpoint terminal...
      </div>
    );
  }

  if (!terminalInfo) {
    return (
      <div className="min-h-screen w-full bg-[#0f2942] flex items-center justify-center px-6 py-12">
        <div className="w-full max-w-lg rounded-2xl bg-white p-8 sm:p-10 shadow-lg text-center space-y-5">
          <img
            src="/wollo-university-logo.png"
            alt="Wollo University Seal"
            className="h-20 w-20 rounded-full object-cover mx-auto shadow-sm"
          />
          <div>
            <h1 className="text-2xl font-bold text-slate-900">
              Checkpoint Terminal Unavailable
            </h1>
            <p className="mt-2 text-sm text-slate-600">
              {error ||
                offlineNotice ||
                'This terminal is not authorized to process gate verifications.'}
            </p>
          </div>
          <div className="rounded-xl bg-amber-50 border border-amber-200 px-4 py-3 text-xs text-amber-900">
            Security Officers do not enter credentials. Please ask the System Administrator to verify or pair this checkpoint device.
          </div>
        </div>
      </div>
    );
  }

  const tabs = [
    { id: 'entry', label: 'Entry verification', title: 'Student entry verification' },
    { id: 'visitors', label: 'Visitors', title: 'Visitors' },
    {
      id: 'computer',
      label: 'Computer exit & return',
      title: 'Computer exit & return verification',
    },
  ];

  const currentTab = tabs.find((tab) => tab.id === activeTab) || tabs[0];

  return (
    <div className="min-h-screen flex flex-col md:flex-row bg-[#f4f6f9] text-slate-900">
      <aside className="w-full md:w-64 md:min-h-screen bg-[#0f2942] text-white flex flex-col justify-between shrink-0">
        <div>
          <div className="px-5 py-5 border-b border-white/10 flex items-center gap-3">
            <img
              src="/wollo-university-logo.png"
              alt="Wollo University"
              className="h-9 w-9 rounded-full object-cover bg-white p-0.5 shrink-0"
            />
            <span className="text-lg font-bold tracking-tight">
              Wollo<span className="text-[#f5b700]">Gate</span>
            </span>
          </div>

          <nav className="p-3 space-y-1">
            {tabs.map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`w-full text-left rounded-lg px-3 py-2 text-sm font-medium transition cursor-pointer ${
                  activeTab === tab.id
                    ? 'bg-[#1b3f63] text-white border border-[#2f5d8c]'
                    : 'text-slate-300 hover:bg-[#153554] hover:text-white'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </nav>
        </div>

        <div className="p-4 border-t border-white/10">
          <p className="text-xs text-slate-400">Checkpoint Terminal</p>
          <p className="text-xs font-semibold text-[#f5b700]">
            {terminalInfo.device?.device_code} · Shared Gate Screen
          </p>
        </div>
      </aside>

      <div className="flex-1 flex flex-col min-w-0">
        <header className="bg-white border-b border-slate-200 px-6 py-4 flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-xl font-bold text-slate-900">{currentTab.title}</h1>
          <div className="flex flex-wrap items-center gap-2">
            {offlineNotice ? (
              <span className="rounded-full bg-rose-100 border border-rose-200 px-3 py-1 text-xs font-semibold text-rose-800">
                Offline
              </span>
            ) : (
              <span className="rounded-full bg-emerald-100 border border-emerald-200 px-3 py-1 text-xs font-semibold text-emerald-800">
                Connected
              </span>
            )}
            <span className="rounded-full bg-amber-100 border border-amber-200 px-3 py-1 text-xs font-semibold text-amber-900">
              Checkpoint: {terminalInfo.checkpoint?.name} ({terminalInfo.checkpoint?.code} · {terminalInfo.device?.device_code})
            </span>
          </div>
        </header>

        <main className="flex-1 p-6 max-w-6xl w-full space-y-6">
          {offlineNotice && (
            <div className="rounded-xl border border-rose-300 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-800">
              {offlineNotice}
            </div>
          )}

          {activeTab === 'entry' && (
            <section className="rounded-xl bg-white p-6 border border-slate-200 shadow-xs space-y-5">
              <div className="space-y-2">
                <label className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  Scan student ID barcode or search manually by university ID
                </label>
                <div className="flex flex-col sm:flex-row gap-3">
                  <input
                    type="text"
                    disabled
                    placeholder="Ready in Phase 6 — auto-focused barcode scan or manual university ID"
                    className="flex-1 rounded-lg border border-slate-300 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-500"
                  />
                  <button
                    type="button"
                    disabled
                    className="rounded-lg bg-[#0f2942] opacity-70 px-6 py-2.5 text-sm font-semibold text-white"
                  >
                    Lookup Student
                  </button>
                </div>
              </div>

              <div className="rounded-lg bg-emerald-50 border border-emerald-200 px-4 py-3 text-sm font-semibold text-emerald-900">
                TERMINAL READY · {terminalInfo.checkpoint?.name} ({terminalInfo.device?.device_code})
              </div>

              <div className="rounded-lg bg-slate-50 border border-slate-200 p-4 text-xs text-slate-600 space-y-1.5">
                <p>
                  <strong>Entry-Only Verification Flow (Phase 6):</strong>
                </p>
                <p>
                  1. Scan barcode or search university ID manually &rarr; student photo &amp; eligibility appear here automatically.
                </p>
                <p>
                  2. Security Officer clicks <strong>Allow Entry</strong> or <strong>Reject Entry</strong> (no student exit verification).
                </p>
                <p>
                  3. Confirmation appears for ~4–5 seconds, then resets automatically for the next student.
                </p>
              </div>
            </section>
          )}

          {activeTab !== 'entry' && (
            <section className="rounded-xl bg-white p-6 border border-slate-200 shadow-xs space-y-3">
              <div className="rounded-lg bg-emerald-50 border border-emerald-200 px-4 py-3 text-sm font-semibold text-emerald-900">
                TERMINAL READY · {terminalInfo.checkpoint?.name} ({terminalInfo.device?.device_code})
              </div>
              <p className="text-sm text-slate-600">
                {activeTab === 'visitors'
                  ? 'Visitor check-in and checkout workflows will connect here in Phase 7.'
                  : 'Personal computer exit and return verification workflows will connect here in Phase 9.'}
              </p>
            </section>
          )}
        </main>
      </div>
    </div>
  );
}
