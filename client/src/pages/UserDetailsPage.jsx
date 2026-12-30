import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import AppShell from '../components/AppShell.jsx';
import MembershipIdCard, { downloadIdCard, downloadIdCardPng } from '../components/MembershipIdCard.jsx';
import { api, privateImage } from '../api/client.js';
import { memberIdDisplay } from '../api/memberId.js';
import ProtectedImage from '../components/ProtectedImage.jsx';
import { normalizeMobile, MOBILE_PATTERN } from '../api/mobile.js';
import PhotoCropper from '../components/PhotoCropper.jsx';
import { inspectImage } from '../api/imageSuitability.js';
import { isoToDob } from '../api/dob.js';
import { districtLabel } from '../api/districtLabel.js';

const editableFields = ['name', 'phoneNumber', 'location', 'posting', 'dateOfBirth', 'bloodGroup', 'fatherName', 'permanentAddress', 'pincode', 'district'];
const editValues = (member) => Object.fromEntries(editableFields.map((field) => [field,
  field === 'dateOfBirth' ? (member[field] || '').slice(0, 10) : field === 'posting' ? member.posting || 'MEMBER' : member[field] || ''
]));

export default function UserDetailsPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const cardRef = useRef(null);
  const [user, setUser] = useState(null);
  const [card, setCard] = useState(null);
  const [error, setError] = useState('');
  const [downloadMessage, setDownloadMessage] = useState('');
  const [downloadError, setDownloadError] = useState('');
  const [downloading, setDownloading] = useState(false);
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState(null);
  const [districts, setDistricts] = useState([]);
  const [saving, setSaving] = useState(false);
  const [editorSaving, setEditorSaving] = useState(false);
  const [message, setMessage] = useState('');
  const [cropFile, setCropFile] = useState(null);
  const [aadhaarPassword, setAadhaarPassword] = useState('');
  const [aadhaarNumber, setAadhaarNumber] = useState('');
  const [aadhaarError, setAadhaarError] = useState('');
  const [revealingAadhaar, setRevealingAadhaar] = useState(false);
  const aadhaarRequest = useRef(null);

  useEffect(() => {
    const hide = () => {
      aadhaarRequest.current?.abort();
      setAadhaarNumber('');
      setAadhaarPassword('');
      setRevealingAadhaar(false);
    };
    const hideWhenInactive = () => { if (document.hidden) hide(); };
    window.addEventListener('pagehide', hide);
    document.addEventListener('visibilitychange', hideWhenInactive);
    return () => {
      hide();
      window.removeEventListener('pagehide', hide);
      document.removeEventListener('visibilitychange', hideWhenInactive);
    };
  }, [id]);

  async function showAadhaar(event) {
    event.preventDefault();
    if (!aadhaarPassword || revealingAadhaar) return;
    const controller = new AbortController();
    aadhaarRequest.current = controller;
    const password = aadhaarPassword;
    setAadhaarPassword('');
    setAadhaarError('');
    setRevealingAadhaar(true);
    try {
      const result = await api.revealAdminAadhaar(id, password, controller.signal);
      if (!controller.signal.aborted) setAadhaarNumber({ memberId: id, number: result.aadhaarNumber });
    } catch (err) {
      if (!controller.signal.aborted) setAadhaarError(err.message);
    } finally {
      if (aadhaarRequest.current === controller) aadhaarRequest.current = null;
      setRevealingAadhaar(false);
    }
  }

  useEffect(() => {
    api.adminUserDetails(id).then(async (member) => {
      setUser(member);
      if (location.state?.startEditing) {
        setDistricts(await api.getDistricts());
        setForm(editValues(member));
        setEditing(true);
      }
    }).catch((err) => setError(err.message));
    api.idCard(id).then(setCard).catch(() => {});
  }, [id]);

  async function startEditing() {
    setError(''); setMessage('');
    try {
      setDistricts(await api.getDistricts());
      setForm(editValues(user));
      setEditing(true);
    } catch (err) { setError(err.message); }
  }

  async function saveChanges(event) {
    event.preventDefault();
    setError(''); setMessage('');
    const phone = normalizeMobile(form.phoneNumber);
    if (!phone) { setError('Enter a valid Indian mobile number.'); return; }
    const posting = form.posting.trim();
    if (!posting || posting.length > 60) { setError('Posting must be 1 to 60 characters.'); return; }
    if (!/^\d{6}$/.test(form.pincode.trim())) { setError('Pincode must be 6 digits.'); return; }
    if (!form.dateOfBirth || form.dateOfBirth >= new Date().toISOString().slice(0, 10)) {
      setError('A valid date of birth is required.'); return;
    }
    setSaving(true);
    let saved = false;
    try {
      await api.adminUpdateUser(id, { ...form, phoneNumber: phone, posting });
      saved = true;
      if (location.state?.quickPreviewReturn) {
        navigate('/admin/dashboard', { replace: true, state: { previewMemberId: id } });
        return;
      }
      setEditing(false); setForm(null); setCard(null);
      const [updated, updatedCard] = await Promise.all([api.adminUserDetails(id), api.idCard(id)]);
      setUser(updated); setCard(updatedCard);
      setMessage('Member details saved successfully. The ID card preview is updated.');
    } catch (err) { setError(saved ? `Changes were saved, but refresh failed. Reload this page. ${err.message}` : err.message); }
    finally { setSaving(false); }
  }

  async function handleDownload() {
    setDownloading(true);
    setDownloadMessage('');
    setDownloadError('');
    setError('');
    try {
      const result = await downloadIdCard(cardRef.current, memberIdDisplay(card || user));
      setDownloadMessage(
        result?.type === 'png'
          ? 'PDF download failed. Separate front and back PNG files were downloaded instead.'
          : 'Both sides of your ID card downloaded successfully.'
      );
    } catch (err) {
      setDownloadError(`ID card download failed. Please try again. ${err.message || ''}`.trim());
    } finally {
      setDownloading(false);
    }
  }

  async function handlePng(side) {
    setDownloading(true); setDownloadError(''); setDownloadMessage('');
    try {
      await downloadIdCardPng(cardRef.current, memberIdDisplay(card || user), side);
      setDownloadMessage(`${side === 'front' ? 'Front' : 'Back'} PNG downloaded at print resolution.`);
    } catch (err) { setDownloadError(err.message); }
    finally { setDownloading(false); }
  }

  async function setApproval(decision) {
    setError('');
    try {
      const note = decision === 'Correction requested' ? window.prompt('What should the member correct?', 'Please provide clearer documents.') : '';
      if (note === null) return;
      await api.decideMemberApproval(id, decision, note);
      const [updatedUser, updatedCard] = await Promise.all([api.adminUserDetails(id), api.idCard(id)]);
      setUser(updatedUser);
      setCard(updatedCard);
      setMessage(`Member approval status: ${decision}.`);
    } catch (err) { setError(err.message || 'Unable to update member approval.'); }
  }

  async function replacePhoto(photo) {
    const check = await inspectImage(photo, 'passport');
    if (check.error) { setError(check.error); return; }
    setSaving(true); setError('');
    try {
      await api.adminReplacePhoto(id, photo);
      const [updated, updatedCard] = await Promise.all([api.adminUserDetails(id), api.idCard(id)]);
      setUser(updated); setCard(updatedCard); setCropFile(null);
      setMessage('Passport photo updated in profile and ID card. Review suitability before approval.');
    } catch (err) { setError(err.message); }
    finally { setSaving(false); }
  }

  async function cropCurrentPhoto() {
    setError('');
    try {
      const blob = await privateImage(user.profilePhotoPath, id, true);
      const extension = blob.type === 'image/png' ? 'png' : blob.type === 'image/webp' ? 'webp' : 'jpg';
      setCropFile(new File([blob], `current-passport.${extension}`, { type: blob.type }));
    } catch { setError('Unable to open the current private photo. Choose a replacement photo.'); }
  }

  async function reviewDocument(kind, status) {
    const correction = status === 'Correction requested' ? window.prompt('Correction requested from member (no Aadhaar number):', 'Please provide a clearer image.') : '';
    if (correction === null) return;
    try {
      await api.adminReviewDocument(id, { kind, status, correction });
      setUser(await api.adminUserDetails(id));
      setMessage('Document review saved.');
    } catch (err) { setError(err.message); }
  }

  async function toggleDistrictEditor() {
    if (!user || editorSaving) return;
    const enabled = !user.districtContentEditorDistrict;
    if (!window.confirm(`${enabled ? 'Grant' : 'Revoke'} District Content Editor access for ${user.name} in ${districtLabel(user.district)}?`)) return;
    setEditorSaving(true); setError('');
    try {
      await api.adminSetDistrictEditor(id, enabled);
      setUser(await api.adminUserDetails(id));
      setMessage(enabled ? 'District Content Editor access granted.' : 'District Content Editor access revoked.');
    } catch (err) { setError(err.message); }
    finally { setEditorSaving(false); }
  }

  return (
    <AppShell admin>
      <section className="details-wrap">
        {downloadError && <div className="notice error" role="alert">{downloadError}</div>}
        <Link to="/admin/dashboard" className="back-link">Back to dashboard</Link>
        {error && <div className="notice error">{error}</div>}
        {message && <div className="notice success" role="status">{message}</div>}
        {downloadMessage && <div className="notice success">{downloadMessage}</div>}
        {user && (
          <div className="panel details-panel">
            <div className="section-title">
              <div>
                <p className="eyebrow">Member details</p>
                <h1>{user.name}</h1>
              </div>
              <span className="district-pill">{districtLabel(user.district)}</span>
            </div>
            <div className="district-editor-grant"><strong>District Content Editor</strong><span>{user.districtContentEditorDistrict ? `Authorized for ${districtLabel(user.districtContentEditorDistrict)}` : 'No editing permission'}</span><button type="button" className="secondary" disabled={editorSaving || (!user.districtContentEditorDistrict && user.idCardStatus !== 'Ready')} onClick={toggleDistrictEditor}>{editorSaving ? 'Saving…' : user.districtContentEditorDistrict ? 'Revoke access' : 'Grant access'}</button></div>

            {editing && form && (
              <form className="registration-form" onSubmit={saveChanges}>
                <div className="form-heading"><h2>Edit member details</h2><small>Member ID, dates, approval, consent, documents, and signatures are preserved.</small></div>
                <div className="form-grid two">
                  <label><span>Name</span><input required maxLength={100} name="name" value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} /></label>
                  <label><span>Mobile Number</span><input required name="phoneNumber" inputMode="numeric" pattern={MOBILE_PATTERN} value={form.phoneNumber} onChange={(event) => setForm({ ...form, phoneNumber: event.target.value })} /></label>
                  <label><span>Location (legacy, optional)</span><input maxLength={150} name="location" value={form.location || ''} onChange={(event) => setForm({ ...form, location: event.target.value })} /></label>
                  <label><span>Posting / Responsibility</span><input required name="posting" maxLength={60} value={form.posting} onChange={(event) => setForm({ ...form, posting: event.target.value })} /></label>
                  <label><span>Aadhaar Number (masked, read only)</span><input readOnly value={user.aadhaarNumberMasked || (user.aadhaarPhotoPath ? 'Legacy image on file' : 'Not Provided')} autoComplete="off" /></label>
                  <label><span>Date of Birth</span><input required type="date" name="dateOfBirth" value={form.dateOfBirth} onChange={(event) => setForm({ ...form, dateOfBirth: event.target.value })} /></label>
                  <label><span>Blood Group</span><select required name="bloodGroup" value={form.bloodGroup} onChange={(event) => setForm({ ...form, bloodGroup: event.target.value })}><option value="">Select blood group</option>{['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'].map((group) => <option key={group} value={group}>{group}</option>)}</select></label>
                  <label><span>Father Name</span><input required maxLength={100} name="fatherName" value={form.fatherName} onChange={(event) => setForm({ ...form, fatherName: event.target.value })} /></label>
                  <label className="wide"><span>Permanent Address</span><textarea required maxLength={500} name="permanentAddress" value={form.permanentAddress} onChange={(event) => setForm({ ...form, permanentAddress: event.target.value })} /></label>
                  <label><span>Pincode</span><input required name="pincode" inputMode="numeric" pattern="[0-9]{6}" value={form.pincode} onChange={(event) => setForm({ ...form, pincode: event.target.value })} /></label>
                  <label><span>District</span><select required name="district" value={form.district} onChange={(event) => setForm({ ...form, district: event.target.value })}><option value="">Select district</option>{districts.map((district) => <option key={district.id} value={district.name}>{districtLabel(district.name)}</option>)}</select></label>
                </div>
                <div className="detail-actions"><button className="primary" disabled={saving}>{saving ? 'Saving...' : 'Save Changes'}</button><button type="button" className="secondary" disabled={saving} onClick={() => { setEditing(false); setForm(null); setError(''); }}>Cancel</button></div>
              </form>
            )}

            <div className="details-grid">
              <Detail label="Username / பயனர் பெயர்" value={user.username} />
              <Detail label="Phone Number / தொலைபேசி எண்" value={user.phoneNumber} />
              <Detail label="Location / இடம்" value={user.location} />
              <Detail label="Date of Birth / பிறந்த தேதி" value={isoToDob(user.dateOfBirth)} />
              <Detail label="Blood Group / இரத்த வகை" value={user.bloodGroup} />
              <Detail label="Father Name / தந்தை பெயர்" value={user.fatherName} />
              <Detail label="Pincode / அஞ்சல் குறியீடு" value={user.pincode} />
              <Detail label="ID Card Status" value={user.idCardStatus} />
              <Detail label="Status" value={user.status || 'Active Member'} />
              <Detail label="Posting / Responsibility" value={user.posting || 'MEMBER'} />
              <div className="aadhaar-reveal">
                <Detail label={aadhaarNumber?.memberId === id ? 'Aadhaar Number (visible)' : 'Aadhaar Number (masked)'} value={(aadhaarNumber?.memberId === id ? aadhaarNumber.number : '') || user.aadhaarNumberMasked || (user.aadhaarPhotoPath ? 'Legacy image on file' : 'Not Provided')} />
                {user.aadhaarNumberMasked && (aadhaarNumber?.memberId === id ?
                  <button type="button" onClick={() => setAadhaarNumber('')}>Hide Aadhaar Number</button> :
                  <form onSubmit={showAadhaar} autoComplete="off">
                    <label>Confirm admin password to view full number
                      <input type="password" value={aadhaarPassword} onChange={(event) => setAadhaarPassword(event.target.value)} autoComplete="off" required />
                    </label>
                    <button type="submit" disabled={revealingAadhaar}>{revealingAadhaar ? 'Checking…' : 'Show Aadhaar Number'}</button>
                  </form>)}
                {aadhaarError && <p role="alert">{aadhaarError}</p>}
              </div>
              <Detail label="Verification Status" value={user.verificationStatus || 'Pending'} />
              <Detail label="Registration source" value={user.registrationSource || 'Public'} />
              {user.districtWhatsAppFollowUpRequired && <Detail label="District WhatsApp group" value="Office follow-up required after review" />}
              {user.registrationSource === 'Admin Assisted' && <>
                <Detail label="Registered by admin" value={user.registeredByAdminId} />
                <Detail label="Mobile check method" value={user.mobileVerificationMethod} />
                <Detail label="Offline check reason" value={user.mobileVerificationReason} wide />
                <Detail label="Gender" value={user.gender} />
                <Detail label="Occupation" value={user.occupation} />
              </>}
              <Detail label="Approval decision by" value={user.approvalDecidedBy} />
              <Detail label="Approval decision at" value={user.approvalDecidedAt ? new Date(user.approvalDecidedAt).toLocaleString() : ''} />
              <Detail label="Approved for VERIFIED badge" value={card?.isApproved ? 'Yes' : 'No'} />
              <Detail label="Consent Accepted" value={user.consentAccepted ? 'Yes' : 'No'} />
              <Detail label="Member ID" value={memberIdDisplay(user) || 'Awaiting assignment'} />
              {memberIdDisplay(user) !== user.memberId && <Detail label="Original printed Member ID" value={user.memberId} />}
              <Detail label="Permanent Address / நிரந்தர முகவரி" value={user.permanentAddress} wide />
            </div>

            {user.memberIdDisplayWarning && <div className="notice error" role="status">{user.memberIdDisplayWarning}</div>}
            <div className="detail-actions">
              {!editing && <button className="secondary" type="button" onClick={startEditing}>Edit</button>}
              {!card?.isApproved && <button className="secondary" type="button" onClick={() => setApproval('Approved')}>Approve member</button>}
              {!card?.isApproved && <button className="secondary" type="button" onClick={() => setApproval('Rejected')}>Reject</button>}
              {!card?.isApproved && <button className="secondary" type="button" onClick={() => setApproval('Correction requested')}>Request correction</button>}
              {card?.isApproved && <button className="secondary" type="button" onClick={() => setApproval('Rejected')}>Revoke approval</button>}
              <Link to={`/id-card/${user.id}`} className="button-link primary">View ID Card</Link>
              <button className="secondary" disabled={!card || downloading} onClick={handleDownload}>
                {downloading ? 'Preparing Download...' : 'Download ID Card'}
              </button>
              {card?.isApproved && <>
                <button className="secondary" disabled={downloading} onClick={() => handlePng('front')}>Download Front PNG</button>
                <button className="secondary" disabled={downloading} onClick={() => handlePng('back')}>Download Back PNG</button>
                <button className="secondary" onClick={() => window.print()}>Print ID Card</button>
              </>}
            </div>

            <div className="photo-grid">
              <figure>
                {user.aadhaarPhotoPath && <ProtectedImage path={user.aadhaarPhotoPath} ownerId={user.id} adminOnly alt="Legacy Aadhaar upload" />}
                <figcaption>{user.aadhaarPhotoPath ? `Legacy Aadhaar card photo · ${user.aadhaarReviewStatus || 'Needs review'}` : user.aadhaarNumberMasked ? 'Aadhaar number on file · format and checksum validated' : 'No Aadhaar number or image recorded'}</figcaption>
                {user.aadhaarPhotoPath && !user.aadhaarNumberMasked && <button type="button" onClick={() => reviewDocument('aadhaar', 'Accepted')}>Accept</button>}
                {user.aadhaarPhotoPath && !user.aadhaarNumberMasked && <button type="button" onClick={() => reviewDocument('aadhaar', 'Correction requested')}>Request correction</button>}
              </figure>
              <figure>
                <ProtectedImage path={user.profilePhotoPath} ownerId={user.id} adminOnly alt="Passport size upload" />
                <figcaption>Passport Size Photo · {user.profilePhotoReviewStatus || 'Needs review'}</figcaption>
                <button type="button" onClick={cropCurrentPhoto}>Crop current photo</button>
                <label>Crop / Replace Photo<input type="file" accept="image/jpeg,image/png,image/webp" onChange={(event) => setCropFile(event.target.files?.[0] || null)} /></label>
                <button type="button" onClick={() => reviewDocument('profile', 'Accepted')}>Accept</button>
                <button type="button" onClick={() => reviewDocument('profile', 'Correction requested')}>Request correction</button>
              </figure>
            </div>
            {cropFile && <PhotoCropper file={cropFile} onSave={replacePhoto} onCancel={() => setCropFile(null)} />}
            {user.documentCorrectionRequest && <div className="notice error" role="status">Correction requested: {user.documentCorrectionRequest}</div>}

            {card && (
              <div className="admin-id-preview">
                <div className="section-title">
                  <div>
                    <p className="eyebrow">ID Card Preview</p>
                    <h2>Membership card</h2>
                  </div>
                </div>
                <MembershipIdCard ref={cardRef} card={card} />
              </div>
            )}
          </div>
        )}
      </section>
    </AppShell>
  );
}

function Detail({ label, value, wide = false }) {
  return (
    <div className={wide ? 'detail wide' : 'detail'}>
      <span>{label}</span>
      <strong>{value || '-'}</strong>
    </div>
  );
}
