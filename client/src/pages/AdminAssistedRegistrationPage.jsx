import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import AppShell from '../components/AppShell.jsx';
import { api } from '../api/client.js';
import { normalizeMobile, MOBILE_PATTERN } from '../api/mobile.js';
import { dobToIso, formatDobInput } from '../api/dob.js';
import { validAadhaarNumber, AADHAAR_HINT } from '../api/aadhaarNumber.js';
import { inspectImage } from '../api/imageSuitability.js';
import { districtLabel } from '../api/districtLabel.js';

const initial = {
  name: '', phoneNumber: '', password: '', confirmPassword: '', dateOfBirth: '', gender: '',
  bloodGroup: '', fatherName: '', permanentAddress: '', pincode: '', district: '',
  occupation: '', posting: 'MEMBER', aadhaarNumber: '', profilePhoto: null,
  assistedVerificationMethod: 'Admin offline', assistedVerificationReason: '', consentAccepted: false
};

export default function AdminAssistedRegistrationPage() {
  const submitting = useRef(false);
  const formRef = useRef(null);
  const [form, setForm] = useState(initial);
  const [districts, setDistricts] = useState([]);
  const [otpEnabled, setOtpEnabled] = useState(false);
  const [otp, setOtp] = useState('');
  const [verificationToken, setVerificationToken] = useState('');
  const [photoUrl, setPhotoUrl] = useState('');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [created, setCreated] = useState(null);
  const [fieldError, setFieldError] = useState(null);
  function showIssue(field, message) {
    setError(message); setFieldError({ field, message });
    requestAnimationFrame(() => {
      const target = formRef.current?.elements?.namedItem(field);
      target?.focus?.(); target?.scrollIntoView?.({ block: 'center', behavior: 'smooth' });
    });
  }
  const fieldIssue = (field) => fieldError?.field === field
    ? <small className="registration-field-error" role="alert">{fieldError.message}</small> : null;

  useEffect(() => {
    api.getDistricts().then(setDistricts).catch((err) => setError(err.message));
    api.getRegistrationOptions().then((options) => setOtpEnabled(options.otpEnabled === true)).catch(() => {});
  }, []);
  useEffect(() => () => { if (photoUrl) URL.revokeObjectURL(photoUrl); }, [photoUrl]);

  function update(event) {
    const { name, value, type, checked } = event.target;
    if (fieldError?.field === name) setFieldError(null);
    setForm((current) => ({ ...current, [name]: type === 'checkbox' ? checked : name === 'dateOfBirth' ? formatDobInput(value) : value }));
    if (['name', 'phoneNumber', 'assistedVerificationMethod'].includes(name)) { setVerificationToken(''); setOtp(''); }
    setError('');
  }

  async function choosePhoto(file) {
    if (!file) return;
    setError('');
    setForm((current) => ({ ...current, profilePhoto: null }));
    if (file.size > 3 * 1024 * 1024) { setError('Passport photo must be 3 MB or less.'); return; }
    try {
      const result = await inspectImage(file, 'passport');
      if (result.error) { setError(result.error); return; }
      setForm((current) => ({ ...current, profilePhoto: file }));
      setPhotoUrl(URL.createObjectURL(file));
    } catch { setError('Could not read the member photo. Choose a JPEG, PNG, or WebP image.'); }
  }

  async function sendOtp() {
    const phone = normalizeMobile(form.phoneNumber);
    if (!phone || !form.name.trim()) { setError('Enter the member name and a valid mobile number first.'); return; }
    setBusy(true); setError('');
    try {
      const result = await api.sendOtp({ name: form.name.trim(), phoneNumber: phone });
      setForm((current) => ({ ...current, phoneNumber: phone }));
      setMessage(result.developmentOtp ? `Demo OTP: ${result.developmentOtp}` : 'SMS OTP sent to the member. A basic phone can receive it.');
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }

  async function verifyOtp() {
    const phone = normalizeMobile(form.phoneNumber);
    if (!phone || !/^\d{6}$/.test(otp.trim())) { setError('Enter the six-digit SMS code.'); return; }
    setBusy(true); setError('');
    try {
      const result = await api.verifyOtp({ phoneNumber: phone, otp: otp.trim() });
      setVerificationToken(result.verificationToken);
      setMessage('Mobile number verified by SMS OTP.');
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }

  async function submit(event) {
    event.preventDefault();
    if (submitting.current) return;
    setError(''); setMessage('');
    const phone = normalizeMobile(form.phoneNumber);
    const dateOfBirth = dobToIso(form.dateOfBirth);
    if (!phone) { showIssue('phoneNumber', 'Enter a valid Indian mobile number / சரியான கைபேசி எண்ணை உள்ளிடவும்.'); return; }
    if (!dateOfBirth) { showIssue('dateOfBirth', 'Enter a valid past date of birth in DD-MM-YYYY / சரியான பிறந்த தேதியை உள்ளிடவும்.'); return; }
    if (form.password.length < 8 || form.password !== form.confirmPassword) { showIssue('confirmPassword', 'Password must be eight characters and match its confirmation / கடவுச்சொல் பொருந்த வேண்டும்.'); return; }
    if (!form.profilePhoto) { showIssue('profilePhoto', 'A clear passport size member photo is required / தெளிவான உறுப்பினர் புகைப்படம் தேவை.'); return; }
    if (form.aadhaarNumber && !validAadhaarNumber(form.aadhaarNumber)) { showIssue('aadhaarNumber', AADHAAR_HINT); return; }
    if (!form.consentAccepted) { showIssue('consentAccepted', 'Confirm member consent / உறுப்பினரின் ஒப்புதலை உறுதிப்படுத்தவும்.'); return; }
    if (form.assistedVerificationMethod === 'SMS OTP' && !verificationToken) { showIssue('otp', 'Verify the SMS OTP before submitting / ஒருமுறை கடவுச்சொல்லைச் சரிபார்க்கவும்.'); return; }
    if (form.assistedVerificationMethod === 'Admin offline' && form.assistedVerificationReason.trim().length < 10) {
      showIssue('assistedVerificationReason', 'Record at least ten characters explaining the offline mobile check / நேரடி சரிபார்ப்பு காரணத்தை எழுதவும்.'); return;
    }
    submitting.current = true; setBusy(true);
    try {
      const checked = await inspectImage(form.profilePhoto, 'passport');
      if (checked.error) { showIssue('profilePhoto', checked.error); return; }
      const body = new FormData();
      for (const key of ['name', 'password', 'bloodGroup', 'fatherName', 'permanentAddress', 'pincode', 'district',
        'gender', 'occupation', 'posting', 'aadhaarNumber', 'assistedVerificationMethod', 'assistedVerificationReason']) {
        body.append(key, form[key]);
      }
      body.append('username', phone);
      body.append('phoneNumber', phone);
      body.append('dateOfBirth', dateOfBirth);
      body.append('profilePhoto', form.profilePhoto);
      body.append('consentAccepted', 'true');
      if (verificationToken && form.assistedVerificationMethod === 'SMS OTP') body.append('verificationToken', verificationToken);
      const result = await api.adminAssistedRegister(body);
      setCreated(result);
      setForm((current) => ({ ...current, password: '', confirmPassword: '', aadhaarNumber: '' }));
      setMessage('Member registered. Approval is still required before the ID card is valid.');
    } catch (err) {
      if (err.code === 'otp_expired') { setVerificationToken(''); setOtp(''); }
      if (err.field) showIssue(err.field, err.message);
      else setError(err.code === 'mobile_already_registered' ? 'This mobile number is already registered. Search the member list before retrying / இந்த கைபேசி எண் ஏற்கெனவே பதிவு செய்யப்பட்டுள்ளது. மீண்டும் முயல்வதற்கு முன் உறுப்பினர் பட்டியலில் தேடவும்.' : err.message);
    }
    finally { submitting.current = false; setBusy(false); }
  }

  return <AppShell admin><section className="workspace admin-assisted-registration">
    <div className="panel form-panel">
      <Link to="/admin/dashboard" className="back-link">Back to Members Management</Link>
      <div className="form-heading"><p className="eyebrow">Members Management</p>
        <h1>Admin Assisted Registration / நிர்வாகி மூலம் உறுப்பினர் பதிவு</h1>
        <p>Enter the member's own mobile number and details. Approval remains a separate admin step.</p></div>
      {message && <div className="notice success" role="status">{message}</div>}
      {error && <div className="notice error" role="alert">{error}</div>}
      {created ? <div className="done-card"><h2>Registration pending approval</h2>
        <p>Member ID: <strong>{created.memberId}</strong></p>
        <p>Mobile verification: {created.mobileVerified ? 'SMS OTP verified' : 'Admin offline check recorded; OTP was not claimed.'}</p>
        <div className="id-actions"><Link to={`/admin/users/${created.userId}`} className="button-link primary">View Member</Link>
          <Link to="/admin/dashboard" className="button-link secondary">Open approval queue</Link></div>
      </div> : <form ref={formRef} className="registration-form" onSubmit={submit} onInvalid={(event) => { if (event.target.name && !fieldError) showIssue(event.target.name, `Check ${event.target.name} / இந்த விவரத்தை சரிபார்க்கவும்.`); }}>
        <div className="form-section"><div className="section-kicker">Member identity and access</div><div className="form-grid two">
          <label><span>Member name / பெயர்</span><input required maxLength={100} name="name" value={form.name} onChange={update} />{fieldIssue('name')}</label>
          <label><span>Mobile number / கைபேசி எண்</span><input required inputMode="numeric" pattern={MOBILE_PATTERN} name="phoneNumber" value={form.phoneNumber} onChange={update} />{fieldIssue('phoneNumber')}</label>
          <label><span>Initial password to give the member securely</span><input required type="password" minLength={8} name="password" autoComplete="new-password" value={form.password} onChange={update} /></label>
          <label><span>Confirm password</span><input required type="password" minLength={8} name="confirmPassword" autoComplete="new-password" value={form.confirmPassword} onChange={update} />{fieldIssue('confirmPassword')}</label>
        </div></div>
        <div className="form-section"><div className="section-kicker">Personal details</div><div className="form-grid two">
          <label><span>Date of birth (DD-MM-YYYY)</span><input required name="dateOfBirth" inputMode="numeric" placeholder="DD-MM-YYYY" maxLength={10} value={form.dateOfBirth} onChange={update} />{fieldIssue('dateOfBirth')}</label>
          <label><span>Gender (optional)</span><select name="gender" value={form.gender} onChange={update}><option value="">Not provided</option>{['Female', 'Male', 'Other', 'Prefer not to say'].map((value) => <option key={value}>{value}</option>)}</select></label>
          <label><span>Blood group</span><select required name="bloodGroup" value={form.bloodGroup} onChange={update}><option value="">Select</option>{['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'].map((value) => <option key={value}>{value}</option>)}</select></label>
          <label><span>Father name</span><input required name="fatherName" value={form.fatherName} onChange={update} /></label>
          <label><span>Occupation (optional)</span><input maxLength={100} name="occupation" value={form.occupation} onChange={update} /></label>
          <label><span>Posting / responsibility</span><input maxLength={60} name="posting" value={form.posting} onChange={update} /></label>
        </div></div>
        <div className="form-section"><div className="section-kicker">Address and documents</div><div className="form-grid two">
          <label className="wide"><span>Full residential address</span><textarea required maxLength={500} name="permanentAddress" value={form.permanentAddress} onChange={update} />{fieldIssue('permanentAddress')}</label>
          <label><span>Six-digit pincode</span><input required inputMode="numeric" pattern="[0-9]{6}" maxLength={6} name="pincode" value={form.pincode} onChange={update} /></label>
          <label><span>District</span><select required name="district" value={form.district} onChange={update}><option value="">Select district</option>{districts.map((district) => <option key={district.id} value={district.name}>{districtLabel(district.name)}</option>)}</select>{fieldIssue('district')}</label>
          <label><span>Aadhaar number (optional)</span><input name="aadhaarNumber" inputMode="numeric" autoComplete="off" maxLength={12} value={form.aadhaarNumber} onChange={update} /><small>{AADHAAR_HINT}</small></label>
          <label><span>Passport size member photo</span><input required={!form.profilePhoto} type="file" name="profilePhoto" accept="image/jpeg,image/png,image/webp" onChange={(event) => choosePhoto(event.target.files?.[0])} />{fieldIssue('profilePhoto')}{photoUrl && <img className="upload-preview" src={photoUrl} alt="Selected member photo" />}</label>
        </div></div>
        <div className="form-section"><div className="section-kicker">Mobile check and consent</div>
          <label><span>Verification method</span><select name="assistedVerificationMethod" value={form.assistedVerificationMethod} onChange={update}>
            <option value="Admin offline">Admin offline check</option>{otpEnabled && <option value="SMS OTP">SMS OTP on the member's basic phone</option>}</select></label>
          {form.assistedVerificationMethod === 'SMS OTP' ? <div className="form-grid two">
            <button type="button" className="secondary" disabled={busy} onClick={sendOtp}>Send SMS OTP</button>
            <label><span>Six-digit OTP</span><input name="otp" inputMode="numeric" maxLength={6} value={otp} onChange={(event) => { setOtp(event.target.value); setVerificationToken(''); setFieldError(null); }} />{fieldIssue('otp')}</label>
            <button type="button" className="secondary" disabled={busy || !otp || !!verificationToken} onClick={verifyOtp}>{verificationToken ? 'OTP verified' : 'Verify OTP'}</button>
          </div> : <label><span>Reason for admin offline mobile check</span><textarea required minLength={10} maxLength={300} name="assistedVerificationReason" value={form.assistedVerificationReason} onChange={update} placeholder="Describe how the member supplied or confirmed this mobile number." /><small>Recorded with the administrator ID. This does not claim SMS OTP verification.</small>{fieldIssue('assistedVerificationReason')}</label>}
          <label className="check-row"><input required type="checkbox" name="consentAccepted" checked={form.consentAccepted} onChange={update} /><span>I confirm the member has consented to registration and the supplied details and photo.</span></label>{fieldIssue('consentAccepted')}
        </div>
        <button className="primary" disabled={busy} aria-busy={busy}>{busy ? 'Submitting…' : 'Add Member for Approval'}</button>
      </form>}
    </div>
  </section></AppShell>;
}
