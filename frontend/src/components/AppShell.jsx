import { Link, NavLink, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/authContext';

export default function AppShell({ children }) {
  const { user, logout, hasPermission } = useAuth();
  const navigate = useNavigate();

  async function handleLogout() {
    await logout();
    navigate('/login', { replace: true });
  }

  const navClass = ({ isActive }) =>
    `px-3 py-1.5 rounded-lg text-sm font-medium transition ${
      isActive
        ? 'bg-sky-600 text-white'
        : 'text-slate-300 hover:bg-slate-800 hover:text-white'
    }`;

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900">
      <header className="bg-slate-900 text-white border-b border-slate-800">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 min-h-16 py-2 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-6">
            <Link to="/dashboard" className="flex items-center gap-3">
              <span className="inline-flex h-9 w-9 items-center justify-center rounded-lg bg-sky-600 font-bold text-sm">
                WG
              </span>
              <div>
                <h1 className="text-base font-semibold leading-tight">WolloGate</h1>
                <p className="text-xs text-slate-300">
                  Campus Access &amp; PC Management
                </p>
              </div>
            </Link>

            {user && (
              <nav className="flex items-center gap-1">
                <NavLink to="/dashboard" className={navClass}>
                  Dashboard
                </NavLink>
                {hasPermission('staff.manage') && (
                  <NavLink to="/staff" className={navClass}>
                    Staff Accounts
                  </NavLink>
                )}
                <NavLink to="/account/password" className={navClass}>
                  Change Password
                </NavLink>
              </nav>
            )}
          </div>

          {user && (
            <div className="flex items-center gap-3">
              <div className="text-right">
                <p className="text-sm font-medium leading-tight">{user.name}</p>
                <p className="text-xs text-sky-300">{user.role?.name}</p>
              </div>
              <button
                type="button"
                onClick={handleLogout}
                className="rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-100 cursor-pointer"
              >
                Sign Out
              </button>
            </div>
          )}
        </div>
      </header>

      <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 py-8">
        {children}
      </main>
    </div>
  );
}
