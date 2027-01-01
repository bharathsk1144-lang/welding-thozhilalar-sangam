import { useState } from 'react';
import { fileUrl } from '../api/client.js';

export default function ContentImage({ path, alt }) {
  const [failedPath, setFailedPath] = useState('');
  if (!/^\/uploads\/content-[^/\\?#:]+$/.test(path || '') || failedPath === path) return null;
  return <img src={fileUrl(`/api/website-content/images/${path.split('/').pop()}`)} alt={alt}
    loading="lazy" decoding="async" onError={() => setFailedPath(path)} />;
}
