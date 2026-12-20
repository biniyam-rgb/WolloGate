import { Link, NavLink, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/authContext';

export default function AppShell({
  title = 'Overview',
  badge = null,
  children,
}) {
  const { user, logout, hasPermission } = useAuth();
  const navigate = useNavigate();

  async function handleLogout() {
    await logout();
    navigate('/login', { replace: true });
  }

  const navClass = ({ isActive }) =>
    `flex items-center justify-between rounded-lg px-3 py-2 text-sm font-medium transition ${
      isActive
        ? 'bg-[#1b3f63] text-white border border-[#2f5d8c]'
        : 'text-slate-300 hover:bg-[#153554] hover:text-white'
    }`;

  const canManageCheckpoints = hasPermission('checkpoints.manage');

  return (
    <div className="min-h-screen flex flex-col md:flex-row bg-[#f4f6f9] text-slate-900">
      <aside className="w-full md:w-64 md:min-h-screen bg-[#0f2942] text-white flex flex-col justify-between shrink-0">
        <div>
          <div className="px-5 py-5 border-b border-white/10">
            <Link to="/dashboard" className="flex items-center gap-3">
              <img
                src="/wollo-university-logo.png"
                alt="Wollo University"
                className="h-9 w-9 rounded-full object-cover bg-white p-0.5 shrink-0"
              />
              <span className="text-lg font-bold tracking-tight">
                Wollo<span className="text-[#f5b700]">Gate</span>
              </span>
            </Link>
          </div>

          {user && (
            <nav className="p-3 space-y-1">
              <NavLink to="/dashboard" className={navClass}>
                <span>Overview</span>
              </NavLink>

              {(hasPermission('students.view') || hasPermission('students.manage')) && (
                <NavLink to="/students" className={navClass}>
                  <span>Students</span>
                </NavLink>
              )}

              {hasPermission('students.manage') && (
                <NavLink to="/reconciliation" className={navClass}>
                  <span>Reconciliation</span>
                </NavLink>
              )}

              {(hasPermission('computers.manage') || hasPermission('computers.exit_return')) && (
                <NavLink to="/computers" className={navClass}>
                  <span>Computers</span>
                </NavLink>
              )}

              {canManageCheckpoints && (
                <NavLink to="/checkpoints" className={navClass}>
                  <span>Checkpoints</span>
                </NavLink>
              )}

              {hasPermission('staff.manage') && (
                <NavLink to="/staff" className={navClass}>
                  <span>Staff</span>
                </NavLink>
              )}

              {(hasPermission('students.import') || hasPermission('students.import_assigned')) && (
                <NavLink to="/imports" className={navClass}>
                  <span>Import</span>
                </NavLink>
              )}

              <NavLink to="/account/password" className={navClass}>
                <span>Account security</span>
              </NavLink>
            </nav>
          )}
        </div>

        {user && (
          <div className="p-4 border-t border-white/10 space-y-3">
            <div>
              <p className="text-xs text-slate-400">Signed in as</p>
              <p className="text-sm font-semibold text-white truncate">{user.name}</p>
              <p className="text-xs text-[#f5b700] font-medium">
                {user.role?.name}
              </p>
            </div>
            <button
              type="button"
              onClick={handleLogout}
              className="w-full rounded-lg bg-[#173a5c] hover:bg-[#1e4a75] border border-white/15 px-3 py-2 text-xs font-semibold text-white transition cursor-pointer"
            >
              Sign out
            </button>
          </div>
        )}
      </aside>

      <div className="flex-1 flex flex-col min-w-0">
        <header className="bg-white border-b border-slate-200 px-6 py-4 flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-xl font-bold text-slate-900">{title}</h1>
          {badge && (
            <span className="rounded-full bg-amber-100 border border-amber-200 px-3 py-1 text-xs font-semibold text-amber-900">
              {badge}
            </span>
          )}
        </header>

        <main className="flex-1 p-6 max-w-6xl w-full">{children}</main>
      </div>
    </div>
  );
}
