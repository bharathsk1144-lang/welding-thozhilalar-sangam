import { resolveApiBase } from './baseUrl.js';
import { notifyStatisticsChanged } from './statistics.js';
const API_BASE_URL = resolveApiBase(import.meta.env.VITE_API_BASE_URL, window.location);
export const FILE_BASE_URL = API_BASE_URL.replace(/\/api\/?$/, '');
export const aboutMemberPhotoUrl = (path) => path?.startsWith('/images/about-members/') ? path : `${FILE_BASE_URL}${path || ''}`;

export function fileUrl(path) {
  if (!path) return '';
  if (/^https?:\/\//i.test(path)) return path;
  return `${FILE_BASE_URL}${path.startsWith('/') ? path : `/${path}`}`;
}

function authHeaders() {
  const token = localStorage.getItem('adminToken');
  return token ? { Authorization: `Bearer ${token}` } : {};
}

export function memberHeaders(id, adminOnly = false) {
  let session;
  try { session = JSON.parse(localStorage.getItem('wtsUser') || 'null'); } catch { session = null; }
  const member = sessionStorage.getItem('wtsUserToken');
  const admin = localStorage.getItem('adminToken');
  const token = adminOnly ? admin : session?.userId === id ? member || admin : admin || member;
  return token ? { Authorization: `Bearer ${token}` } : {};
}

export async function privateImage(path, ownerId, adminOnly, signal) {
  // Never send session tokens to arbitrary URLs supplied through stored data.
  if (!/^\/uploads\/[^/\\?#:]+$/.test(path || '')) throw new Error('Image unavailable');
  const response = await fetch(fileUrl(path), { headers: memberHeaders(ownerId, adminOnly), signal, cache: 'no-store' });
  if (!response.ok || !response.headers.get('content-type')?.startsWith('image/')) throw new Error('Image unavailable');
  return response.blob();
}

export async function privateOfficerSignature(officer, ownerId, signal) {
  if (!ownerId || !['president', 'secretary', 'treasurer'].includes(officer)) throw new Error('Signature unavailable');
  const response = await fetch(`${API_BASE_URL}/users/${encodeURIComponent(ownerId)}/officer-signatures/${officer}`, {
    headers: memberHeaders(ownerId), signal, cache: 'no-store'
  });
  if (!response.ok || response.headers.get('content-type')?.split(';')[0] !== 'image/png') throw new Error('Signature unavailable');
  return response.blob();
}

export async function downloadPrivateDocument(path) {
  if (!/^\/uploads\/[^/\\?#:]+$/.test(path || '')) throw new Error('Document unavailable');
  const response = await fetch(fileUrl(path), { headers: memberHeaders(null, true), cache: 'no-store' });
  if (!response.ok) throw new Error('Document unavailable. Please login as admin and try again.');
  const url = URL.createObjectURL(await response.blob());
  const link = document.createElement('a');
  link.href = url; link.download = path.split('/').pop();
  document.body.appendChild(link); link.click(); link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const publicCache = new Map();
let publicCacheVersion = 0;
const publicPaths = new Set(['/districts', '/website-content', '/about-members', '/district-officers']);

async function request(path, options = {}) {
  const method = options.method || 'GET';
  const cacheable = method === 'GET' && !options.signal && !options.headers &&
    !localStorage.getItem('adminToken') &&
    (publicPaths.has(path) || path.startsWith('/district-content/posts?'));
  if (cacheable) {
    const entry = publicCache.get(path);
    if (entry?.expires > Date.now()) return entry.data;
    if (entry?.promise) return entry.promise;
    const version = publicCacheVersion;
    const promise = requestUncached(path, options).then((data) => {
      if (version === publicCacheVersion) publicCache.set(path, { data, expires: Date.now() + 60_000 });
      return data;
    }).catch((error) => { if (version === publicCacheVersion) publicCache.delete(path); throw error; });
    publicCache.set(path, { promise });
    return promise;
  }
  const result = await requestUncached(path, options);
  if (method !== 'GET') { publicCacheVersion++; publicCache.clear(); }
  return result;
}

async function requestUncached(path, options = {}) {
  const url = `${API_BASE_URL}${path}`;
  let response;
  const assistedRegistration = path === '/users/admin-assisted-register';
  const registration = path === '/users/register' || assistedRegistration;
  const controller = registration ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), 90000) : null;

  try {
    response = await fetch(url, {
      ...options,
      ...(controller ? { signal: controller.signal } : {}),
      headers: {
        ...(options.body instanceof FormData ? {} : { 'Content-Type': 'application/json' }),
        ...authHeaders(),
        ...options.headers
      }
    });
  } catch (err) {
    if (timer) clearTimeout(timer);
    if (options.signal?.aborted) throw new DOMException('Request cancelled.', 'AbortError');
    if (registration) {
      console.warn('Registration transport failed', { reason: controller.signal.aborted ? 'timeout' : 'network' });
      throw new Error(assistedRegistration
        ? 'Registration status is uncertain. Search the member mobile number in Admin Dashboard before retrying / மீண்டும் முயல்வதற்கு முன் உறுப்பினரைத் தேடவும்.'
        : 'Registration status is uncertain. Check your mobile number on the login page before retrying / மீண்டும் முயல்வதற்கு முன் உள்நுழைவுப் பக்கத்தில் கைபேசி எண்ணைச் சரிபார்க்கவும்.');
    }
    throw new Error(`Server is unavailable. Please try again. (${url})`);
  }

  const contentType = response.headers.get('content-type') || '';
  let data;
  try { data = contentType.includes('application/json') ? await response.json() : null; }
  catch (err) {
    if (registration) throw new Error('Registration status is uncertain. Check your mobile number on the login page before submitting again.');
    throw err;
  } finally { if (timer) clearTimeout(timer); }

  if (!response.ok) {
    if (registration) console.warn('Registration rejected', { status: response.status, code: data?.code || 'http_error' });
    const invalidField = registration && data?.errors && typeof data.errors === 'object'
      ? Object.keys(data.errors).find((key) => ['name', 'phoneNumber', 'password', 'dateOfBirth', 'bloodGroup', 'fatherName', 'permanentAddress', 'pincode', 'district', 'profilePhoto', 'consentAccepted', 'verificationToken', 'hasJoinedWhatsAppGroup', 'districtGroupFollowUpAcknowledged'].includes(key.replace(/^.*\./, '').replace(/^./, (letter) => letter.toLowerCase())))
      : null;
    let field = invalidField?.replace(/^.*\./, '').replace(/^./, (letter) => letter.toLowerCase());
    if (registration && !field && response.status === 400) {
      const message = String(data?.message || '').toLowerCase();
      field = [['districtGroupFollowUpAcknowledged', /office follow-up/], ['hasJoinedWhatsAppGroup', /join your district whatsapp/], ['district', /district/], ['pincode', /pincode/], ['profilePhoto', /photo|image|upload/], ['dateOfBirth', /date of birth/], ['password', /password/], ['consentAccepted', /consent|rules/], ['aadhaarNumber', /aadhaar|ஆதார்/], ['phoneNumber', /phone|mobile/]].find(([, pattern]) => pattern.test(message))?.[0];
    }
    const fieldLabels = { name: 'name / பெயர்', phoneNumber: 'mobile number / கைபேசி எண்', password: 'password / கடவுச்சொல்', dateOfBirth: 'date of birth / பிறந்த தேதி', bloodGroup: 'blood group / இரத்த வகை', fatherName: 'father name / தந்தை பெயர்', permanentAddress: 'address / முகவரி', pincode: 'pincode / அஞ்சல் குறியீடு', district: 'district / மாவட்டம்', profilePhoto: 'photo / புகைப்படம்', consentAccepted: 'consent / ஒப்புதல்', hasJoinedWhatsAppGroup: 'district WhatsApp group / மாவட்ட WhatsApp குழு', districtGroupFollowUpAcknowledged: 'office follow-up / அலுவலகத் தொடர்பு', aadhaarNumber: 'Aadhaar number / ஆதார் எண்', verificationToken: 'OTP / ஒருமுறை கடவுச்சொல்' };
    const fallback = registration
      ? response.status === 413 ? 'Photo or form upload is too large. Choose a photo under 3 MB / 3 MB க்குக் குறைவான புகைப்படத்தைத் தேர்ந்தெடுக்கவும்.'
        : response.status === 429 ? 'Too many attempts. Wait one minute before retrying / ஒரு நிமிடம் காத்திருந்து மீண்டும் முயலவும்.'
          : response.status >= 500 ? 'Registration service is unavailable. Check login before retrying / மீண்டும் முயல்வதற்கு முன் உள்நுழைவைச் சரிபார்க்கவும்.'
            : 'Please review your registration details / பதிவு விவரங்களைச் சரிபார்க்கவும்.'
      : `API request failed for ${url}. Please try again.`;
    const safeMessage = registration && data?.code === 'otp_expired'
      ? 'OTP verification expired. Request and verify a new code / ஒருமுறை கடவுச்சொல் காலாவதியானது. புதிய குறியீட்டைப் பெற்று சரிபார்க்கவும்.'
      : registration && (response.status >= 500 || response.status === 429 || response.status === 413) ? fallback
      : registration && field ? `Check ${fieldLabels[field]} and try again.`
        : data?.message || fallback;
    const error = new Error(safeMessage);
    error.status = response.status;
    error.code = data?.code;
    error.field = field;
    throw error;
  }

  return data;
}

async function download(path, fallbackFileName) {
  const url = `${API_BASE_URL}${path}`;
  let response;

  try {
    response = await fetch(url, {
      headers: {
        ...authHeaders()
      }
    });
  } catch (err) {
    throw new Error(`Server is not running. Please start backend and try again. (${url})`);
  }

  if (!response.ok) {
    let message = `API request failed for ${url}. Please try again.`;
    try {
      const data = await response.json();
      message = data?.message || message;
    } catch {
      // Non-JSON export errors fall back to the generic message.
    }
    throw new Error(message);
  }

  const blob = await response.blob();
  const disposition = response.headers.get('content-disposition') || '';
  const match = disposition.match(/filename="?([^"]+)"?/i);
  return {
    blob,
    fileName: match?.[1] || fallbackFileName
  };
}

export const api = {
  getDistricts: () => request('/districts'),
  websiteContent: () => request('/website-content'),
  contentHistory: () => request('/website-content/history'),
  saveWebsiteContent: (payload) => request('/website-content', { method: 'PUT', body: JSON.stringify(payload) }),
  uploadContentImage: (image) => { const body = new FormData(); body.append('image', image); return request('/website-content/images', { method: 'POST', body }); },
  getRegistrationOptions: () => request('/auth/registration-options'),
  sendOtp: (payload) => request('/auth/send-otp', { method: 'POST', body: JSON.stringify(payload) }),
  verifyOtp: (payload) => request('/auth/verify-otp', { method: 'POST', body: JSON.stringify(payload) }),
  registerUser: async (formData) => {
    const result = await request('/users/register', { method: 'POST', body: formData });
    notifyStatisticsChanged();
    return result;
  },
  adminAssistedRegister: async (formData) => {
    const result = await request('/users/admin-assisted-register', { method: 'POST', body: formData });
    notifyStatisticsChanged();
    return result;
  },
  userLogin: (payload) => request('/users/login', { method: 'POST', body: JSON.stringify(payload) }),
  forgotPasswordSendOtp: (payload) => request('/users/forgot-password/send-otp', { method: 'POST', body: JSON.stringify(payload) }),
  forgotPasswordReset: (payload) => request('/users/forgot-password/reset', { method: 'POST', body: JSON.stringify(payload) }),
  verifyMember: (memberId) => request(`/users/verify/${encodeURIComponent(memberId)}`),
  submitPayment: (formData) => request('/payments/submit', { method: 'POST', body: formData }),
  adminLogin: (payload) => request('/admin/login', { method: 'POST', body: JSON.stringify(payload) }),
  dashboard: () => request('/dashboard/summary'),
  adminUsers: (district) =>
    district ? request(`/users/by-district/${encodeURIComponent(district)}`) : request('/users'),
  adminUsersPage: (district = '', page = 1) => request(`/admin/users/page?district=${encodeURIComponent(district)}&page=${page}`, { cache: 'no-store' }),
  approvedIdCardOptions: (district) => request(`/admin/districts/${encodeURIComponent(district)}/approved-id-card-options`, { cache: 'no-store' }),
  adminSearchUsers: (query, page, signal) => request(`/admin/users/search?query=${encodeURIComponent(query)}&page=${page}`, { signal, cache: 'no-store' }),
  publicDistrictPosts: (district = '', page = 1) => request(`/district-content/posts?district=${encodeURIComponent(district)}&page=${page}`),
  publicDistrictOfficers: () => request('/district-officers'),
    publicAboutMembers: () => request('/about-members'),
    adminAboutMembers: () => request('/about-members/admin'),
    adminSaveAboutMember: (id, form) => { const body = new FormData(); Object.entries(form).forEach(([key, value]) => { if (value !== null && value !== undefined) body.append(key, value); }); return request(id ? `/about-members/admin/${encodeURIComponent(id)}` : '/about-members/admin', { method: id ? 'PUT' : 'POST', body }); },
    adminUnpublishAboutMember: (id) => request(`/about-members/admin/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  adminDistrictOfficers: () => request('/district-officers/admin'),
  adminSaveDistrictOfficer: (id, form) => { const body = new FormData(); Object.entries(form).forEach(([key, value]) => { if (value !== null && value !== undefined) body.append(key, value); }); return request(id ? `/district-officers/admin/${encodeURIComponent(id)}` : '/district-officers/admin', { method: id ? 'PUT' : 'POST', body }); },
  adminUnpublishDistrictOfficer: (id) => request(`/district-officers/admin/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  editorIdentity: (id) => request('/district-content/editor/me', { headers: memberHeaders(id) }),
  editorPosts: (id) => request('/district-content/editor/posts', { headers: memberHeaders(id) }),
  editorCreatePost: (id, post) => request('/district-content/editor/posts', { method: 'POST', body: JSON.stringify(post), headers: memberHeaders(id) }),
  editorEditPost: (id, postId, post) => request(`/district-content/editor/posts/${encodeURIComponent(postId)}`, { method: 'PUT', body: JSON.stringify(post), headers: memberHeaders(id) }),
  editorAddPhoto: (id, postId, image) => { const body = new FormData(); body.append('image', image); return request(`/district-content/editor/posts/${encodeURIComponent(postId)}/photos`, { method: 'POST', body, headers: memberHeaders(id) }); },
  adminDistrictPosts: () => request('/district-content/admin/posts'),
  adminEditDistrictPost: (id, post) => request(`/district-content/admin/posts/${encodeURIComponent(id)}`, { method: 'PUT', body: JSON.stringify(post) }),
  adminModerateDistrictPost: (id, decision, revision) => request(`/district-content/admin/posts/${encodeURIComponent(id)}/moderate`, { method: 'PUT', body: JSON.stringify({ decision, revision }) }),
  adminSetDistrictEditor: (id, enabled) => request(`/admin/users/${encodeURIComponent(id)}/district-editor`, { method: 'PUT', body: JSON.stringify({ enabled }) }),
  adminUserDetails: (id) => request(`/admin/users/${encodeURIComponent(id)}`),
  revealAdminAadhaar: (id, password, signal) => request(`/admin/users/${encodeURIComponent(id)}/aadhaar/reveal`,
    { method: 'POST', body: JSON.stringify({ password }), signal, cache: 'no-store' }),
  adminUpdateUser: (id, details) => request(`/admin/users/${encodeURIComponent(id)}`, { method: 'PUT', body: JSON.stringify(details) }),
  adminReplacePhoto: (id, photo) => { const body = new FormData(); body.append('photo', photo); return request(`/admin/users/${encodeURIComponent(id)}/profile-photo`, { method: 'POST', body }); },
  adminReviewDocument: (id, details) => request(`/admin/users/${encodeURIComponent(id)}/document-review`, { method: 'PUT', body: JSON.stringify(details) }),
  adminPendingApprovals: () => request('/admin/pending-approvals'),
  adminPendingApprovalsPage: (page = 1) => request(`/admin/pending-approvals/page?page=${page}`, { cache: 'no-store' }),
  decideMemberApproval: (id, decision, note = '') => request(`/admin/users/${encodeURIComponent(id)}/approval-decision`, { method: 'PUT', body: JSON.stringify({ decision, note }) }),
  setMemberApproval: (id, approved) => request(`/admin/users/${id}/approval`, { method: 'PUT', body: JSON.stringify({ approved }) }),
  pendingPayments: () => request('/payments/pending'),
  exportUsers: () => download('/admin/users/export', `WTS-Members-Export-${new Date().toISOString().slice(0, 10).replaceAll('-', '')}.csv`),
  verifyPayment: (id) => request(`/payments/${id}/verify`, { method: 'PUT' }),
  rejectPayment: (id) => request(`/payments/${id}/reject`, { method: 'PUT' }),
  approvedDistrictCards: (district, signal) => request(`/admin/districts/${encodeURIComponent(district)}/approved-id-cards`, { signal, cache: 'no-store' }),
  idCard: (id, signal) => {
    return request(`/users/${encodeURIComponent(id)}/id-card`, { headers: memberHeaders(id), signal });
  },
  documentStatus: (id) => request(`/users/${encodeURIComponent(id)}/document-status`, { headers: memberHeaders(id) }),
  correctDocument: (id, kind, image) => { const body = new FormData(); body.append('image', image); return request(`/users/${encodeURIComponent(id)}/document-correction/${kind}`, { method: 'POST', body, headers: memberHeaders(id) }); },
  createDistrict: (payload) => request('/districts', { method: 'POST', body: JSON.stringify(payload) }),
  updateDistrict: (id, payload) => request(`/districts/${id}`, { method: 'PUT', body: JSON.stringify(payload) })
};
