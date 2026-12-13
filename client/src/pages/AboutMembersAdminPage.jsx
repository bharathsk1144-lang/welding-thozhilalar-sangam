import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import AppShell from '../components/AppShell.jsx';
import { api, aboutMemberPhotoUrl } from '../api/client.js';

const empty = () => ({ name: '', posting: '', district: '', photo: null, active: true, order: 0, revision: 0, identityConfirmed: false });

export default function AboutMembersAdminPage() {
  const [profiles, setProfiles] = useState([]);
  const [selected, setSelected] = useState('');
  const [form, setForm] = useState(empty);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  async function reload() { setProfiles(await api.adminAboutMembers()); }
  useEffect(() => { reload().catch((err) => setError(err.message)); }, []);
  function choose(profile) {
    setSelected(profile?.id || '');
    setForm(profile ? { name: profile.name, posting: profile.posting, district: profile.district || '',
      photo: null, active: profile.active, order: profile.order, revision: profile.revision, identityConfirmed: false } : empty());
    setError(''); setMessage('');
  }
  async function save(event) {
    event.preventDefault(); if (busy) return;
    setBusy(true); setError(''); setMessage('');
    try { await api.adminSaveAboutMember(selected, form); await reload(); choose(null); setMessage('Member profile saved.'); }
    catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }
  async function unpublish(profile) {
    if (!window.confirm(`Unpublish ${profile.name}?`)) return;
    setBusy(true); setError('');
    try { await api.adminUnpublishAboutMember(profile.id); await reload(); setMessage('Profile unpublished.'); }
    catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }
  return <AppShell admin><section className="home-section about-members-admin">
    <div className="section-heading"><div><p className="eyebrow">ADMIN CONTENT</p><h1>About members</h1></div><Link to="/admin/dashboard">Back to dashboard</Link></div>
    <p>Check each portrait, name, posting and supplied district against confirmed client details before publishing. A member profile does not grant administrative access.</p>
    {error && <p className="notice error" role="alert">{error}</p>}{message && <p className="notice success" role="status">{message}</p>}
    <div className="district-editor__layout"><div><h2>Profiles</h2><button type="button" onClick={() => choose(null)}>New profile</button>
      {profiles.map((profile) => <article key={profile.id} className="panel district-editor__post">
        {profile.active && <img className="district-officers-admin__thumb" src={aboutMemberPhotoUrl(profile.photoUrl)} alt={`${profile.name} portrait`} />}
        <strong>{profile.name}</strong><span>{profile.posting}{profile.district ? ` · ${profile.district}` : ''} · {profile.active ? 'Published' : 'Unpublished'}</span>
        <button type="button" onClick={() => choose(profile)}>Edit</button>{profile.active && <button type="button" disabled={busy} onClick={() => unpublish(profile)}>Unpublish</button>}
      </article>)}
    </div><form className="panel form-grid" onSubmit={save}>
      <h2>{selected ? 'Edit profile' : 'Add confirmed profile'}</h2>
      <label>Name <input required maxLength="100" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></label>
      <label>Posting / Responsibility <input required maxLength="100" value={form.posting} onChange={(e) => setForm({ ...form, posting: e.target.value })} /></label>
      <label>District (if supplied) <input maxLength="100" value={form.district} onChange={(e) => setForm({ ...form, district: e.target.value })} /></label>
      <label>Client-approved photo <input required={!selected} type="file" accept="image/jpeg,image/png,image/webp" onChange={(e) => setForm({ ...form, photo: e.target.files?.[0] || null })} /></label>
      <label>Display order <input type="number" min="0" max="10000" value={form.order} onChange={(e) => setForm({ ...form, order: Number(e.target.value) })} /></label>
      <label className="check-row"><input type="checkbox" checked={form.active} onChange={(e) => setForm({ ...form, active: e.target.checked })} />Publish this profile</label>
      <label className="check-row"><input required type="checkbox" checked={form.identityConfirmed} onChange={(e) => setForm({ ...form, identityConfirmed: e.target.checked })} />I confirmed the portrait, name, posting and supplied district with the client.</label>
      <button className="primary" disabled={busy}>{busy ? 'Saving…' : 'Save profile'}</button>
    </form></div>
  </section></AppShell>;
}
