import { useEffect, useRef, useState } from 'react';
import { fetchProtectedPhotoUrl, getCachedPhotoUrl } from '../lib/photoCache';

export default function ProtectedPhoto({
  path,
  alt = 'Protected photo',
  className = 'h-24 w-24 rounded-lg object-cover border border-slate-200',
  publicCheckpoint = false,
  fallback = null,
}) {
  const containerRef = useRef(null);
  const cachedUrl = path ? getCachedPhotoUrl(path, publicCheckpoint) : '';
  const [state, setState] = useState({
    key: path ? `${publicCheckpoint ? 'pub' : 'priv'}:${path}` : '',
    url: cachedUrl,
    failed: false,
  });

  const currentKey = path ? `${publicCheckpoint ? 'pub' : 'priv'}:${path}` : '';
  const effectiveUrl = state.key === currentKey ? state.url : cachedUrl;
  const effectiveFailed = state.key === currentKey ? state.failed : false;

  useEffect(() => {
    if (!path) {
      return undefined;
    }

    const immediate = getCachedPhotoUrl(path, publicCheckpoint);
    if (immediate) {
      if (state.key !== currentKey || state.url !== immediate) {
        Promise.resolve().then(() => {
          setState({ key: currentKey, url: immediate, failed: false });
        });
      }
      return undefined;
    }

    let active = true;
    let observer = null;

    function startFetch() {
      fetchProtectedPhotoUrl(path, publicCheckpoint)
        .then((url) => {
          if (!active) return;
          setState({ key: currentKey, url, failed: false });
        })
        .catch(() => {
          if (!active) return;
          setState({ key: currentKey, url: '', failed: true });
        });
    }

    if (typeof IntersectionObserver !== 'undefined' && containerRef.current) {
      observer = new IntersectionObserver(
        (entries) => {
          if (entries.some((entry) => entry.isIntersecting)) {
            observer?.disconnect();
            observer = null;
            startFetch();
          }
        },
        { rootMargin: '200px' },
      );
      observer.observe(containerRef.current);
    } else {
      startFetch();
    }

    return () => {
      active = false;
      observer?.disconnect();
    };
  }, [path, publicCheckpoint, currentKey, state.key, state.url]);

  if (!path || effectiveFailed) {
    if (fallback !== null) {
      return fallback;
    }
    return (
      <div
        className={`${className} bg-slate-100 flex items-center justify-center text-xs text-slate-400 text-center p-2`}
      >
        No photo
      </div>
    );
  }

  if (!effectiveUrl) {
    return (
      <div
        ref={containerRef}
        aria-label={alt}
        className={`${className} wg-skeleton`}
      />
    );
  }

  return <img src={effectiveUrl} alt={alt} className={className} decoding="async" />;
}
