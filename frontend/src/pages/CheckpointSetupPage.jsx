import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  clearDeviceToken,
  deviceRequest,
  getDeviceToken,
  setDeviceToken,
} from '../lib/deviceAuth';

export default function CheckpointSetupPage() {
  const navigate = useNavigate();
  const [tokenInput, setTokenInput] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [cleared, setCleared] = useState(false);

  async function handlePairDevice(event) {
    event.preventDefault();
    setError('');
    setCleared(false);
    setSubmitting(true);

    try {
      const candidate = tokenInput.trim();
      await deviceRequest('/api/checkpoint/status', {}, candidate);
      setDeviceToken(candidate);
      navigate('/checkpoint', { replace: true });
    } catch (err) {
      setError(err.message || 'Invalid or deactivated checkpoint device credential.');
    } finally {
      setSubmitting(false);
    }
  }

  function handleClear() {
    clearDeviceToken();
    setCleared(true);
    setError('');
  }

  const hasStoredToken = Boolean(getDeviceToken());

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
            Administrator Terminal Setup — pair this dedicated checkpoint computer once before gate operation.
          </p>
        </div>
      </section>

      <section className="bg-[#f4f6f9] flex items-center justify-center px-6 py-12 sm:px-10">
        <div className="w-full max-w-lg space-y-4">
          <form
            onSubmit={handlePairDevice}
            className="rounded-2xl bg-white border border-slate-200 shadow-sm p-8 sm:p-11 space-y-5"
          >
            <div>
              <h2 className="text-2xl font-bold text-slate-900">
                Checkpoint terminal setup
              </h2>
              <p className="mt-1.5 text-sm text-slate-500">
                For System Administrators only. Once paired, Security Officers use the open screen at{' '}
                <span className="font-mono text-slate-700">/checkpoint</span> without entering credentials.
              </p>
            </div>

            {error && (
              <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
                {error}
              </div>
            )}

            {cleared && (
              <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
                Stored device credential cleared from this browser.
              </div>
            )}

            <div>
              <label
                htmlFor="device-credential"
                className="block text-xs font-semibold uppercase tracking-wider text-slate-500"
              >
                Registered Device Credential
              </label>
              <input
                id="device-credential"
                type="password"
                required
                value={tokenInput}
                onChange={(e) => setTokenInput(e.target.value)}
                placeholder="Paste credential issued by System Administrator"
                className="mt-2 w-full rounded-xl border border-slate-300 px-4 py-3 text-base focus:border-[#0f2942] focus:outline-none focus:ring-2 focus:ring-[#0f2942]/15"
              />
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full rounded-xl bg-[#0f2942] hover:bg-[#173a5c] disabled:opacity-60 px-5 py-3.5 text-base font-semibold text-white cursor-pointer"
            >
              {submitting ? 'Verifying terminal...' : 'Pair & open checkpoint terminal'}
            </button>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs">
              <Link to="/checkpoint" className="font-semibold text-[#0f2942] hover:underline">
                Open checkpoint screen &rarr;
              </Link>
              {hasStoredToken && (
                <button
                  type="button"
                  onClick={handleClear}
                  className="font-medium text-rose-700 hover:underline cursor-pointer"
                >
                  Clear stored terminal credential
                </button>
              )}
            </div>
          </form>
        </div>
      </section>
    </div>
  );
}
