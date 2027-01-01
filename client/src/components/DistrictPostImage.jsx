import { useEffect, useRef, useState } from 'react';
import { FILE_BASE_URL, memberHeaders } from '../api/client.js';

export default function DistrictPostImage({ path, ownerId, review = false, alt = 'Event or news photo' }) {
  const [url, setUrl] = useState('');
  const [visible, setVisible] = useState(!review);
  const placeholder = useRef(null);
  useEffect(() => {
    if (!review || visible) return;
    if (!('IntersectionObserver' in window)) { setVisible(true); return; }
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) setVisible(true);
    }, { rootMargin: '200px' });
    if (placeholder.current) observer.observe(placeholder.current);
    return () => observer.disconnect();
  }, [review, visible]);
  useEffect(() => {
    if (!path || !/^\/api\/district-content\/images\/content-[a-z0-9.-]+$/i.test(path)) return;
    if (!review) { setUrl(`${FILE_BASE_URL}${path}`); return; }
    if (!visible) return;
    const controller = new AbortController();
    let objectUrl;
    const endpoint = path.replace('/images/', '/review-images/');
    fetch(`${FILE_BASE_URL}${endpoint}`, { headers: memberHeaders(ownerId), signal: controller.signal, cache: 'no-store' })
      .then((response) => { if (!response.ok || !response.headers.get('content-type')?.startsWith('image/')) throw new Error('Photo unavailable'); return response.blob(); })
      .then((blob) => { if (!controller.signal.aborted) { objectUrl = URL.createObjectURL(blob); setUrl(objectUrl); } })
      .catch(() => { if (!controller.signal.aborted) setUrl(''); });
    return () => { controller.abort(); if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [path, ownerId, review, visible]);
  return url ? <img src={url} alt={alt} loading="lazy" decoding="async" /> :
    <span ref={placeholder} role="img" aria-label={alt}>Photo unavailable</span>;
}
