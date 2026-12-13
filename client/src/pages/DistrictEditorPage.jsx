import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import AppShell from '../components/AppShell.jsx';
import DistrictPostImage from '../components/DistrictPostImage.jsx';
import { api } from '../api/client.js';
import { districtLabel } from '../api/districtLabel.js';

const empty = () => ({ kind: 'Event', title: '', eventDate: new Date().toISOString().slice(0, 10), location: '', description: '', revision: 0 });
const session = () => { try { return JSON.parse(localStorage.getItem('wtsUser') || 'null'); } catch { return null; } };

export default function DistrictEditorPage() {
  const navigate = useNavigate();
  const [identity, setIdentity] = useState(null);
  const [posts, setPosts] = useState([]);
  const [selected, setSelected] = useState('');
  const [form, setForm] = useState(empty);
  const [photos, setPhotos] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const member = session();
  const ownerId = member?.userId;
  useEffect(() => {
    if (!ownerId || !sessionStorage.getItem('wtsUserToken')) { navigate('/user-login', { replace: true }); return; }
    api.editorIdentity(ownerId).then(setIdentity).catch(() => setError('District Content Editor permission is unavailable. Ask an admin to assign it.'));
    api.editorPosts(ownerId).then(setPosts).catch(() => {});
  }, [navigate, ownerId]);
  function choose(post) {
    setSelected(post?.id || ''); setPhotos([]); setError(''); setMessage('');
    setForm(post ? { kind: post.kind, title: post.title, eventDate: post.eventDate.slice(0, 10),
      location: post.location, description: post.description, revision: post.revision } : empty());
  }
  async function save(event) {
    event.preventDefault(); if (busy || !identity) return;
    setBusy(true); setError(''); setMessage('');
    try {
      const payload = { ...form, eventDate: new Date(`${form.eventDate}T12:00:00.000Z`).toISOString() };
      const result = selected ? await api.editorEditPost(ownerId, selected, payload) : await api.editorCreatePost(ownerId, payload);
      const id = selected || result.id;
      setSelected(id);
      setForm((current) => ({ ...current, revision: result.revision }));
      for (let index = 0; index < photos.length; index += 1) {
        const photo = photos[index];
        if (!['image/jpeg', 'image/png', 'image/webp'].includes(photo.type) || photo.size > 5 * 1024 * 1024) throw new Error('Use JPEG, PNG or WebP photos under 5 MB.');
        const uploaded = await api.editorAddPhoto(ownerId, id, photo);
        setForm((current) => ({ ...current, revision: uploaded.revision }));
        setPhotos(photos.slice(index + 1));
      }
      setPosts(await api.editorPosts(ownerId)); choose(null);
      setMessage('Submitted for admin review. It will appear publicly only after approval.');
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }
  return <AppShell><section className="home-section district-editor">
    <div className="section-heading"><div><p className="eyebrow">LIMITED DISTRICT ACCESS</p><h1>District Content Editor</h1></div><Link to="/my-id-card">My ID Card</Link></div>
    {error && <p className="notice error" role="alert">{error}</p>}{message && <p className="notice success" role="status">{message}</p>}
    {identity && <><p>Editing for {districtLabel(identity.district)} only. All changes need admin approval.</p>
      <div className="district-editor__layout"><div><h2>My submissions</h2><button type="button" onClick={() => choose(null)}>New post</button>
        {posts.map((post) => <article className="panel district-editor__post" key={post.id}>
          <strong>{post.title}</strong><span>{post.kind} · {post.status}</span>
          <button type="button" onClick={() => choose(post)}>Edit</button>
          <div className="district-news__photos">{post.imageUrls?.map((path) => <DistrictPostImage key={path} path={path} ownerId={ownerId} review alt={`${post.title} photo`} />)}</div>
        </article>)}
      </div><form className="panel form-grid" onSubmit={save}>
        <h2>{selected ? 'Edit submission' : 'New event or news'}</h2>
        <label>Type <select value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value })}><option>Event</option><option>News</option></select></label>
        <label>Title <input required maxLength="150" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} /></label>
        <label>Event / news date <input required type="date" value={form.eventDate} onChange={(e) => setForm({ ...form, eventDate: e.target.value })} /></label>
        <label>Location <input required maxLength="120" value={form.location} onChange={(e) => setForm({ ...form, location: e.target.value })} /></label>
        <label>Description <textarea required maxLength="4000" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></label>
        <label>Photos (up to four per post) <input type="file" accept="image/jpeg,image/png,image/webp" multiple onChange={(e) => setPhotos([...e.target.files].slice(0, 4))} /></label>
        <button className="primary" disabled={busy}>{busy ? 'Submitting…' : 'Submit for Admin Review'}</button>
      </form></div>
    </>}
  </section></AppShell>;
}
