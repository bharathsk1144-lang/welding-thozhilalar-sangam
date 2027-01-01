import { useEffect, useRef, useState } from 'react';
import { privateImage } from '../api/client.js';

export default function ProtectedImage({ path, ownerId, adminOnly = false, alt, className = '', lazy = false }) {
  const [state, setState] = useState({ key: '', url: '', loading: false });
  const [visible, setVisible] = useState(!lazy);
  const placeholder = useRef(null);
  const key = `${path}:${ownerId}:${adminOnly}`;
  useEffect(() => {
    if (!lazy || visible) return;
    if (!('IntersectionObserver' in window)) { setVisible(true); return; }
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) setVisible(true);
    }, { rootMargin: '200px' });
    if (placeholder.current) observer.observe(placeholder.current);
    return () => observer.disconnect();
  }, [lazy, visible]);
  useEffect(() => {
    const controller = new AbortController();
    let url;
    setState({ key, url: '', loading: !!path && visible });
    if (path && visible) privateImage(path, ownerId, adminOnly, controller.signal).then((blob) => {
      if (controller.signal.aborted) return;
      url = URL.createObjectURL(blob);
      setState({ key, url, loading: false });
    }).catch(() => {
      if (!controller.signal.aborted) setState({ key, url: '', loading: false });
    });
    return () => { controller.abort(); if (url) URL.revokeObjectURL(url); };
  }, [path, ownerId, adminOnly, key, visible]);
  const current = state.key === key ? state : { url: '', loading: !!path };
  return current.url
    ? <img className={className} src={current.url} alt={alt} loading={lazy ? 'lazy' : undefined} onError={() => setState({ key, url: '', loading: false })} />
    : <div ref={placeholder} className={`image-placeholder ${className}`} data-image-pending={current.loading ? 'true' : undefined} role="img" aria-label={alt}>
      {current.loading ? 'Loading image…' : 'Image unavailable'}
    </div>;
}
