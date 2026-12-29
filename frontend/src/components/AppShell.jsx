import { useState } from 'react';
import { Link, NavLink, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/authContext';
import AdminAlertsBell from './AdminAlertsBell';
import {
  AuditLogsIcon,
  CheckpointsIcon,
  ComputersIcon,
  ImportIcon,
  OverviewIcon,
  ProfileIcon,
  ReportsIcon,
  SettingsIcon,
  SidebarToggleIcon,
  StaffIcon,
  StudentsIcon,
} from './NavIcons';
import ProtectedPhoto from './ProtectedPhoto';
import ThemeToggle from './ThemeToggle';

const SIDEBAR_STORAGE_KEY = 'wollogate-sidebar-collapsed';

function readInitialCollapsed() {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(SIDEBAR_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

function getInitials(name = '') {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'WG';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export default function AppShell({
  title = 'Overview',
  badge = null,
  children,
}) {
  const { user, logout, hasPermission } = useAuth();
  const navigate = useNavigate();
  const [collapsed, setCollapsed] = useState(readInitialCollapsed);

  function toggleSidebar() {
    setCollapsed((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(SIDEBAR_STORAGE_KEY, next ? '1' : '0');
      } catch {
        // Ignore storage errors.
      }
      return next;
    });
  }

  async function handleLogout() {
    await logout();
    navigate('/login', { replace: true });
  }

  const navClass = ({ isActive }) =>
    `flex items-center rounded-lg text-sm font-medium transition ${
      collapsed ? 'md:justify-center md:px-2 px-3 py-2.5 gap-3 md:gap-0' : 'gap-3 px-3 py-2'
    } ${
      isActive
        ? 'bg-[#1b3f63] text-white border border-[#2f5d8c]'
        : 'text-slate-300 hover:bg-[#153554] hover:text-white border border-transparent'
    }`;

  const labelClass = collapsed ? 'md:hidden whitespace-nowrap truncate' : 'whitespace-nowrap truncate';
  const canManageCheckpoints = hasPermission('checkpoints.manage');

  return (
    <div className="min-h-screen flex flex-col md:flex-row bg-[#f4f6f9] text-slate-900">
      <aside
        className={`w-full ${
          collapsed ? 'md:w-[72px]' : 'md:w-64'
        } md:sticky md:top-0 md:h-screen md:overflow-y-auto md:overflow-x-hidden bg-[#0f2942] text-white flex flex-col justify-between shrink-0 transition-[width] duration-200 ease-out`}
      >
        <div>
          <div
            className={`h-[68px] flex items-center border-b border-white/10 ${
              collapsed ? 'px-4 md:px-0 md:justify-center' : 'px-5'
            }`}
          >
            <Link
              to="/dashboard"
              title="WolloGate"
              className={`flex items-center gap-3 ${collapsed ? 'md:justify-center' : ''}`}
            >
              <img
                src="/wollo-university-logo.png"
                alt="Wollo University"
                className="h-9 w-9 rounded-full object-cover bg-white p-0.5 shrink-0"
              />
              <span className={`text-lg font-bold tracking-tight ${collapsed ? 'md:hidden' : ''}`}>
                Wollo<span className="text-[#f5b700]">Gate</span>
              </span>
            </Link>
          </div>

          {user && (
            <nav className="p-3 space-y-1">
              <NavLink to="/dashboard" title="Overview" className={navClass}>
                <OverviewIcon />
                <span className={labelClass}>Overview</span>
              </NavLink>

              {(hasPermission('students.view') || hasPermission('students.manage')) && (
                <NavLink to="/students" title="Students" className={navClass}>
                  <StudentsIcon />
                  <span className={labelClass}>Students</span>
                </NavLink>
              )}

              {(hasPermission('computers.manage') || hasPermission('computers.exit_return')) && (
                <NavLink to="/computers" title="Computers" className={navClass}>
                  <ComputersIcon />
                  <span className={labelClass}>Computers</span>
                </NavLink>
              )}

              {canManageCheckpoints && (
                <NavLink to="/checkpoints" title="Checkpoints" className={navClass}>
                  <CheckpointsIcon />
                  <span className={labelClass}>Checkpoints</span>
                </NavLink>
              )}

              {hasPermission('staff.manage') && (
                <NavLink to="/staff" title="Staff accounts" className={navClass}>
                  <StaffIcon />
                  <span className={labelClass}>Staff accounts</span>
                </NavLink>
              )}

              {(hasPermission('students.import') || hasPermission('students.import_assigned')) && (
                <NavLink to="/imports" title="Import" className={navClass}>
                  <ImportIcon />
                  <span className={labelClass}>Import</span>
                </NavLink>
              )}

              {(hasPermission('reports.view_all') || hasPermission('reports.view_registration')) && (
                <NavLink to="/reports" title="Reports" className={navClass}>
                  <ReportsIcon />
                  <span className={labelClass}>Reports</span>
                </NavLink>
              )}

              {(hasPermission('audit_logs.view_all') || hasPermission('audit_logs.view_own')) && (
                <NavLink to="/audit-logs" title="Audit logs" className={navClass}>
                  <AuditLogsIcon />
                  <span className={labelClass}>Audit logs</span>
                </NavLink>
              )}

              {hasPermission('settings.manage') && (
                <NavLink to="/settings" title="Settings" className={navClass}>
                  <SettingsIcon />
                  <span className={labelClass}>Settings</span>
                </NavLink>
              )}

              <NavLink to="/profile" title="My profile" className={navClass}>
                <ProfileIcon />
                <span className={labelClass}>My profile</span>
              </NavLink>
            </nav>
          )}
        </div>

        {user && (
          <div className={collapsed ? 'p-4 md:p-3 border-t border-white/10' : 'p-4 border-t border-white/10'}>
            <button
              type="button"
              onClick={handleLogout}
              title="Sign out"
              className={`group w-full inline-flex items-center justify-center rounded-xl bg-white/8 hover:bg-rose-500/20 border border-white/15 hover:border-rose-400/45 py-2.5 text-sm font-semibold text-slate-100 hover:text-rose-200 shadow-xs active:scale-[0.99] transition duration-150 cursor-pointer ${
                collapsed ? 'gap-2.5 md:gap-0 px-4 md:px-0' : 'gap-2.5 px-4'
              }`}
            >
              <svg
                className="h-4 w-4 text-slate-300 group-hover:text-rose-300 transition-transform duration-150 group-hover:translate-x-0.5 shrink-0"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
                <polyline points="16 17 21 12 16 7" />
                <line x1="21" x2="9" y1="12" y2="12" />
              </svg>
              <span className={collapsed ? 'md:hidden' : ''}>Sign out</span>
            </button>
          </div>
        )}
      </aside>

      <div className="flex-1 flex flex-col min-w-0">
        <header className="sticky top-0 z-30 h-[68px] bg-white/95 backdrop-blur-md border-b border-slate-200/80 shadow-[0_1px_2px_rgba(15,23,42,0.03)] px-6 flex items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={toggleSidebar}
              aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              className="hidden md:inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-slate-50/70 hover:bg-white hover:border-slate-300 text-slate-600 hover:text-slate-900 transition cursor-pointer shrink-0"
            >
              <SidebarToggleIcon collapsed={collapsed} />
            </button>
            <h1 className="text-lg sm:text-xl font-bold tracking-tight text-slate-900">
              {title}
            </h1>
            {badge && (
              <span className="rounded-full bg-amber-50 border border-amber-200/80 px-3 py-1 text-xs font-semibold text-amber-800">
                {badge}
              </span>
            )}
          </div>

          <div className="flex items-center gap-2.5 shrink-0 ml-auto">
            <AdminAlertsBell />
            <ThemeToggle variant="icon" />

            {user && (
              <Link
                to="/profile"
                title="Open my profile"
                className="flex items-center gap-2.5 rounded-full border border-slate-200 bg-slate-50/70 hover:bg-white hover:border-slate-300 hover:shadow-xs pl-1.5 pr-3.5 py-1 transition"
              >
                <div className="relative shrink-0">
                  <div className="rounded-full p-[2px] bg-gradient-to-tr from-[#0f2942] via-[#2563eb] to-[#f5b700] shadow-xs">
                    <ProtectedPhoto
                      path={user.photo_url}
                      alt={user.name || 'Profile'}
                      className="h-8 w-8 rounded-full object-cover bg-white ring-2 ring-white"
                      fallback={
                        <div className="h-8 w-8 rounded-full bg-[#0f2942] text-[#f5b700] ring-2 ring-white flex items-center justify-center text-[11px] font-bold">
                          {getInitials(user.name || user.username || '')}
                        </div>
                      }
                    />
                  </div>
                  <span
                    aria-hidden="true"
                    className="absolute bottom-0 right-0 h-2.5 w-2.5 rounded-full bg-emerald-500 ring-2 ring-white"
                  />
                </div>

                <div className="hidden sm:block text-left leading-tight">
                  <p className="text-xs font-semibold text-slate-900 whitespace-nowrap">
                    {user.name}
                  </p>
                  <p className="text-[11px] font-medium text-slate-500 whitespace-nowrap">
                    {user.role?.name}
                  </p>
                </div>
              </Link>
            )}
          </div>
        </header>

        <main className="flex-1 p-6 max-w-6xl w-full">{children}</main>
      </div>
    </div>
  );
}
