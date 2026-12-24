import { API_BASE_URL } from './api';

const MAX_CACHE_ENTRIES = 250;
const photoCache = new Map();
const inflightRequests = new Map();

function buildKey(path, publicCheckpoint) {
  return `${publicCheckpoint ? 'pub' : 'priv'}:${path}`;
}

export function getCachedPhotoUrl(path, publicCheckpoint = false) {
  if (!path) return '';
  return photoCache.get(buildKey(path, publicCheckpoint)) || '';
}

export function fetchProtectedPhotoUrl(path, publicCheckpoint = false) {
  const key = buildKey(path, publicCheckpoint);
  const cached = photoCache.get(key);
  if (cached) {
    return Promise.resolve(cached);
  }

  const pending = inflightRequests.get(key);
  if (pending) {
    return pending;
  }

  const normalized = path.startsWith('/') ? path : `/${path}`;
  const requestPromise = fetch(`${API_BASE_URL}${normalized}`, {
    credentials: publicCheckpoint ? 'omit' : 'include',
  })
    .then(async (response) => {
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      const blob = await response.blob();
      const objectUrl = URL.createObjectURL(blob);

      if (photoCache.size >= MAX_CACHE_ENTRIES) {
        const oldestKey = photoCache.keys().next().value;
        const oldestUrl = photoCache.get(oldestKey);
        photoCache.delete(oldestKey);
        if (oldestUrl) URL.revokeObjectURL(oldestUrl);
      }

      photoCache.set(key, objectUrl);
      return objectUrl;
    })
    .finally(() => {
      inflightRequests.delete(key);
    });

  inflightRequests.set(key, requestPromise);
  return requestPromise;
}

export function invalidateProtectedPhoto(path) {
  if (!path) return;
  for (const prefix of ['priv:', 'pub:']) {
    const key = `${prefix}${path}`;
    const existing = photoCache.get(key);
    if (existing) {
      URL.revokeObjectURL(existing);
      photoCache.delete(key);
    }
  }
}

export function clearProtectedPhotoCache() {
  for (const url of photoCache.values()) {
    URL.revokeObjectURL(url);
  }
  photoCache.clear();
  inflightRequests.clear();
}
