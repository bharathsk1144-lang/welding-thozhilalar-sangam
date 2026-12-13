import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import AppShell from '../components/AppShell.jsx';
import { api, FILE_BASE_URL } from '../api/client.js';
import { districtLabel } from '../api/districtLabel.js';

const empty = () => ({ name: '', district: '', posting: '', photo: null, active: true, order: 0, revision: 0, identityConfirmed: false });

export default function DistrictOfficersAdminPage() {
  const [profiles, setProfiles] = useState([]);
  const [districts, setDistricts] = useState([]);
  const [selected, setSelected] = useState('');
  const [form, setForm] = useState(empty);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  async function reload() { setProfiles(await api.adminDistrictOfficers()); }
  useEffect(() => { reload().catch((err) => setError(err.message)); api.getDistricts().then(setDistricts).catch(() => {}); }, []);
  function choose(profile) {
    setSelected(profile?.id || '');
    setForm(profile ? { name: profile.name, district: profile.district, posting: profile.posting,
      photo: null, active: profile.active, order: profile.order, revision: profile.revision, identityConfirmed: false } : empty());
    setError(''); setMessage('');
  }
  async function save(event) {
    event.preventDefault(); if (busy) return;
    setBusy(true); setError(''); setMessage('');
    try { await api.adminSaveDistrictOfficer(selected, form); await reload(); choose(null); setMessage('District officer profile saved.'); }
    catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }
  async function unpublish(profile) {
    if (!window.confirm(`Unpublish ${profile.name}?`)) return;
    setBusy(true); setError('');
    try { await api.adminUnpublishDistrictOfficer(profile.id); await reload(); setMessage('Profile unpublished.'); }
    catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }
  return <AppShell admin><section className="home-section district-officers-admin">
    <div className="section-heading"><div><p className="eyebrow">ADMIN CONTENT</p><h1>District Office Bearers</h1></div><Link to="/admin/dashboard">Back to dashboard</Link></div>
    <p>Publish only after checking that the supplied photo matches the exact name, district and posting. Public profiles do not use private member documents.</p>
    {error && <p className="notice error" role="alert">{error}</p>}{message && <p className="notice success" role="status">{message}</p>}
    <div className="district-editor__layout"><div><h2>Profiles</h2><button type="button" onClick={() => choose(null)}>New profile</button>
      {profiles.map((profile) => <article key={profile.id} className="panel district-editor__post">
        {profile.active && <img className="district-officers-admin__thumb" src={`${FILE_BASE_URL}${profile.photoUrl}`} alt={`${profile.name} portrait`} />}
        <strong>{profile.name}</strong><span>{districtLabel(profile.district)} · {profile.posting} · {profile.active ? 'Published' : 'Unpublished'}</span>
        <button type="button" onClick={() => choose(profile)}>Edit</button>{profile.active && <button type="button" disabled={busy} onClick={() => unpublish(profile)}>Unpublish</button>}
      </article>)}
    </div><form className="panel form-grid" onSubmit={save}>
      <h2>{selected ? 'Edit profile' : 'Add verified profile'}</h2>
      <label>Name <input required maxLength="100" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></label>
      <label>District <select required value={form.district} onChange={(e) => setForm({ ...form, district: e.target.value })}><option value="">Select district</option>{districts.map((district) => <option key={district.id} value={district.name}>{districtLabel(district.name)}</option>)}</select></label>
      <label>Posting / Responsibility <input required maxLength="100" value={form.posting} onChange={(e) => setForm({ ...form, posting: e.target.value })} /></label>
      <label>Client-approved photo <input required={!selected} type="file" accept="image/jpeg,image/png,image/webp" onChange={(e) => setForm({ ...form, photo: e.target.files?.[0] || null })} /></label>
      <label>Display order <input type="number" min="0" max="10000" value={form.order} onChange={(e) => setForm({ ...form, order: Number(e.target.value) })} /></label>
      <label className="check-row"><input type="checkbox" checked={form.active} onChange={(e) => setForm({ ...form, active: e.target.checked })} />Publish this profile</label>
      <label className="check-row"><input required type="checkbox" checked={form.identityConfirmed} onChange={(e) => setForm({ ...form, identityConfirmed: e.target.checked })} />I confirmed the photo, name, district and posting against client-provided details.</label>
      <button className="primary" disabled={busy}>{busy ? 'Saving…' : 'Save profile'}</button>
    </form></div>
  </section></AppShell>;
}
