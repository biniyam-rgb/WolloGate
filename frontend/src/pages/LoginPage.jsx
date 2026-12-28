import { useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { BrandSplashLoader, ButtonSpinner } from '../components/LoadingUI';
import PasswordInput from '../components/PasswordInput';
import ThemeToggle from '../components/ThemeToggle';
import { useAuth } from '../context/authContext';

export default function LoginPage() {
  const { user, loading, login } = useAuth();
  const navigate = useNavigate();

  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  if (loading) {
    return <BrandSplashLoader label="Loading WolloGate…" />;
  }

  if (user) {
    return <Navigate to="/dashboard" replace />;
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setError('');
    setSubmitting(true);

    try {
      await login({ login: identifier, password });
      navigate('/dashboard', { replace: true });
    } catch (err) {
      setError(err.message || 'Sign in failed.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen w-full grid md:grid-cols-2">
      <section className="bg-[#0f2942] text-white flex flex-col items-center justify-center text-center px-10 py-14">
        <div className="max-w-md flex flex-col items-center space-y-6">
          <img
            src="/wollo-university-logo.png"
            alt="Wollo University Seal"
            className="h-32 w-32 rounded-full object-cover shadow-lg bg-white p-0.5 wg-logo-pulse"
          />

          <h1 className="text-4xl sm:text-5xl font-extrabold tracking-tight">
            Wollo<span className="text-[#f5b700]">Gate</span>
          </h1>

          <p className="text-base sm:text-lg text-slate-200 leading-relaxed">
            Campus access and personal computer management for Wollo University.
          </p>
        </div>
      </section>

      <section className="relative bg-[#f4f6f9] flex flex-col items-center justify-center px-6 py-12 sm:px-10">
        <div className="absolute top-4 right-4">
          <ThemeToggle />
        </div>
        <div className="w-full max-w-lg space-y-5">
          <form
            onSubmit={handleSubmit}
            className="rounded-2xl bg-white p-8 sm:p-11 shadow-sm border border-slate-200 space-y-5"
          >
            <div>
              <h2 className="text-2xl sm:text-3xl font-bold text-slate-900">
                Staff sign in
              </h2>
              <p className="mt-1.5 text-sm text-slate-500">
                Use the account given to you by the system administrator.
              </p>
            </div>

            {error && (
              <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
                {error}
              </div>
            )}

            <div>
              <label
                htmlFor="login-identifier"
                className="block text-xs font-semibold uppercase tracking-wider text-slate-500"
              >
                Email or Username
              </label>
              <input
                id="login-identifier"
                type="text"
                required
                maxLength={255}
                autoComplete="username"
                placeholder="e.g. admin or admin@wollogate.edu.et"
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                className="mt-2 w-full rounded-xl border border-slate-300 px-4 py-3 text-base text-slate-900 focus:border-[#0f2942] focus:outline-none focus:ring-2 focus:ring-[#0f2942]/15"
              />
            </div>

            <div>
              <label
                htmlFor="login-password"
                className="block text-xs font-semibold uppercase tracking-wider text-slate-500"
              >
                Password
              </label>
              <div className="mt-2">
                <PasswordInput
                  id="login-password"
                  required
                  maxLength={255}
                  autoComplete="current-password"
                  placeholder="Enter your password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 pl-4 py-3 text-base text-slate-900 focus:border-[#0f2942] focus:outline-none focus:ring-2 focus:ring-[#0f2942]/15"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[#0f2942] hover:bg-[#173a5c] disabled:opacity-60 px-5 py-3.5 text-base font-semibold text-white transition cursor-pointer"
            >
              {submitting && <ButtonSpinner className="h-4 w-4 text-white" />}
              {submitting ? 'Signing in…' : 'Sign in'}
            </button>

            <p className="text-center text-sm text-slate-500 pt-1">
              Forgot your password? Contact your administrator.
            </p>
          </form>

          <p className="text-center text-xs text-slate-500">
            Security Officer at a campus gate?{' '}
            <Link
              to="/checkpoint"
              className="font-semibold text-[#0f2942] hover:underline"
            >
              Open Shared Checkpoint Terminal &rarr;
            </Link>
          </p>
        </div>
      </section>
    </div>
  );
}
