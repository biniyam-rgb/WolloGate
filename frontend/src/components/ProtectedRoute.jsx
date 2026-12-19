import { Navigate } from 'react-router-dom';
import { useAuth } from '../context/authContext';
import AppShell from './AppShell';

export default function ProtectedRoute({
  children,
  permission = null,
  title = 'WolloGate',
  badge = null,
}) {
  const { user, loading, hasPermission } = useAuth();

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#f4f6f9] text-slate-600 text-sm">
        Checking session...
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  const hasAccess = (() => {
    if (!permission) return true;
    if (Array.isArray(permission)) {
      return permission.some((slug) => hasPermission(slug));
    }
    return hasPermission(permission);
  })();

  if (!hasAccess) {
    return (
      <AppShell title="Access Restricted">
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-6 text-rose-800">
          <h2 className="text-lg font-semibold">Access Restricted</h2>
          <p className="mt-1 text-sm">
            Your current role does not have permission to open this section.
          </p>
        </div>
      </AppShell>
    );
  }

  return (
    <AppShell title={title} badge={badge}>
      {children}
    </AppShell>
  );
}
