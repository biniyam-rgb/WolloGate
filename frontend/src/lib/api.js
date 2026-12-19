export const API_BASE_URL = (
  import.meta.env.VITE_API_URL || 'http://localhost:8000'
).replace(/\/+$/, '');

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

export function getCookie(name) {
  const match = document.cookie
    .split('; ')
    .find((entry) => entry.startsWith(`${name}=`));

  if (!match) {
    return null;
  }

  return decodeURIComponent(match.slice(name.length + 1));
}

export async function ensureCsrfCookie() {
  let response;
  try {
    response = await fetch(`${API_BASE_URL}/sanctum/csrf-cookie`, {
      method: 'GET',
      credentials: 'include',
      headers: {
        Accept: 'application/json',
      },
    });
  } catch {
    const err = new Error('Network unavailable. Unable to reach WolloGate server.');
    err.isNetworkError = true;
    throw err;
  }

  if (!response.ok) {
    throw new Error(`Failed to obtain CSRF cookie (HTTP ${response.status})`);
  }

  return getCookie('XSRF-TOKEN');
}

export async function apiRequest(path, options = {}) {
  const method = (options.method || 'GET').toUpperCase();
  const isFormData = options.body instanceof FormData;

  const headers = {
    Accept: 'application/json',
    ...(isFormData || !options.body ? {} : { 'Content-Type': 'application/json' }),
    ...options.headers,
  };

  if (!SAFE_METHODS.has(method)) {
    let csrfToken = getCookie('XSRF-TOKEN');
    if (!csrfToken) {
      csrfToken = await ensureCsrfCookie();
    }
    if (csrfToken) {
      headers['X-XSRF-TOKEN'] = csrfToken;
    }
  }

  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  let response;

  try {
    response = await fetch(`${API_BASE_URL}${normalizedPath}`, {
      ...options,
      method,
      credentials: 'include',
      headers,
    });
  } catch {
    const err = new Error('Network unavailable. Check connection to WolloGate server.');
    err.isNetworkError = true;
    throw err;
  }

  const contentType = response.headers.get('content-type') || '';
  const data = contentType.includes('application/json')
    ? await response.json()
    : null;

  if (!response.ok) {
    const error = new Error(data?.message || `HTTP Error: ${response.status}`);
    error.status = response.status;
    error.data = data;
    throw error;
  }

  return data;
}
