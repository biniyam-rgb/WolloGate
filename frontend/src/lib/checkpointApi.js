import { API_BASE_URL } from './api';

const SELECTED_CHECKPOINT_KEY = 'wollogate_selected_checkpoint_id';

export function getSelectedCheckpointId() {
  const raw = window.localStorage.getItem(SELECTED_CHECKPOINT_KEY);
  if (!raw) return null;
  const parsed = Number(raw);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
}

export function setSelectedCheckpointId(checkpointId) {
  window.localStorage.setItem(SELECTED_CHECKPOINT_KEY, String(checkpointId));
}

export function clearSelectedCheckpointId() {
  window.localStorage.removeItem(SELECTED_CHECKPOINT_KEY);
}

export async function checkpointRequest(path, options = {}) {
  const method = (options.method || 'GET').toUpperCase();
  const isFormData = options.body instanceof FormData;

  const headers = {
    Accept: 'application/json',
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
      credentials: 'omit',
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
