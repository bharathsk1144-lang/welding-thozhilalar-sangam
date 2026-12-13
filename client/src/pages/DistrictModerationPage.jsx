import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import AppShell from '../components/AppShell.jsx';
import DistrictPostImage from '../components/DistrictPostImage.jsx';
import { api } from '../api/client.js';
import { districtLabel } from '../api/districtLabel.js';

export default function DistrictModerationPage() {
  const [posts, setPosts] = useState([]);
  const [editing, setEditing] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  async function reload() { setPosts(await api.adminDistrictPosts()); }
  useEffect(() => { reload().catch((err) => setError(err.message)); }, []);
  async function moderate(post, decision) {
    if (busy || !window.confirm(`${decision} this ${post.kind.toLowerCase()}?`)) return;
    setBusy(true); setError(''); setMessage('');
    try { await api.adminModerateDistrictPost(post.id, decision, post.revision); await reload(); setMessage(`${decision} saved.`); }
    catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }
  async function save(event) {
    event.preventDefault(); if (busy || !editing) return;
    setBusy(true); setError('');
    try { await api.adminEditDistrictPost(editing.id, { ...editing,
      eventDate: new Date(`${editing.eventDate.slice(0, 10)}T12:00:00.000Z`).toISOString() });
      await reload(); setEditing(null); setMessage('Edited post returned to review.'); }
    catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }
  return <AppShell admin><section className="home-section district-moderation">
    <div className="section-heading"><div><p className="eyebrow">ADMIN REVIEW</p><h1>District Events &amp; News</h1></div><Link to="/admin/dashboard">Back to dashboard</Link></div>
    {error && <p className="notice error" role="alert">{error}</p>}{message && <p className="notice success" role="status">{message}</p>}
    {posts.length === 0 && <p>No district submissions yet.</p>}
    <div className="district-news__grid">{posts.map((post) => <article className="panel district-news__card" key={post.id}>
      <p className="eyebrow">{post.status} · {post.kind} · {districtLabel(post.district)}</p><h2>{post.title}</h2>
      <p>{new Date(post.eventDate).toLocaleDateString('en-IN')} · {post.location}</p><p>{post.description}</p>
      <div className="district-news__photos">{post.imageUrls?.map((path) => <DistrictPostImage key={path} path={path} review alt={`${post.title} submitted photo`} />)}</div>
      <div className="district-moderation__actions"><button disabled={busy} onClick={() => moderate(post, 'Approved')}>Approve</button><button disabled={busy} onClick={() => moderate(post, 'Rejected')}>Reject</button><button disabled={busy} onClick={() => setEditing(post)}>Edit</button><button disabled={busy} onClick={() => moderate(post, 'Removed')}>Remove</button></div>
    </article>)}</div>
    {editing && <form className="panel form-grid district-moderation__edit" onSubmit={save}>
      <h2>Edit {editing.title}</h2>
      <label>Type <select value={editing.kind} onChange={(e) => setEditing({ ...editing, kind: e.target.value })}><option>Event</option><option>News</option></select></label>
      <label>Title <input required maxLength="150" value={editing.title} onChange={(e) => setEditing({ ...editing, title: e.target.value })} /></label>
      <label>Date <input required type="date" value={editing.eventDate.slice(0, 10)} onChange={(e) => setEditing({ ...editing, eventDate: e.target.value })} /></label>
      <label>Location <input required maxLength="120" value={editing.location} onChange={(e) => setEditing({ ...editing, location: e.target.value })} /></label>
      <label>Description <textarea required maxLength="4000" value={editing.description} onChange={(e) => setEditing({ ...editing, description: e.target.value })} /></label>
      <button className="primary" disabled={busy}>Save for review</button><button type="button" onClick={() => setEditing(null)}>Cancel</button>
    </form>}
  </section></AppShell>;
}
