export function getPasswordChecks(password = '') {
  const value = String(password || '');
  return [
    { id: 'length', label: 'At least 8 characters', met: value.length >= 8 && value.length <= 128 },
    { id: 'upper', label: 'One uppercase letter (A-Z)', met: /[A-Z]/.test(value) },
    { id: 'lower', label: 'One lowercase letter (a-z)', met: /[a-z]/.test(value) },
    { id: 'number', label: 'One number (0-9)', met: /[0-9]/.test(value) },
    { id: 'symbol', label: 'One symbol (!@#$%...)', met: /[^A-Za-z0-9\s]/.test(value) },
  ];
}

export function validateStrongPassword(password = '') {
  const value = String(password || '');
  if (value.length > 128) {
    return 'Password must not exceed 128 characters.';
  }
  const missing = getPasswordChecks(value).filter((item) => !item.met);
  if (missing.length > 0) {
    return `Password must include: ${missing.map((item) => item.label.toLowerCase()).join(', ')}.`;
  }
  return '';
}
