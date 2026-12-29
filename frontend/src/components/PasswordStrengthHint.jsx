import { getPasswordChecks } from '../lib/passwordValidation';

export default function PasswordStrengthHint({ password = '' }) {
  const checks = getPasswordChecks(password);

  return (
    <ul className="mt-2 grid grid-cols-1 sm:grid-cols-2 gap-x-3 gap-y-1 text-[11px]" aria-label="Password requirements">
      {checks.map((item) => (
        <li
          key={item.id}
          className={`flex items-center gap-1.5 ${
            item.met ? 'text-emerald-700 font-medium' : 'text-slate-500'
          }`}
        >
          <span
            aria-hidden="true"
            className={`inline-block h-1.5 w-1.5 rounded-full shrink-0 ${
              item.met ? 'bg-emerald-600' : 'bg-slate-300'
            }`}
          />
          {item.label}
        </li>
      ))}
    </ul>
  );
}
