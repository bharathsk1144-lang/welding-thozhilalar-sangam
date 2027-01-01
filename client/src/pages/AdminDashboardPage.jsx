import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import AppShell from '../components/AppShell.jsx';
import MembershipIdCard from '../components/MembershipIdCard.jsx';
import { api } from '../api/client.js';
import { memberIdDisplay } from '../api/memberId.js';
import ProtectedImage from '../components/ProtectedImage.jsx';
import { districtLabel } from '../api/districtLabel.js';
import FestivalGreetingBanner from '../components/FestivalGreetingBanner.jsx';

export default function AdminDashboardPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const previewRequest = useRef(0);
  const closeButton = useRef(null);
  const decisionLocks = useRef(new Set());
  const [busyDecisions, setBusyDecisions] = useState([]);
  const [pendingLoading, setPendingLoading] = useState(true);
  const [preview, setPreview] = useState(null);
  const [dashboard, setDashboard] = useState({ totalUsers: 0, paymentPendingUsers: 0, pendingApprovalCount: 0, districtCounts: [] });
  const [pendingApprovals, setPendingApprovals] = useState([]);
  const [pendingPage, setPendingPage] = useState(1);
  const [pendingTotal, setPendingTotal] = useState(0);
  const [districts, setDistricts] = useState([]);
  const [users, setUsers] = useState([]);
  const [userPage, setUserPage] = useState(1);
  const [userTotal, setUserTotal] = useState(0);
  const [districtApproved, setDistrictApproved] = useState([]);
  const listRequest = useRef(0);
  const didLoad = useRef(false);
  const [districtFilter, setDistrictFilter] = useState('');
  const [newDistrict, setNewDistrict] = useState({ name: '', whatsAppGroupLink: '' });
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [exporting, setExporting] = useState(false);
  const [selectedCardId, setSelectedCardId] = useState('');
  const [bulkProgress, setBulkProgress] = useState(null);
  const [memberSearch, setMemberSearch] = useState('');
  const [searchPage, setSearchPage] = useState(1);
  const [searchState, setSearchState] = useState({ items: [], total: 0, loading: false, error: '' });
  const bulkController = useRef(null);
  const readyCards = users.filter((user) => user.idCardStatus === 'Ready').length;

  const countMap = useMemo(
    () => Object.fromEntries(dashboard.districtCounts.map((item) => [item.district, item.count])),
    [dashboard.districtCounts]
  );

  async function loadData(filter = districtFilter, page = userPage, approvalsPage = pendingPage) {
    const requestId = ++listRequest.current;
    setPendingLoading(true);
    try {
    const [dashboardResult, districtsResult, usersResult, pendingResult, approvedResult] = await Promise.all([
      api.dashboard(),
      api.getDistricts(),
      api.adminUsersPage(filter, page),
      api.adminPendingApprovalsPage(approvalsPage),
      filter ? api.approvedIdCardOptions(filter) : Promise.resolve([])
    ]);
    setDashboard(dashboardResult);
    setDistricts(districtsResult);
    if (listRequest.current === requestId) {
      setUsers(usersResult.items);
      setUserTotal(usersResult.total);
      setDistrictApproved(approvedResult);
    }
    setPendingApprovals(pendingResult.items);
    setPendingTotal(pendingResult.total);
    } finally { setPendingLoading(false); }
  }

  async function decideApproval(id, decision) {
    if (decisionLocks.current.has(id)) return;
    setError(''); setMessage('');
    const note = decision === 'Correction requested' ? window.prompt('What should the member correct?', 'Please provide clearer documents.') : '';
    if (note === null) return;
    if (decision !== 'Correction requested' && !window.confirm(`${decision === 'Approved' ? 'Accept' : 'Reject'} this registration?`)) return;
    decisionLocks.current.add(id);
    setBusyDecisions((current) => [...current, id]);
    try {
      await api.decideMemberApproval(id, decision, note);
      setPendingApprovals((current) => current.filter((member) => member.id !== id));
      setDashboard((current) => ({ ...current, pendingApprovalCount: Math.max(0, current.pendingApprovalCount - 1) }));
      setPendingPage(1);
      await loadData(districtFilter, userPage, 1);
      setMessage(`Member approval status: ${decision}.`);
    } catch (err) { setError(err.message); }
    finally { decisionLocks.current.delete(id); setBusyDecisions((current) => current.filter((value) => value !== id)); }
  }

  function openPreview(id) {
    const request = ++previewRequest.current;
    setPreview({ id, loading: true, card: null, error: '', busy: false });
    api.idCard(id).then((card) => {
      if (previewRequest.current === request) setPreview({ id, loading: false, card, error: '', busy: false });
    }).catch((err) => {
      if (previewRequest.current === request) setPreview({ id, loading: false, card: null, error: err.message, busy: false });
    });
  }

  function closePreview() {
    previewRequest.current += 1;
    setPreview(null);
  }

  async function decidePreview(decision) {
    if (!preview?.card || preview.busy || decisionLocks.current.has(preview.id) || (decision === 'Approved' && preview.card.isApproved)) return;
    const id = preview.id;
    const note = decision === 'Correction requested' ? window.prompt('What should the member correct?', 'Please provide the corrected details or passport photo.') : '';
    if (note === null) return;
    decisionLocks.current.add(id);
    setPreview((current) => ({ ...current, busy: true, error: '' }));
    try {
      await api.decideMemberApproval(id, decision, note);
      const card = await api.idCard(id);
      setPreview((current) => current?.id === id ? { id, card, loading: false, busy: false, error: '' } : current);
      setPendingPage(1);
      await loadData(districtFilter, userPage, 1);
      setMessage(`Member approval status: ${decision}. The ID card preview and user list are updated.`);
    } catch (err) {
      setPreview((current) => current?.id === id ? { ...current, busy: false, error: err.message } : current);
    } finally {
      decisionLocks.current.delete(id);
    }
  }

  useEffect(() => {
    if (didLoad.current) return;
    didLoad.current = true;
    loadData().catch((err) => setError(err.message));
  }, []);

  useEffect(() => () => bulkController.current?.abort(), []);

  useEffect(() => {
    const query = memberSearch.trim();
    if (query.length < 2) { setSearchState({ items: [], total: 0, loading: false, error: '' }); return; }
    const controller = new AbortController();
    setSearchState((current) => ({ ...current, loading: true, error: '' }));
    const timer = setTimeout(() => {
      api.adminSearchUsers(query, searchPage, controller.signal)
        .then((result) => setSearchState({ items: result.items, total: result.total, loading: false, error: '' }))
        .catch((err) => { if (!controller.signal.aborted) setSearchState({ items: [], total: 0, loading: false, error: err.message }); });
    }, 300);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [memberSearch, searchPage]);

  useEffect(() => {
    if (location.state?.previewMemberId) {
      openPreview(location.state.previewMemberId);
      navigate(location.pathname, { replace: true, state: null });
    }
  }, [location.state, location.pathname, navigate]);

  useEffect(() => {
    if (!preview) return undefined;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    closeButton.current?.focus();
    const onKeyDown = (event) => { if (event.key === 'Escape') closePreview(); };
    document.addEventListener('keydown', onKeyDown);
    return () => { document.body.style.overflow = previousOverflow; document.removeEventListener('keydown', onKeyDown); };
  }, [Boolean(preview)]);

  async function handleFilterChange(event) {
    const value = event.target.value;
    const requestId = ++listRequest.current;
    setDistrictFilter(value);
    setUserPage(1);
    setSelectedCardId('');
    setDistrictApproved([]);
    setUsers([]);
    setUserTotal(0);
    setError('');
    try {
      const [result, approved] = await Promise.all([
        api.adminUsersPage(value, 1),
        value ? api.approvedIdCardOptions(value) : Promise.resolve([])
      ]);
      if (listRequest.current !== requestId) return;
      setUsers(result.items);
      setUserTotal(result.total);
      setDistrictApproved(approved);
    } catch (err) {
      if (listRequest.current === requestId) setError(err.message);
    }
  }

  async function changeUserPage(page) {
    const requestId = ++listRequest.current;
    setError('');
    try {
      const result = await api.adminUsersPage(districtFilter, page);
      if (listRequest.current !== requestId) return;
      setUsers(result.items);
      setUserTotal(result.total);
      setUserPage(page);
    } catch (err) {
      if (listRequest.current === requestId) setError(err.message);
    }
  }

  async function changePendingPage(page) {
    setError('');
    try {
      const result = await api.adminPendingApprovalsPage(page);
      setPendingApprovals(result.items);
      setPendingTotal(result.total);
      setPendingPage(page);
    } catch (err) { setError(err.message); }
  }

  async function downloadDistrictCards() {
    if (!districtFilter || bulkController.current) return;
    const controller = new AbortController();
    bulkController.current = controller;
    setError(''); setMessage(''); setBulkProgress({ done: 0, total: districtApproved.length });
    try {
      const { buildDistrictCardZip } = await import('../api/bulkIdCards.js');
      const result = await buildDistrictCardZip(districtFilter, (done, total) => setBulkProgress({ done, total }), controller.signal);
      if (controller.signal.aborted) return;
      const url = URL.createObjectURL(result.blob);
      const link = document.createElement('a');
      link.href = url; link.download = `WTS-IDCARDS-${districtFilter.replace(/[^a-z0-9-]/gi, '_')}.zip`;
      document.body.appendChild(link); link.click(); link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
      setMessage(`${result.count} approved ID cards downloaded for ${districtLabel(districtFilter)}.`);
    } catch (err) {
      setError(err.name === 'AbortError' ? 'Bulk download cancelled.' : `Bulk download failed: ${err.message}`);
    } finally {
      bulkController.current = null;
      setBulkProgress(null);
    }
  }

  async function updateDistrict(district) {
    setError('');
    setMessage('');
    try {
      await api.updateDistrict(district.id, {
        name: district.name,
        whatsAppGroupLink: district.whatsAppGroupLink
      });
      setMessage('District WhatsApp group link updated.');
      await loadData();
    } catch (err) {
      setError(err.message);
    }
  }

  async function createDistrict(event) {
    event.preventDefault();
    setError('');
    setMessage('');
    try {
      await api.createDistrict(newDistrict);
      setNewDistrict({ name: '', whatsAppGroupLink: '' });
      setMessage('District added.');
      await loadData();
    } catch (err) {
      setError(err.message);
    }
  }

  function logout() {
    localStorage.removeItem('adminToken');
    navigate('/admin/login');
  }

  async function exportUsers() {
    setError('');
    setMessage('');
    setExporting(true);
    try {
      const result = await api.exportUsers();
      const url = URL.createObjectURL(result.blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = result.fileName;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      setMessage('Users export downloaded.');
    } catch (err) {
      setError(err.message || 'Unable to export users. Please try again.');
    } finally {
      setExporting(false);
    }
  }

  return (
    <AppShell admin>
      <section className="admin-layout">
        <FestivalGreetingBanner location="admin" />
        <div className="admin-heading dashboard-hero">
          <div>
            <p className="eyebrow">Admin Dashboard</p>
            <h1>Welding Thozhilalar Sangam registrations</h1>
            <small>Monitor member registrations and manage district WhatsApp links.</small>
          </div>
          <button className="secondary" onClick={logout}>Logout</button>
        </div>

        {message && <div className="notice success">{message}</div>}
        {error && <div className="notice error">{error}</div>}
        <Link to="/admin/website-content" className="button-link secondary">Website Content</Link>
        <a href="#pending-approvals" className="button-link secondary" aria-label={`${dashboard.pendingApprovalCount || 0} pending registrations`}>Pending registrations <strong>{dashboard.pendingApprovalCount || 0}</strong></a>

        <div className="stats-grid">
          <div className="stat-card featured">
            <span>Total Registered Members</span>
            <strong>{dashboard.totalUsers}</strong>
            <small>All submitted registrations</small>
          </div>
          <div className="stat-card">
            <span>ID Cards Ready on Page</span>
            <strong>{readyCards}</strong>
            <small>Visible member ID cards</small>
          </div>
          <div className="stat-card" role="status">
            <span>Pending Admin Approval</span>
            <strong>{dashboard.pendingApprovalCount || 0}</strong>
            <small>New registrations awaiting review</small>
          </div>
          <div className="stat-card">
            <span>Districts</span>
            <strong>{districts.length}</strong>
            <small>WhatsApp groups configured</small>
          </div>
          <div className="stat-card">
            <span>Visible Users</span>
            <strong>{userTotal}</strong>
            <small>{districtLabel(districtFilter) || 'All districts'}</small>
          </div>
          {dashboard.districtCounts.slice(0, 5).map((item) => (
            <div className="stat-card" key={item.district}>
              <span>{districtLabel(item.district)}</span>
              <strong>{item.count}</strong>
              <small>Registered members</small>
            </div>
          ))}
        </div>

        <section className="panel data-panel" id="pending-approvals">
          <div className="section-title"><div><p className="eyebrow">Admin notification</p><h2>Pending Registrations ({dashboard.pendingApprovalCount || 0})</h2></div></div>
          {pendingLoading && <p role="status">Refreshing pending registrations…</p>}
          <div className="pending-list" aria-label="Pending registrations">
            {pendingApprovals.map((member) => <article className="pending-row" key={member.id} data-member-record-id={member.id}>
              <ProtectedImage path={member.profilePhotoPath} ownerId={member.id} adminOnly alt={`${member.name} passport photo`} className="pending-avatar" />
              <strong className="pending-name">{member.name}</strong>
              <span className="pending-phone">{member.phoneNumber}</span>
              <button type="button" className="secondary" onClick={() => openPreview(member.id)}>Preview ID Card</button>
              <button type="button" className="primary" disabled={busyDecisions.includes(member.id)} onClick={() => decideApproval(member.id, 'Approved')}>Accept</button>
              <button type="button" className="secondary" disabled={busyDecisions.includes(member.id)} onClick={() => decideApproval(member.id, 'Rejected')}>Reject</button>
              <button type="button" className="secondary" disabled={busyDecisions.includes(member.id)} onClick={() => decideApproval(member.id, 'Correction requested')}>Request Correction</button>
            </article>)}
            {!pendingLoading && pendingApprovals.length === 0 && <p className="empty">No pending registrations.</p>}
          </div>
          {pendingTotal > 50 && <nav className="member-search__pages" aria-label="Pending registration pages">
            <button type="button" disabled={pendingPage === 1} onClick={() => changePendingPage(pendingPage - 1)}>Previous</button>
            <span>Page {pendingPage} of {Math.ceil(pendingTotal / 50)}</span>
            <button type="button" disabled={pendingPage * 50 >= pendingTotal} onClick={() => changePendingPage(pendingPage + 1)}>Next</button>
          </nav>}
        </section>

        <section className="panel data-panel">
          <div className="section-title">
            <div>
              <p className="eyebrow">Members</p>
              <h2>User List</h2>
            </div>
            <div className="table-actions">
              <Link to="/admin/members/add" className="button-link primary">+ Add Member</Link>
              <select aria-label="District filter" value={districtFilter} onChange={handleFilterChange} disabled={!!bulkProgress}>
                <option value="">All districts</option>
                {districts.map((district) => (
                  <option key={district.id} value={district.name}>
                    {districtLabel(district.name)}
                  </option>
                ))}
              </select>
              <button className="secondary" disabled={exporting} onClick={exportUsers}>
                {exporting ? 'Exporting...' : 'Export Users'}
              </button>
            </div>
          </div>
          <div className="member-search">
            <label htmlFor="admin-member-search"><strong>Search all members</strong></label>
            <input id="admin-member-search" type="search" value={memberSearch} onChange={(event) => { setMemberSearch(event.target.value); setSearchPage(1); }} placeholder="Mobile number, member name, Member ID or district" autoComplete="off" />
            {memberSearch.trim().length === 1 && <p role="status">Enter at least two characters.</p>}
            {searchState.loading && <p role="status">Searching members…</p>}
            {searchState.error && <p role="alert">Search failed: {searchState.error}</p>}
            {memberSearch.trim().length >= 2 && !searchState.loading && !searchState.error && <>
              <p role="status">{searchState.total} matching members</p>
              <div className="member-search__results">{searchState.items.map((member) => <article key={member.id} className="member-search__row">
                <ProtectedImage path={member.profilePhotoPath} ownerId={member.id} adminOnly lazy alt={`${member.name} passport photo`} className="pending-avatar" />
                <div><strong>{member.name}</strong><span>{member.phoneNumber} · {memberIdDisplay(member)}</span></div>
                <div>{districtLabel(member.district)} · {member.posting || 'MEMBER'}<span>{member.approvalStatus}</span></div>
                <Link to={`/admin/users/${member.id}`}>View</Link><button type="button" onClick={() => openPreview(member.id)}>Preview ID Card</button>
              </article>)}</div>
              {searchState.total === 0 && <p>No members found. Check the mobile number, name, Member ID or district.</p>}
              {searchState.total > 20 && <div className="member-search__pages"><button type="button" disabled={searchPage === 1} onClick={() => setSearchPage(searchPage - 1)}>Previous</button><span>Page {searchPage} of {Math.ceil(searchState.total / 20)}</span><button type="button" disabled={searchPage * 20 >= searchState.total} onClick={() => setSearchPage(searchPage + 1)}>Next</button></div>}
            </>}
          </div>
          <div className="district-card-downloads">
            <div><strong>District ID Card downloads</strong><p>{districtFilter ? `${districtApproved.length} approved cards eligible in ${districtLabel(districtFilter)}` : 'Select a district to download approved ID cards.'}</p></div>
            <select aria-label="Select approved member for single ID Card" value={selectedCardId} onChange={(event) => setSelectedCardId(event.target.value)} disabled={!districtFilter || !!bulkProgress}>
              <option value="">Select approved member</option>
              {districtApproved.map((user) => <option key={user.id} value={user.id}>{user.name} · {memberIdDisplay(user)}</option>)}
            </select>
            <button type="button" className="secondary" disabled={!selectedCardId || !!bulkProgress} onClick={() => navigate(`/id-card/${selectedCardId}`)}>Download Single ID Card</button>
            <button type="button" className="primary" disabled={!districtFilter || !districtApproved.length || !!bulkProgress} onClick={downloadDistrictCards}>Download All ID Cards (ZIP)</button>
            {bulkProgress && <><span role="status">Preparing {bulkProgress.done} of {bulkProgress.total} PDFs…</span><button type="button" className="secondary" onClick={() => bulkController.current?.abort()}>Cancel</button></>}
            {districtFilter && !districtApproved.length && <p role="status">No approved ID cards are available in this district.</p>}
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Phone</th>
                  <th>District</th>
                  <th>Posting</th>
                  <th>Member ID</th>
                  <th>Registered</th>
                  <th>ID Card Status</th>
                  <th>Details</th>
                </tr>
              </thead>
              <tbody>
                {users.map((user) => (
                  <tr key={user.id}>
                    <td>{user.name}</td>
                    <td>{user.phoneNumber}</td>
                    <td>{districtLabel(user.district)}</td>
                    <td>{user.posting || 'MEMBER'}</td>
                    <td>{memberIdDisplay(user) || '-'}{user.memberIdDisplayWarning && <small role="status">{user.memberIdDisplayWarning}</small>}</td>
                    <td>{new Date(user.createdAt).toLocaleDateString()}</td>
                    <td><span className="status-pill">{user.idCardStatus}</span></td>
                    <td><Link to={`/admin/users/${user.id}`}>View</Link>{' '}<button type="button" onClick={() => openPreview(user.id)}>Preview ID Card</button></td>
                  </tr>
                ))}
                {users.length === 0 && (
                  <tr>
                    <td colSpan="8" className="empty">No users found.</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          {userTotal > 50 && <nav className="member-search__pages" aria-label="Member list pages">
            <button type="button" disabled={userPage === 1} onClick={() => changeUserPage(userPage - 1)}>Previous</button>
            <span>Page {userPage} of {Math.ceil(userTotal / 50)}</span>
            <button type="button" disabled={userPage * 50 >= userTotal} onClick={() => changeUserPage(userPage + 1)}>Next</button>
          </nav>}
        </section>
        {preview && <div className="quick-card-backdrop" onClick={(event) => { if (event.target === event.currentTarget) closePreview(); }}>
          <section className="quick-card-dialog" role="dialog" aria-modal="true" aria-label="Admin ID Card preview">
            <div className="quick-card-toolbar">
              <div><p className="eyebrow">Admin preview</p><h2>ID Card · Front &amp; Back</h2></div>
              <div className="quick-card-actions">
                {preview.card && <button type="button" className="secondary" onClick={() => navigate(`/admin/users/${preview.id}`, { state: { startEditing: true, quickPreviewReturn: true } })}>Edit</button>}
                {preview.card && !preview.card.isApproved && <button type="button" className="primary" disabled={preview.busy} onClick={() => decidePreview('Approved')}>Approve</button>}
                {preview.card && preview.card.verificationStatus !== 'Rejected' && <button type="button" className="secondary" disabled={preview.busy} onClick={() => decidePreview('Rejected')}>Reject</button>}
                {preview.card && !preview.card.isApproved && preview.card.verificationStatus !== 'Correction requested' && <button type="button" className="secondary" disabled={preview.busy} onClick={() => decidePreview('Correction requested')}>Request Correction</button>}
                <button ref={closeButton} type="button" className="secondary" onClick={closePreview}>Close</button>
              </div>
            </div>
            {preview.loading && <p className="quick-card-state" role="status">Loading ID Card preview…</p>}
            {preview.error && <div className="notice error" role="alert">{preview.error} <button type="button" onClick={() => openPreview(preview.id)}>Retry</button></div>}
            {!preview.loading && !preview.error && !preview.card && <p className="quick-card-state">No ID Card data is available for this member.</p>}
            {preview.card && <div className={`quick-card-content${preview.card.isApproved ? '' : ' quick-card-content--draft'}`}>
              {!preview.card.isApproved && <strong className="quick-card-draft-banner">DRAFT – NOT APPROVED</strong>}
              <MembershipIdCard card={preview.card} />
            </div>}
          </section>
        </div>}

        <section className="panel data-panel">
          <div className="section-title">
            <div>
              <p className="eyebrow">District Operations</p>
              <h2>Manage District WhatsApp Links</h2>
            </div>
          </div>
          <form className="district-create" onSubmit={createDistrict}>
            <input
              required
              placeholder="District name"
              value={newDistrict.name}
              onChange={(event) => setNewDistrict({ ...newDistrict, name: event.target.value })}
            />
            <input
              required
              type="url"
              placeholder="WhatsApp group link"
              value={newDistrict.whatsAppGroupLink}
              onChange={(event) => setNewDistrict({ ...newDistrict, whatsAppGroupLink: event.target.value })}
            />
            <button className="primary">Add</button>
          </form>
          <div className="district-list">
            {districts.map((district) => (
              <div className="district-row" key={district.id}>
                <span>{districtLabel(district.name)}</span>
                <span>{countMap[district.name] || 0} users</span>
                <input
                  value={district.whatsAppGroupLink}
                  onChange={(event) =>
                    setDistricts((current) =>
                      current.map((item) =>
                        item.id === district.id ? { ...item, whatsAppGroupLink: event.target.value } : item
                      )
                    )
                  }
                />
                <button className="secondary" onClick={() => updateDistrict(district)}>Save</button>
              </div>
            ))}
          </div>
        </section>
      </section>
    </AppShell>
  );
}
