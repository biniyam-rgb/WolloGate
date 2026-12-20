import { Link } from 'react-router-dom';
import { useAuth } from '../context/authContext';

export default function DashboardPage() {
  const { user, hasPermission } = useAuth();

  return (
    <div className="space-y-6">
      <section className="grid gap-4 sm:grid-cols-3">
        <div className="rounded-xl bg-white p-5 border border-slate-200 shadow-xs">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
            Entries Allowed
          </p>
          <p className="mt-2 text-2xl font-bold text-slate-900">0</p>
          <p className="mt-1 text-xs text-slate-500">Student entry monitoring summary</p>
        </div>

        <div className="rounded-xl bg-white p-5 border border-slate-200 shadow-xs">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
            Entries Denied
          </p>
          <p className="mt-2 text-2xl font-bold text-slate-900">0</p>
          <p className="mt-1 text-xs text-slate-500">Rejected campus entry attempts</p>
        </div>

        <div className="rounded-xl bg-white p-5 border border-slate-200 shadow-xs">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
            Computers Outside
          </p>
          <p className="mt-2 text-2xl font-bold text-slate-900">0</p>
          <p className="mt-1 text-xs text-slate-500">Verified by IT Officers</p>
        </div>
      </section>

      <div className="grid gap-6 lg:grid-cols-3">
        <section className="lg:col-span-2 rounded-xl bg-white p-6 border border-slate-200 shadow-xs space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-slate-900">
                Welcome, {user?.name}
              </h2>
              <p className="text-xs text-slate-500">
                {user?.role?.name} · {user?.username || user?.email}
                {user?.last_login_at
                  ? ` · Last sign in: ${new Date(user.last_login_at).toLocaleString()}`
                  : ''}
              </p>
            </div>
            <span className="rounded-full bg-emerald-100 border border-emerald-200 px-3 py-1 text-xs font-semibold text-emerald-800">
              Active account
            </span>
          </div>

          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Active Role Permissions ({user?.permissions?.length || 0})
            </p>
            <div className="mt-2.5 flex flex-wrap gap-2">
              {(user?.permissions || []).map((slug) => (
                <span
                  key={slug}
                  className="rounded-md bg-slate-100 border border-slate-200 px-2.5 py-1 text-xs font-mono text-slate-700"
                >
                  {slug}
                </span>
              ))}
            </div>
          </div>
        </section>

        <section className="rounded-xl bg-white p-6 border border-slate-200 shadow-xs space-y-3">
          <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            Quick Actions
          </h2>

            {(hasPermission('students.view') || hasPermission('students.manage')) && (
              <Link
                to="/students"
                className="block rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm font-medium text-slate-800 hover:bg-slate-100 transition"
              >
                Manage Students &amp; Staff Owners
              </Link>
            )}

            {(hasPermission('computers.manage') || hasPermission('computers.exit_return')) && (
              <Link
                to="/computers"
                className="block rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm font-medium text-slate-800 hover:bg-slate-100 transition"
              >
                Manage &amp; Verify Computers
              </Link>
            )}

            {(hasPermission('students.import') || hasPermission('students.import_assigned')) && (
              <Link
                to="/imports"
                className="block rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-sm font-medium text-amber-900 hover:bg-amber-100 transition"
              >
                Open Student Excel Import
              </Link>
            )}

            {hasPermission('checkpoints.manage') && (
              <Link
                to="/checkpoints"
                className="block rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm font-medium text-slate-800 hover:bg-slate-100 transition"
              >
                Manage Checkpoints
              </Link>
            )}

            {hasPermission('staff.manage') && (
            <Link
              to="/staff"
              className="block rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-sm font-medium text-amber-900 hover:bg-amber-100 transition"
            >
              Manage Staff Accounts
            </Link>
          )}

          <Link
            to="/account/password"
            className="block rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm font-medium text-slate-800 hover:bg-slate-100 transition"
          >
            Update My Password
          </Link>

          <div className="rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-600">
            Shared gate verification is active at{' '}
            <Link to="/checkpoint" className="font-semibold text-[#0f2942] hover:underline">
              /checkpoint
            </Link>{' '}
            with manual checkpoint selection for Version 1.
          </div>
        </section>
      </div>
    </div>
  );
}
