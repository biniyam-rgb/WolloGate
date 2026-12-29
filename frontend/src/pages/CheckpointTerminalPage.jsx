import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import EntryVerificationPanel from '../components/EntryVerificationPanel';
import { BrandSplashLoader } from '../components/LoadingUI';
import { ScanVerifyIcon, SidebarToggleIcon, SwitchGateIcon } from '../components/NavIcons';
import ThemeToggle from '../components/ThemeToggle';
import {
  checkpointRequest,
  clearSelectedCheckpointId,
  getSelectedCheckpointId,
  setSelectedCheckpointId,
} from '../lib/checkpointApi';

const TYPE_LABELS = {
  main_gate: 'Main Gate',
  pedestrian_gate: 'Pedestrian Gate',
  vehicle_gate: 'Vehicle Gate',
  building_gate: 'Building Gate',
  other: 'Other',
};

export default function CheckpointTerminalPage() {
  const [checkpoints, setCheckpoints] = useState([]);
  const [curfewInfo, setCurfewInfo] = useState(null);
  const [selectedCheckpoint, setSelectedCheckpoint] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [offlineNotice, setOfflineNotice] = useState('');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);

  const refreshCheckpointOptions = useCallback(async (preserveSelection = true) => {
    setLoading(true);
    setLoadError('');

    try {
      const data = await checkpointRequest('/api/checkpoint/options');
      const list = data.checkpoints || [];
      setCheckpoints(list);
      setCurfewInfo(data.curfew || null);
      setOfflineNotice('');

      if (preserveSelection) {
        const savedId = getSelectedCheckpointId();
        const match = savedId ? list.find((cp) => cp.id === savedId) : null;
        if (match) {
          setSelectedCheckpoint(match);
        } else {
          clearSelectedCheckpointId();
          setSelectedCheckpoint(null);
        }
      }
    } catch (err) {
      if (err.isNetworkError) {
        setOfflineNotice(
          err.message || 'Network unavailable. Check your connection and retry.',
        );
      } else {
        setLoadError(err.message || 'Unable to load active checkpoints.');
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;

    async function init() {
      try {
        const data = await checkpointRequest('/api/checkpoint/options');
        if (!active) return;
        const list = data.checkpoints || [];
        setCheckpoints(list);
        setCurfewInfo(data.curfew || null);
        setOfflineNotice('');

        const savedId = getSelectedCheckpointId();
        const match = savedId ? list.find((cp) => cp.id === savedId) : null;
        if (match) {
          setSelectedCheckpoint(match);
        } else {
          clearSelectedCheckpointId();
          setSelectedCheckpoint(null);
        }
      } catch (err) {
        if (!active) return;
        if (err.isNetworkError) {
          setOfflineNotice(
            err.message || 'Network unavailable. Check your connection and retry.',
          );
        } else {
          setLoadError(err.message || 'Unable to load active checkpoints.');
        }
      } finally {
        if (active) setLoading(false);
      }
    }

    init();

    function handleOnline() {
      if (active) {
        setOfflineNotice('');
      }
    }

    function handleOffline() {
      if (active) {
        setOfflineNotice(
          'Browser is offline. Follow approved manual checkpoint procedures until connection returns.',
        );
      }
    }

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      active = false;
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  function handleSelectCheckpoint(checkpoint) {
    setSelectedCheckpointId(checkpoint.id);
    setSelectedCheckpoint(checkpoint);
    setLoadError('');
    setOfflineNotice('');
  }

  function handleSwitchCheckpoint() {
    clearSelectedCheckpointId();
    setSelectedCheckpoint(null);
    setLoadError('');
    refreshCheckpointOptions(false);
  }

  const handleCheckpointInvalid = useCallback(
    (message) => {
      clearSelectedCheckpointId();
      setSelectedCheckpoint(null);
      setLoadError(
        message || 'The selected checkpoint is no longer active. Please select an active checkpoint.',
      );
      refreshCheckpointOptions(false);
    },
    [refreshCheckpointOptions],
  );

  if (loading) {
    return <BrandSplashLoader dark label="Loading active campus checkpoints…" />;
  }

  if (!selectedCheckpoint) {
    return (
      <div className="min-h-screen w-full bg-[#0f2942] flex items-center justify-center px-6 py-12">
        <div className="w-full max-w-2xl rounded-2xl bg-white p-8 sm:p-10 shadow-lg space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-200 pb-5">
            <div className="flex flex-col sm:flex-row sm:items-center gap-4">
              <img
                src="/wollo-university-logo.png"
                alt="Wollo University Seal"
                className="h-16 w-16 rounded-full object-cover shadow-xs shrink-0"
              />
              <div>
                <h1 className="text-2xl font-bold text-slate-900">
                  Select Campus Checkpoint
                </h1>
                <p className="mt-1 text-sm text-slate-600">
                  Choose the checkpoint where you are working before scanning student IDs. Security Officers do not need individual login accounts.
                </p>
              </div>
            </div>
            <ThemeToggle className="self-start sm:self-center shrink-0" />
          </div>

          {offlineNotice && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
              {offlineNotice}
            </div>
          )}

          {loadError && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
              {loadError}
            </div>
          )}

          {checkpoints.length === 0 ? (
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-6 text-center space-y-2">
              <p className="text-sm font-semibold text-slate-800">
                No active checkpoints available
              </p>
              <p className="text-xs text-slate-600">
                Ask a System Administrator to create or activate checkpoints before starting gate verification.
              </p>
            </div>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2">
              {checkpoints.map((cp) => (
                <button
                  key={cp.id}
                  type="button"
                  onClick={() => handleSelectCheckpoint(cp)}
                  className="text-left rounded-xl border border-slate-200 bg-slate-50 hover:border-[#0f2942] hover:bg-slate-100 p-4 transition cursor-pointer space-y-1"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-slate-900">{cp.name}</span>
                    <span className="rounded-full bg-[#0f2942] px-2.5 py-0.5 text-[11px] font-mono font-semibold text-white">
                      {cp.code}
                    </span>
                  </div>
                  <p className="text-xs text-slate-600">
                    {cp.location || TYPE_LABELS[cp.type] || cp.type}
                  </p>
                </button>
              ))}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-200 text-xs">
            <button
              type="button"
              onClick={() => refreshCheckpointOptions(false)}
              className="rounded-lg border border-slate-300 px-3.5 py-2 font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              Refresh Checkpoints
            </button>
            <Link to="/login" className="font-semibold text-[#0f2942] hover:underline">
              Administrator / IT Officer Sign In &rarr;
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col md:flex-row bg-[#f4f6f9] text-slate-900">
      <aside
        className={`w-full ${
          sidebarCollapsed ? 'md:w-[72px]' : 'md:w-64'
        } md:sticky md:top-0 md:h-screen md:overflow-y-auto md:overflow-x-hidden bg-[#0f2942] text-white flex flex-col justify-between shrink-0 transition-[width] duration-200 ease-out`}
      >
        <div>
          <div
            className={`h-[68px] border-b border-white/10 flex items-center gap-3 ${
              sidebarCollapsed ? 'px-4 md:px-0 md:justify-center' : 'px-5'
            }`}
          >
            <img
              src="/wollo-university-logo.png"
              alt="Wollo University"
              className="h-9 w-9 rounded-full object-cover bg-white p-0.5 shrink-0"
            />
            <span className={`text-lg font-bold tracking-tight ${sidebarCollapsed ? 'md:hidden' : ''}`}>
              Wollo<span className="text-[#f5b700]">Gate</span>
            </span>
          </div>

          <nav className="p-3 space-y-1">
            <div
              title="Student entry verification"
              className={`w-full flex items-center rounded-lg py-2.5 text-sm font-medium bg-[#1b3f63] text-white border border-[#2f5d8c] ${
                sidebarCollapsed ? 'md:justify-center md:px-2 px-3 gap-3 md:gap-0' : 'gap-3 px-3'
              }`}
            >
              <ScanVerifyIcon />
              <span className={sidebarCollapsed ? 'md:hidden whitespace-nowrap truncate' : 'whitespace-nowrap truncate'}>
                Student entry verification
              </span>
            </div>
          </nav>
        </div>

        <div className={sidebarCollapsed ? 'p-4 md:p-3 border-t border-white/10 space-y-2.5' : 'p-4 border-t border-white/10 space-y-2.5'}>
          <div className={sidebarCollapsed ? 'md:hidden' : ''}>
            <p className="text-xs text-slate-400">Selected Checkpoint</p>
            <p className="text-xs font-semibold text-[#f5b700]">
              {selectedCheckpoint.name} ({selectedCheckpoint.code})
            </p>
          </div>
          <button
            type="button"
            title="Switch Checkpoint"
            onClick={handleSwitchCheckpoint}
            className={`w-full inline-flex items-center justify-center rounded-lg bg-[#173a5c] hover:bg-[#1e4a75] border border-white/15 py-2 text-xs font-semibold text-white transition cursor-pointer ${
              sidebarCollapsed ? 'gap-2 md:gap-0 px-3 md:px-0' : 'gap-2 px-3'
            }`}
          >
            <SwitchGateIcon />
            <span className={sidebarCollapsed ? 'md:hidden' : ''}>Switch Checkpoint</span>
          </button>
        </div>
      </aside>

      <div className="flex-1 flex flex-col min-w-0">
        <header className="min-h-[68px] bg-white border-b border-slate-200 px-6 flex flex-wrap items-center justify-between gap-3 py-2">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setSidebarCollapsed((prev) => !prev)}
              aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              title={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              className="hidden md:inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-slate-50/70 hover:bg-white hover:border-slate-300 text-slate-600 hover:text-slate-900 transition cursor-pointer shrink-0"
            >
              <SidebarToggleIcon collapsed={sidebarCollapsed} />
            </button>
            <h1 className="text-xl font-bold text-slate-900">Student entry verification</h1>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <ThemeToggle />
            {offlineNotice ? (
              <span className="rounded-full bg-rose-100 border border-rose-200 px-3 py-1 text-xs font-semibold text-rose-800">
                Offline
              </span>
            ) : (
              <span className="rounded-full bg-emerald-100 border border-emerald-200 px-3 py-1 text-xs font-semibold text-emerald-800">
                Ready
              </span>
            )}
            <span className="rounded-full bg-amber-100 border border-amber-200 px-3 py-1 text-xs font-semibold text-amber-900">
              Checkpoint: {selectedCheckpoint.name} ({selectedCheckpoint.code})
            </span>
          </div>
        </header>

        <main className="flex-1 p-6 max-w-6xl w-full space-y-6">
          {offlineNotice && (
            <div className="rounded-xl border border-rose-300 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-800">
              {offlineNotice}
            </div>
          )}

          <EntryVerificationPanel
            checkpoint={selectedCheckpoint}
            initialCurfew={curfewInfo}
            onCheckpointInvalid={handleCheckpointInvalid}
            onOfflineError={(msg) => setOfflineNotice(msg)}
          />
        </main>
      </div>
    </div>
  );
}
