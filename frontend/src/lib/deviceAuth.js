import { API_BASE_URL } from './api';

const DEVICE_TOKEN_KEY = 'wollogate_device_token';

export function getDeviceToken() {
  const envToken = (import.meta.env.VITE_CHECKPOINT_DEVICE_TOKEN || '').trim();
  if (envToken) {
    return envToken;
  }

  return window.localStorage.getItem(DEVICE_TOKEN_KEY) || '';
}

export function setDeviceToken(token) {
  window.localStorage.setItem(DEVICE_TOKEN_KEY, token.trim());
}

export function clearDeviceToken() {
  window.localStorage.removeItem(DEVICE_TOKEN_KEY);
}

export async function deviceRequest(path, options = {}, overrideToken = null) {
  const token = (overrideToken ?? getDeviceToken()).trim();
  const method = (options.method || 'GET').toUpperCase();
  const isFormData = options.body instanceof FormData;

  const headers = {
    Accept: 'application/json',
    ...(token ? { 'X-Device-Token': token } : {}),
    ...(isFormData || !options.body ? {} : { 'Content-Type': 'application/json' }),
    ...options.headers,
  };

  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  let response;

  try {
    response = await fetch(`${API_BASE_URL}${normalizedPath}`, {
      ...options,
      method,
      headers,
    });
  } catch {
    const err = new Error('Network unavailable. Checkpoint terminal is offline.');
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
