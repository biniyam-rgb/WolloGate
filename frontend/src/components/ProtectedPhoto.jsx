import { useEffect, useState } from 'react';
import { API_BASE_URL } from '../lib/api';

export default function ProtectedPhoto({
  path,
  alt = 'Protected photo',
  className = 'h-24 w-24 rounded-lg object-cover border border-slate-200',
  deviceToken = '',
}) {
  const [objectUrl, setObjectUrl] = useState('');
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!path) {
      return;
    }

    let active = true;
    let createdUrl = '';

    async function loadPhoto() {
      try {
        const normalized = path.startsWith('/') ? path : `/${path}`;
        const response = await fetch(`${API_BASE_URL}${normalized}`, {
          credentials: deviceToken ? 'omit' : 'include',
          headers: deviceToken ? { 'X-Device-Token': deviceToken } : {},
        });

        if (!response.ok) {
          throw new Error(`HTTP ${response.status}`);
        }

        const blob = await response.blob();
        createdUrl = URL.createObjectURL(blob);
        if (!active) {
          URL.revokeObjectURL(createdUrl);
          return;
        }
        setObjectUrl(createdUrl);
        setFailed(false);
      } catch {
        if (active) {
          setObjectUrl('');
          setFailed(true);
        }
      }
    }

    loadPhoto();

    return () => {
      active = false;
      if (createdUrl) {
        URL.revokeObjectURL(createdUrl);
      }
    };
  }, [path, deviceToken]);

  if (!path || failed || !objectUrl) {
    return (
      <div
        className={`${className} bg-slate-100 flex items-center justify-center text-xs text-slate-400 text-center p-2`}
      >
        No photo
      </div>
    );
  }

  return <img src={objectUrl} alt={alt} className={className} />;
}
