import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../context/authContext';
import { useDisplayPreferences } from '../context/displayPreferencesContext';
import { apiRequest } from '../lib/api';

export default function AdminAlertsBell() {
  const { hasPermission } = useAuth();
  const { formatDateTime } = useDisplayPreferences();
  const canViewAlerts = hasPermission('reports.view_all');

  const [open, setOpen] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);
  const [alerts, setAlerts] = useState([]);
  const [loading, setLoading] = useState(false);
  const containerRef = useRef(null);

  const fetchAlerts = useCallback(async (showSpinner = false) => {
    if (!canViewAlerts) return;
    if (showSpinner) setLoading(true);
    try {
      const data = await apiRequest('/api/admin-alerts');
      setUnreadCount(Number(data.unread_count || 0));
      setAlerts(data.alerts || []);
    } catch {
      // Fail quietly so header remains clean.
    } finally {
      if (showSpinner) setLoading(false);
    }
  }, [canViewAlerts]);

  useEffect(() => {
    if (!canViewAlerts) return undefined;
    let active = true;

    async function loadInitial() {
      try {
        const data = await apiRequest('/api/admin-alerts');
        if (!active) return;
        setUnreadCount(Number(data.unread_count || 0));
        setAlerts(data.alerts || []);
      } catch {
        // Fail quietly so header remains clean.
      }
    }

    loadInitial();
    const timer = window.setInterval(() => fetchAlerts(false), 30000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [canViewAlerts, fetchAlerts]);

  useEffect(() => {
    if (!open) return undefined;
    function handleClickOutside(event) {
      if (containerRef.current && !containerRef.current.contains(event.target)) {
        setOpen(false);
      }
    }
    function handleEscape(event) {
      if (event.key === 'Escape') setOpen(false);
    }
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleEscape);
    };
  }, [open]);

  if (!canViewAlerts) return null;

  async function handleToggle() {
    const nextOpen = !open;
    setOpen(nextOpen);
    if (nextOpen) {
      await fetchAlerts(true);
    }
  }

  async function handleMarkRead(alertId) {
    try {
      const data = await apiRequest(`/api/admin-alerts/${alertId}/read`, {
        method: 'PATCH',
      });
      setUnreadCount(Number(data.unread_count || 0));
      setAlerts((prev) =>
        prev.map((a) => (a.id === alertId ? { ...a, is_read: true } : a)),
      );
    } catch {
      // Ignore transient error.
    }
  }

  async function handleMarkAllRead() {
    try {
      await apiRequest('/api/admin-alerts/mark-all-read', { method: 'POST' });
      setUnreadCount(0);
      setAlerts((prev) => prev.map((a) => ({ ...a, is_read: true })));
    } catch {
      // Ignore transient error.
    }
  }

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={handleToggle}
        title="Admin alerts (late entries & curfew blocks)"
        aria-label={`Admin alerts (${unreadCount} unread)`}
        className="relative inline-flex h-9 w-9 items-center justify-center rounded-full border border-slate-200 bg-slate-50/70 hover:bg-white hover:border-slate-300 text-slate-700 transition cursor-pointer"
      >
        <svg
          className="h-4 w-4"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9" />
          <path d="M13.73 21a2 2 0 0 1-3.46 0" />
        </svg>
        {unreadCount > 0 && (
          <span className="absolute -top-1 -right-1 flex h-4.5 min-w-4.5 items-center justify-center rounded-full bg-rose-600 px-1 text-[10px] font-bold text-white ring-2 ring-white">
            {unreadCount > 99 ? '99+' : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div className="absolute right-0 mt-2 w-80 sm:w-96 rounded-xl border border-slate-200 bg-white shadow-lg overflow-hidden z-50">
          <div className="flex items-center justify-between px-4 py-3 border-b border-slate-100">
            <div>
              <p className="text-xs font-bold text-slate-900">Admin Alerts</p>
              <p className="text-[11px] text-slate-500">
                {unreadCount > 0 ? `${unreadCount} unread` : 'All caught up'}
              </p>
            </div>
            {unreadCount > 0 && (
              <button
                type="button"
                onClick={handleMarkAllRead}
                className="text-[11px] font-semibold text-[#0f2942] hover:underline cursor-pointer"
              >
                Mark all read
              </button>
            )}
          </div>

          <div className="max-h-80 overflow-y-auto divide-y divide-slate-100">
            {loading && alerts.length === 0 ? (
              <p className="px-4 py-6 text-center text-xs text-slate-500">Loading alerts…</p>
            ) : alerts.length === 0 ? (
              <p className="px-4 py-6 text-center text-xs text-slate-500">
                No late-entry or curfew alerts yet.
              </p>
            ) : (
              alerts.map((alert) => (
                <div
                  key={alert.id}
                  className={`px-4 py-3 text-xs transition ${
                    alert.is_read ? 'bg-white' : 'bg-amber-50/60'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <p className="font-semibold text-slate-900 flex items-center gap-1.5">
                      <span
                        className={`inline-block h-2 w-2 rounded-full shrink-0 ${
                          alert.severity === 'danger' ? 'bg-rose-600' : 'bg-amber-500'
                        }`}
                      />
                      <span>{alert.title}</span>
                    </p>
                    {!alert.is_read && (
                      <button
                        type="button"
                        onClick={() => handleMarkRead(alert.id)}
                        className="shrink-0 text-[10px] font-semibold text-slate-500 hover:text-slate-900 cursor-pointer"
                      >
                        Read
                      </button>
                    )}
                  </div>
                  <p className="mt-1 text-slate-600 leading-relaxed">{alert.message}</p>
                  <p className="mt-1 text-[10px] text-slate-400">
                    {formatDateTime(alert.created_at)}
                  </p>
                </div>
              ))
            )}
          </div>

          <div className="px-4 py-2.5 border-t border-slate-100 bg-slate-50/70 text-right">
            <Link
              to="/reports?tab=late_entries"
              onClick={() => setOpen(false)}
              className="text-xs font-semibold text-[#0f2942] hover:underline"
            >
              Open Late Entries Report →
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}
