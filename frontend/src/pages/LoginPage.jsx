import { useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/authContext';

export default function LoginPage() {
  const { user, loading, login } = useAuth();
  const navigate = useNavigate();

  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  if (!loading && user) {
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
            className="h-32 w-32 rounded-full object-cover shadow-lg"
          />

          <h1 className="text-4xl sm:text-5xl font-extrabold tracking-tight">
            Wollo<span className="text-[#f5b700]">Gate</span>
          </h1>

          <p className="text-base sm:text-lg text-slate-200 leading-relaxed">
            Campus access and personal computer management for Wollo University.
          </p>
        </div>
      </section>

      <section className="bg-[#f4f6f9] flex flex-col items-center justify-center px-6 py-12 sm:px-10">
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
                autoComplete="username"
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
              <div className="relative mt-2">
                <input
                  id="login-password"
                  type={showPassword ? 'text' : 'password'}
                  required
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 pl-4 pr-12 py-3 text-base text-slate-900 focus:border-[#0f2942] focus:outline-none focus:ring-2 focus:ring-[#0f2942]/15"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute inset-y-0 right-0 flex items-center px-3.5 text-slate-500 hover:text-slate-800 cursor-pointer"
                >
                  {showPassword ? (
                    <svg
                      xmlns="http://www.w3.org/2000/svg"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      className="h-5 w-5"
                    >
                      <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94" />
                      <path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19" />
                      <path d="m1 1 22 22" />
                      <path d="M14.12 14.12a3 3 0 1 1-4.24-4.24" />
                    </svg>
                  ) : (
                    <svg
                      xmlns="http://www.w3.org/2000/svg"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      className="h-5 w-5"
                    >
                      <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
                      <circle cx="12" cy="12" r="3" />
                    </svg>
                  )}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full rounded-xl bg-[#0f2942] hover:bg-[#173a5c] disabled:opacity-60 px-5 py-3.5 text-base font-semibold text-white transition cursor-pointer"
            >
              {submitting ? 'Signing in...' : 'Sign in'}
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
