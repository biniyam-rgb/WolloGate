import { useRef, useState } from 'react';
import { ButtonSpinner } from '../components/LoadingUI';
import PasswordInput from '../components/PasswordInput';
import PasswordStrengthHint from '../components/PasswordStrengthHint';
import { validateStrongPassword } from '../lib/passwordValidation';
import ProtectedPhoto from '../components/ProtectedPhoto';
import { useAuth } from '../context/authContext';
import { useDisplayPreferences } from '../context/displayPreferencesContext';
import { apiRequest } from '../lib/api';
import { invalidateProtectedPhoto } from '../lib/photoCache';

function getInitials(name = '') {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'WG';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function extractError(err) {
  const firstError = err.data?.errors
    ? Object.values(err.data.errors).flat()[0]
    : null;
  return firstError || err.message || 'Operation failed.';
}

export default function ChangePasswordPage() {
  const { user, updateUser } = useAuth();
  const { formatDateTime } = useDisplayPreferences();
  const photoInputRef = useRef(null);

  // Profile info state
  const [name, setName] = useState(user?.name || '');
  const [phone, setPhone] = useState(user?.phone || '');
  const [savingProfile, setSavingProfile] = useState(false);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [removingPhoto, setRemovingPhoto] = useState(false);
  const [profileFeedback, setProfileFeedback] = useState({ type: '', text: '' });

  // Password state
  const [currentPassword, setCurrentPassword] = useState('');
  const [password, setPassword] = useState('');
  const [passwordConfirmation, setPasswordConfirmation] = useState('');
  const [submittingPassword, setSubmittingPassword] = useState(false);
  const [passwordFeedback, setPasswordFeedback] = useState({ type: '', text: '' });

  async function handleSaveProfile(event) {
    event.preventDefault();
    setProfileFeedback({ type: '', text: '' });
    setSavingProfile(true);
    try {
      const data = await apiRequest('/api/profile', {
        method: 'PUT',
        body: JSON.stringify({ name, phone }),
      });
      if (data.user) {
        updateUser(data.user);
      }
      setProfileFeedback({ type: 'success', text: data.message || 'Profile updated.' });
    } catch (err) {
      setProfileFeedback({ type: 'error', text: extractError(err) });
    } finally {
      setSavingProfile(false);
    }
  }

  async function handlePhotoSelected(event) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    setProfileFeedback({ type: '', text: '' });
    setUploadingPhoto(true);
    try {
      const formData = new FormData();
      formData.append('photo', file);
      const data = await apiRequest('/api/profile/photo', {
        method: 'POST',
        body: formData,
      });
      if (user?.photo_url) invalidateProtectedPhoto(user.photo_url);
      if (data.user) {
        updateUser(data.user);
      }
      setProfileFeedback({ type: 'success', text: data.message || 'Profile photo updated.' });
    } catch (err) {
      setProfileFeedback({ type: 'error', text: extractError(err) });
    } finally {
      setUploadingPhoto(false);
    }
  }

  async function handleRemovePhoto() {
    setProfileFeedback({ type: '', text: '' });
    setRemovingPhoto(true);
    try {
      const data = await apiRequest('/api/profile/photo', {
        method: 'DELETE',
      });
      if (user?.photo_url) invalidateProtectedPhoto(user.photo_url);
      if (data.user) {
        updateUser(data.user);
      }
      setProfileFeedback({ type: 'success', text: data.message || 'Profile photo removed.' });
    } catch (err) {
      setProfileFeedback({ type: 'error', text: extractError(err) });
    } finally {
      setRemovingPhoto(false);
    }
  }

  async function handlePasswordSubmit(event) {
    event.preventDefault();
    setPasswordFeedback({ type: '', text: '' });

    const strengthError = validateStrongPassword(password);
    if (strengthError) {
      setPasswordFeedback({ type: 'error', text: strengthError });
      return;
    }

    if (password !== passwordConfirmation) {
      setPasswordFeedback({ type: 'error', text: 'New password and confirmation do not match.' });
      return;
    }

    setSubmittingPassword(true);

    try {
      const data = await apiRequest('/api/password/change', {
        method: 'POST',
        body: JSON.stringify({
          current_password: currentPassword,
          password,
          password_confirmation: passwordConfirmation,
        }),
      });
      setPasswordFeedback({ type: 'success', text: data.message });
      setCurrentPassword('');
      setPassword('');
      setPasswordConfirmation('');
    } catch (err) {
      setPasswordFeedback({ type: 'error', text: extractError(err) });
    } finally {
      setSubmittingPassword(false);
    }
  }

  const initials = getInitials(user?.name || user?.username || '');

  return (
    <div className="grid gap-6 lg:grid-cols-12 items-start">
      <section className="lg:col-span-7 rounded-2xl bg-white p-6 border border-slate-200 shadow-xs space-y-6">
        <div>
          <h2 className="text-lg font-bold text-slate-900">Profile information</h2>
          <p className="mt-0.5 text-sm text-slate-600">
            Update your display name, phone number, and profile photo. Role, username, and email are managed by the System Administrator.
          </p>
        </div>

        {profileFeedback.text && (
          <div
            className={`rounded-lg border px-4 py-3 text-sm ${
              profileFeedback.type === 'error'
                ? 'border-rose-200 bg-rose-50 text-rose-700'
                : 'border-emerald-200 bg-emerald-50 text-emerald-700'
            }`}
          >
            {profileFeedback.text}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-5 pb-5 border-b border-slate-100">
          <div className="relative shrink-0 rounded-full p-[3px] bg-gradient-to-tr from-[#0f2942] via-[#2563eb] to-[#f5b700] shadow-sm">
            <ProtectedPhoto
              path={user?.photo_url}
              alt={user?.name || 'Profile photo'}
              className="h-24 w-24 rounded-full object-cover bg-white ring-[3px] ring-white shrink-0"
              fallback={
                <div className="h-24 w-24 rounded-full bg-[#0f2942] text-[#f5b700] ring-[3px] ring-white flex items-center justify-center text-2xl font-bold shrink-0">
                  {initials}
                </div>
              }
            />
          </div>

          <div className="space-y-2">
            <div>
              <p className="text-base font-bold text-slate-900">{user?.name}</p>
              <span className="inline-block mt-0.5 rounded-full bg-amber-100 border border-amber-200 px-2.5 py-0.5 text-[11px] font-semibold text-amber-900">
                {user?.role?.name}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <input
                ref={photoInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={handlePhotoSelected}
                className="hidden"
                aria-label="Upload profile photo"
              />
              <button
                type="button"
                disabled={uploadingPhoto || removingPhoto}
                onClick={() => photoInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#0f2942] hover:bg-[#173a5c] disabled:opacity-60 px-3.5 py-1.5 text-xs font-semibold text-white cursor-pointer"
              >
                {uploadingPhoto && <ButtonSpinner className="h-3 w-3 text-white" />}
                {uploadingPhoto
                  ? 'Uploading…'
                  : user?.has_photo
                    ? 'Change Photo'
                    : 'Upload Photo'}
              </button>

              {user?.has_photo && (
                <button
                  type="button"
                  disabled={uploadingPhoto || removingPhoto}
                  onClick={handleRemovePhoto}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 disabled:opacity-60 px-3.5 py-1.5 text-xs font-semibold text-rose-700 cursor-pointer"
                >
                  {removingPhoto && <ButtonSpinner className="h-3 w-3 text-rose-700" />}
                  {removingPhoto ? 'Removing…' : 'Remove Photo'}
                </button>
              )}
            </div>
            <p className="text-[11px] text-slate-500">JPG, PNG, or WebP up to 2 MB (stored privately).</p>
          </div>
        </div>

        <form onSubmit={handleSaveProfile} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="profile-name" className="block text-xs font-semibold uppercase tracking-wide text-slate-500">
                Full Name
              </label>
              <input
                id="profile-name"
                type="text"
                required
                minLength={2}
                maxLength={255}
                placeholder="e.g. Abebe Kebede"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#0f2942] focus:outline-none focus:ring-2 focus:ring-[#0f2942]/15"
              />
            </div>

            <div>
              <label htmlFor="profile-phone" className="block text-xs font-semibold uppercase tracking-wide text-slate-500">
                Phone Number
              </label>
              <input
                id="profile-phone"
                type="tel"
                maxLength={25}
                pattern="\+?[0-9][0-9\s\-\(\)]{6,19}"
                title="Enter a valid phone number (7–20 digits, e.g. +251911223344 or 0911223344)."
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="e.g. +251911000000"
                className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#0f2942] focus:outline-none focus:ring-2 focus:ring-[#0f2942]/15"
              />
            </div>
          </div>

          <dl className="grid gap-3 sm:grid-cols-2 rounded-xl bg-slate-50 border border-slate-200 p-4 text-xs">
            <div>
              <dt className="font-semibold uppercase text-slate-400">Username</dt>
              <dd className="mt-0.5 font-mono text-slate-800">{user?.username || '—'}</dd>
            </div>
            <div>
              <dt className="font-semibold uppercase text-slate-400">Email</dt>
              <dd className="mt-0.5 text-slate-800 break-all">{user?.email || '—'}</dd>
            </div>
            <div>
              <dt className="font-semibold uppercase text-slate-400">Employee Code</dt>
              <dd className="mt-0.5 font-mono text-slate-800">{user?.employee_code || '—'}</dd>
            </div>
            <div>
              <dt className="font-semibold uppercase text-slate-400">Last Login</dt>
              <dd className="mt-0.5 text-slate-700">{formatDateTime(user?.last_login_at)}</dd>
            </div>
          </dl>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={savingProfile}
              className="inline-flex items-center gap-2 rounded-lg bg-[#0f2942] hover:bg-[#173a5c] disabled:opacity-60 px-5 py-2 text-sm font-semibold text-white cursor-pointer"
            >
              {savingProfile && <ButtonSpinner className="h-3.5 w-3.5 text-white" />}
              {savingProfile ? 'Saving…' : 'Save Profile'}
            </button>
          </div>
        </form>
      </section>

      <section className="lg:col-span-5 rounded-2xl bg-white p-6 border border-slate-200 shadow-xs space-y-4">
        <div>
          <h2 className="text-lg font-bold text-slate-900">Change Password</h2>
          <p className="mt-0.5 text-sm text-slate-600">
            Changing your password logs out any other browser sessions using your account.
          </p>
        </div>

        {passwordFeedback.text && (
          <div
            className={`rounded-lg border px-4 py-3 text-sm ${
              passwordFeedback.type === 'error'
                ? 'border-rose-200 bg-rose-50 text-rose-700'
                : 'border-emerald-200 bg-emerald-50 text-emerald-700'
            }`}
          >
            {passwordFeedback.text}
          </div>
        )}

        <form onSubmit={handlePasswordSubmit} className="space-y-4">
          <div>
            <label className="block text-sm font-medium text-slate-700">
              Current Password
            </label>
            <PasswordInput
              required
              maxLength={128}
              placeholder="Enter current password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-slate-700">
              New Password (strong password required)
            </label>
            <PasswordInput
              required
              minLength={8}
              maxLength={128}
              placeholder="e.g. Campus@2026"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            <PasswordStrengthHint password={password} />
          </div>

          <div>
            <label className="block text-sm font-medium text-slate-700">
              Confirm New Password
            </label>
            <PasswordInput
              required
              minLength={8}
              maxLength={128}
              placeholder="Repeat new password"
              value={passwordConfirmation}
              onChange={(e) => setPasswordConfirmation(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>

          <button
            type="submit"
            disabled={submittingPassword}
            className="inline-flex items-center gap-2 rounded-lg bg-[#0f2942] hover:bg-[#173a5c] disabled:opacity-60 px-4 py-2 text-sm font-semibold text-white cursor-pointer"
          >
            {submittingPassword && <ButtonSpinner className="h-3.5 w-3.5 text-white" />}
            {submittingPassword ? 'Updating…' : 'Update Password'}
          </button>
        </form>
      </section>
    </div>
  );
}
