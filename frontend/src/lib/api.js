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
  const response = await fetch(`${API_BASE_URL}/sanctum/csrf-cookie`, {
    method: 'GET',
    credentials: 'include',
    headers: {
      Accept: 'application/json',
    },
  });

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

  // Sanctum SPA auth requires X-XSRF-TOKEN on state-changing requests.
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
  const response = await fetch(`${API_BASE_URL}${normalizedPath}`, {
    ...options,
    method,
    credentials: 'include',
    headers,
  });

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
