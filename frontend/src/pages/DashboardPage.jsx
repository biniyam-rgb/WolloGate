import { Link } from 'react-router-dom';
import { useAuth } from '../context/authContext';

export default function DashboardPage() {
  const { user, hasPermission } = useAuth();

  return (
    <div className="space-y-6">
      <section className="rounded-xl bg-white p-6 border border-slate-200 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-sky-700">
              {user?.role?.name || 'Staff Portal'}
            </p>
            <h2 className="mt-1 text-2xl font-bold text-slate-900">
              Welcome, {user?.name}
            </h2>
            <p className="mt-1 text-sm text-slate-600">
              Signed in as <span className="font-medium text-slate-800">{user?.username || user?.email}</span>
              {user?.last_login_at ? ` · Last login: ${new Date(user.last_login_at).toLocaleString()}` : ''}
            </p>
          </div>
          <span className="rounded-full bg-emerald-50 border border-emerald-200 px-3 py-1 text-xs font-semibold text-emerald-700">
            Active Staff Account
          </span>
        </div>
      </section>

      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {hasPermission('staff.manage') && (
          <Link
            to="/staff"
            className="rounded-xl bg-white p-5 border border-slate-200 shadow-sm hover:border-sky-400 transition"
          >
            <h3 className="text-base font-semibold text-slate-900">Staff Accounts</h3>
            <p className="mt-1 text-sm text-slate-600">
              Create, update, deactivate, and reset passwords for Administrators and IT Officers.
            </p>
          </Link>
        )}

        <Link
          to="/account/password"
          className="rounded-xl bg-white p-5 border border-slate-200 shadow-sm hover:border-sky-400 transition"
        >
          <h3 className="text-base font-semibold text-slate-900">Account Security</h3>
          <p className="mt-1 text-sm text-slate-600">
            Update your password and invalidate any other active sessions.
          </p>
        </Link>

        <div className="rounded-xl bg-slate-100 p-5 border border-dashed border-slate-300">
          <h3 className="text-base font-semibold text-slate-800">Next Modules (Phases 4–11)</h3>
          <p className="mt-1 text-sm text-slate-600">
            Checkpoint devices, student import, personal computer registration, reports, and audit logs will appear here in upcoming phases.
          </p>
        </div>
      </section>

      <section className="rounded-xl bg-white p-6 border border-slate-200 shadow-sm">
        <h3 className="text-sm font-semibold uppercase tracking-wide text-slate-700">
          Active Role Permissions ({user?.permissions?.length || 0})
        </h3>
        <div className="mt-3 flex flex-wrap gap-2">
          {(user?.permissions || []).map((slug) => (
            <span
              key={slug}
              className="rounded-md bg-slate-100 border border-slate-200 px-2.5 py-1 text-xs font-mono text-slate-700"
            >
              {slug}
            </span>
          ))}
        </div>
      </section>
    </div>
  );
}
