import { useEffect, useState } from 'react';
import AppShell from '../components/AppShell.jsx';
import DistrictPostImage from '../components/DistrictPostImage.jsx';
import { api } from '../api/client.js';
import { districtLabel } from '../api/districtLabel.js';

export default function EventsNewsPage() {
  const [districts, setDistricts] = useState([]);
  const [district, setDistrict] = useState('');
  const [page, setPage] = useState(1);
  const [state, setState] = useState({ items: [], total: 0, loading: true, error: '' });
  useEffect(() => { api.getDistricts().then(setDistricts).catch(() => {}); }, []);
  useEffect(() => {
    let active = true;
    setState((current) => ({ ...current, loading: true, error: '' }));
    api.publicDistrictPosts(district, page)
      .then((value) => { if (active) setState({ ...value, loading: false, error: '' }); })
      .catch((error) => { if (active) setState({ items: [], total: 0, loading: false, error: error.message }); });
    return () => { active = false; };
  }, [district, page]);
  return <AppShell><section className="home-section district-news">
    <div className="section-heading"><div><p className="eyebrow">DISTRICT UPDATES</p><h1>Events &amp; News</h1></div><p>Approved updates from the association districts.</p></div>
    <label>District <select value={district} onChange={(event) => { setDistrict(event.target.value); setPage(1); }}><option value="">All districts</option>{districts.map((item) => <option key={item.id} value={item.name}>{districtLabel(item.name)}</option>)}</select></label>
    {state.loading && <p role="status">Loading updates…</p>}
    {state.error && <p role="alert">{state.error}</p>}
    {!state.loading && !state.error && state.total === 0 && <p role="status">No approved events or news for this district yet.</p>}
    <div className="district-news__grid">{state.items.map((post) => <article className="leadership-card district-news__card" key={post.id}>
      {post.imageUrls?.length > 0 && <DistrictPostImage path={post.imageUrls[0]} alt={`${post.title} photo`} />}
      <div className="leadership-card__copy"><span>{post.kind} · {districtLabel(post.district)}</span><h2>{post.title}</h2><p>{new Date(post.eventDate).toLocaleDateString('en-IN')} · {post.location}</p><p>{post.description}</p></div>
    </article>)}</div>
    {state.total > 12 && <div className="member-search__pages"><button disabled={page === 1} onClick={() => setPage(page - 1)}>Previous</button><span>Page {page} of {Math.ceil(state.total / 12)}</span><button disabled={page * 12 >= state.total} onClick={() => setPage(page + 1)}>Next</button></div>}
  </section></AppShell>;
}
