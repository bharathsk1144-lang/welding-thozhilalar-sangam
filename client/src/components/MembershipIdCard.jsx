import { forwardRef } from 'react';
import ProtectedImage from './ProtectedImage.jsx';
import ProtectedOfficerSignature from './ProtectedOfficerSignature.jsx';
import OrganizationContactIcon from './OrganizationContactIcon.jsx';
import { branding, officeBearers, organizationContactRows } from '../config/branding.js';
import { memberIdDisplay, memberIdFilePart } from '../api/memberId.js';
import WebsiteQr from './WebsiteQr.jsx';
import { districtLabel } from '../api/districtLabel.js';

const CARD_WIDTH_MM = 53.98;
const CARD_HEIGHT_MM = 85.60;
const CARD_WIDTH_PX = 638;
const CARD_HEIGHT_PX = 1012;

const text = (value, missing = 'Not recorded') => String(value ?? '').trim() || missing;
function date(value) {
  const parsed = value ? new Date(value) : null;
  return !parsed || Number.isNaN(parsed.getTime()) || parsed.getFullYear() < 1900 ? 'Not recorded'
    : parsed.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' });
}
function dobDate(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value || '');
  return match ? `${match[3]}-${match[2]}-${match[1]}` : date(value);
}
function Field({ label, value, className = '' }) {
  return <div className={`pass-field ${className}`}><dt>{label}</dt><dd>{text(value)}</dd></div>;
}
function CardBrand() {
  return <header className="pass-brand">
    <div className="pass-brand__identity">
      <img src={branding.logo} alt="Sangam crest" width="64" height="64" />
      <div className="pass-brand__names"><span>{branding.nameEnglish}</span><strong lang="ta">{branding.nameTamil}</strong></div>
      <span className="pass-brand__flag-frame"><img className="pass-brand__flag" src={branding.flag} alt="Association flag" /></span>
    </div>
    <section className="pass-office" aria-label="Organization office address"><p><span>146 C1, Velayudha Nagar, T. Palur Main Road</span><span>Jayankondam, Ariyalur District – 621802</span></p><span>{branding.phone} · {branding.phoneSecondary}</span><span>{branding.email}</span></section>
  </header>;
}

const MembershipIdCard = forwardRef(function MembershipIdCard({ card = {} }, ref) {
  const displayId = memberIdDisplay(card);
  const approved = card.isApproved === true;
  return <div className="card-preview">
    <div className="card-preview__heading"><p className="eyebrow">YOUR MEMBERSHIP · BOTH SIDES</p><h2 lang="ta">உறுப்பினர் அடையாள அட்டை</h2><p>Preview the front and back. Your PDF includes one side per page.</p>{!approved && <p role="status">VERIFIED badge pending admin approval.</p>}</div>
    <div ref={ref} className="membership-card card-pair" aria-label="Membership ID card front and back">
      <article className="member-pass member-pass--front" data-card-side="front" aria-label="Front of membership card">
        <span className="pass-side-label">FRONT</span>
        <CardBrand />
        <div className="pass-membership" lang="ta">உறுப்பினர் அடையாள அட்டை</div>
        <div className="pass-portrait"><ProtectedImage path={card.profilePhotoPath} ownerId={card.id} alt="Member passport size photo" />{approved && <img className="pass-verified-badge" src="/images/verified-sticker.png" alt="Verified by the Sangam" width="34" height="34" loading="eager" decoding="sync" />}</div>
        <dl className="pass-front-fields">
          <Field label="பெயர் / Name" value={card.name} className="pass-name" />
          <Field label="POSTING" value={card.posting || 'MEMBER'} />
          <Field label="மாவட்டம் / District" value={districtLabel(card.district)} />
          <Field label="உறுப்பினர் எண் / Member ID" value={text(displayId, 'Awaiting assignment')} className="pass-id" />
        </dl>
        <p className="pass-member-status">{text(card.status, 'Member')}{card.verificationStatus && <> · {card.verificationStatus}</>}</p>
        <div className="pass-signatures" aria-label="Reserved officer signature areas">
          {officeBearers.map(({ officer, name, roleTamil, roleEnglish }) =>
            <div className={`pass-signatures__${officer}`} key={officer}>
              <ProtectedOfficerSignature officer={officer} ownerId={card.id} />
              <i /><strong lang="ta">{name}</strong><small lang="ta">{roleTamil}</small><small>{roleEnglish}</small>
            </div>
          )}
        </div>
        <footer className="pass-footer">PRIVATE UNION MEMBERSHIP CARD</footer>
      </article>
      <article className="member-pass member-pass--back" data-card-side="back" aria-label="Back of membership card">
        <header className="pass-back-heading"><strong>{branding.nameEnglish}</strong><span>MEMBER PARTICULARS · BACK</span></header>
        <dl className="pass-back-fields">
          <Field label="பிறந்த தேதி / DOB" value={dobDate(card.dateOfBirth)} />
          <Field label="அலைபேசி / Mobile" value={card.phoneNumber} />
          <Field label="இரத்த வகை / Blood group" value={card.bloodGroup} />
          <Field label="தந்தை பெயர் / Father" value={card.fatherName} />
          <Field label="சேர்ந்த நாள் / Joined" value={date(card.issueDate)} />
          <Field label="காலாவதி தேதி / Expires" value={date(card.expiresAt)} />
          <Field label="வீட்டு முகவரி / House address" value={card.permanentAddress} className="pass-address" />
        </dl>
        {card.memberIdDisplayWarning && <p className="pass-id-warning" role="status">{card.memberIdDisplayWarning}</p>}
        <section className="pass-organization-contact" aria-label="Organization social and website details">
          <dl>{organizationContactRows().map(({ label, value }) => <div key={label}><dt><OrganizationContactIcon label={label} /></dt><dd>{value}</dd></div>)}</dl>
          <WebsiteQr />
        </section>
        <section className="pass-thirukkural" lang="ta">
          <p><span>தெய்வத்தான் ஆகா தெனினும் முயற்சிதன்</span><span>மெய்வருத்தக் கூலி தரும்.</span></p>
        </section>
        <footer className="pass-footer pass-return-note"><p lang="ta">இந்த அட்டை சங்க உறுப்பினர் அடையாளத்திற்கானது. கண்டெடுக்கப்பட்டால் சங்க அலுவலகத்தைத் தொடர்பு கொள்ளவும்.</p><span>Private union membership · Not a government ID</span></footer>
      </article>
    </div>
  </div>;
});

async function ready(root) {
  const deadline = Date.now() + 12000;
  while (root.querySelector('[data-image-pending="true"]') || !root.querySelector('.pass-website-qr img')) {
    if (Date.now() > deadline) throw new Error('Card images are still loading. Please retry.');
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  if (root.querySelector('[data-signature-unavailable="true"]')) throw new Error('Officer signature is unavailable. Please retry.');
  if (document.fonts) {
    await Promise.race([document.fonts.ready, new Promise((_, reject) => setTimeout(() => reject(new Error('Card fonts are still loading. Please retry.')), 12000))]);
  }
  await Promise.all([...root.querySelectorAll('img')].map((img) => {
    if (img.complete) return Promise.resolve();
    return new Promise((resolve) => {
      const finish = () => { clearTimeout(timer); img.removeEventListener('load', finish); img.removeEventListener('error', finish); resolve(); };
      const timer = setTimeout(finish, 10000);
      img.addEventListener('load', finish); img.addEventListener('error', finish);
    });
  }));
  const badge = root.querySelector('.pass-verified-badge');
  if (badge && (!badge.complete || badge.naturalWidth === 0)) throw new Error('VERIFIED sticker is still loading. Please retry.');
  const flag = root.querySelector('.pass-brand__flag');
  if (flag && (!flag.complete || flag.naturalWidth === 0)) throw new Error('Association flag is still loading. Please retry.');
  if ([...root.querySelectorAll('img')].some((img) => !img.complete || img.naturalWidth === 0))
    throw new Error('A card image could not load. Check your connection and retry.');
}

function overflowingFields(side) {
  const bottom = side.getBoundingClientRect().bottom - 5;
  const fields = [...side.querySelectorAll('.pass-field')].filter((field) => {
    const value = field.querySelector('dd');
    const lineHeight = parseFloat(getComputedStyle(value).lineHeight) || 13;
    const lines = value.getBoundingClientRect().height / lineHeight;
    return field.getBoundingClientRect().bottom > bottom || lines > (field.classList.contains('pass-address') ? 3 : 2);
  });
  return fields.map((field) => field.querySelector('dt')?.textContent?.replace(/\s*:\s*$/, '').trim()).filter(Boolean).slice(0, 4);
}

function fitCardSide(side) {
  for (const density of ['', 'member-pass--compact', 'member-pass--tight']) {
    side.classList.remove('member-pass--compact', 'member-pass--tight');
    if (density) side.classList.add(density);
    // Reading layout after each change makes this independent of mobile preview width.
    if (side.scrollHeight <= side.clientHeight + 1) return;
  }
  const labels = overflowingFields(side);
  const sideName = side.dataset.cardSide === 'front' ? 'front' : 'back';
  throw new Error(`${sideName} card details exceed the safe print area${labels.length ? ` (${labels.join(', ')})` : ''}. Ask an authorized administrator to correct the member details, then retry the export.`);
}

async function renderCardCanvases(root) {
  const { clone, sides } = await fittedCardClone(root);
  try {
    const { default: html2canvas } = await import('html2canvas');
    const canvases = [];
    for (const side of sides) {
      const rendered = await html2canvas(side, { backgroundColor: '#FFF8E5', scale: 3, windowWidth: 760, useCORS: true, imageTimeout: 10000, logging: false });
      const card = document.createElement('canvas');
      card.width = CARD_WIDTH_PX;
      card.height = CARD_HEIGHT_PX;
      const context = card.getContext('2d');
      context.imageSmoothingEnabled = true;
      context.imageSmoothingQuality = 'high';
      context.drawImage(rendered, 0, 0, CARD_WIDTH_PX, CARD_HEIGHT_PX);
      canvases.push(card);
    }
    return { canvases, cleanup: () => clone.remove() };
  } catch (error) { clone.remove(); throw error; }
}

async function fittedCardClone(root) {
  if (!root) throw new Error('Card preview is not ready.');
  await ready(root);
  // A fixed export size keeps the downloaded card identical on mobile and desktop.
  const clone = root.cloneNode(true);
  clone.classList.add('card-pair--export');
  Object.assign(clone.style, { position: 'fixed', left: '-10000px', top: '0', width: '760px', margin: '0', textSizeAdjust: 'none', webkitTextSizeAdjust: 'none' });
  clone.setAttribute('aria-hidden', 'true');
  document.body.appendChild(clone);
  try {
    await ready(clone);
    const sides = [...clone.querySelectorAll('[data-card-side]')];
    if (sides.length !== 2) throw new Error('Both card sides are required.');
    sides.forEach(fitCardSide);
    return { clone, sides };
  } catch (error) { clone.remove(); throw error; }
}

let pendingPrint = null;
export function printIdCard(root) {
  if (pendingPrint) return pendingPrint;
  pendingPrint = (async () => {
    const { clone, sides } = await fittedCardClone(root);
    const visibleSides = [...root.querySelectorAll('[data-card-side]')];
    const originalClasses = visibleSides.map((side) => side.className);
    try {
      visibleSides.forEach((side, index) => { side.className = sides[index].className; });
      await new Promise((resolve) => {
        const timer = setTimeout(finish, 30000);
        function finish() { clearTimeout(timer); window.removeEventListener('afterprint', finish); resolve(); }
        window.addEventListener('afterprint', finish);
        window.print();
      });
    } finally {
      visibleSides.forEach((side, index) => { side.className = originalClasses[index]; });
      clone.remove();
    }
  })().finally(() => { pendingPrint = null; });
  return pendingPrint;
}

async function pdfFromCanvases(canvases) {
  const { jsPDF } = await import('jspdf');
  const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: [CARD_WIDTH_MM, CARD_HEIGHT_MM], compress: true });
  canvases.forEach((canvas, index) => {
    if (index) pdf.addPage([CARD_WIDTH_MM, CARD_HEIGHT_MM], 'portrait');
    pdf.addImage(canvas.toDataURL('image/png'), 'PNG', 0, 0, CARD_WIDTH_MM, CARD_HEIGHT_MM, undefined, 'FAST');
  });
  return pdf.output('blob');
}

export async function createIdCardPdfBlob(root) {
  const { canvases, cleanup } = await renderCardCanvases(root);
  try { return await pdfFromCanvases(canvases); }
  finally { cleanup(); }
}

async function savePng(canvas, filename) {
  const blob = await new Promise((resolve, reject) => canvas.toBlob((value) => value ? resolve(value) : reject(new Error('PNG export failed.')), 'image/png'));
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function downloadIdCardPng(root, memberId, side) {
  if (!['front', 'back'].includes(side)) throw new Error('Select a card side.');
  const { canvases, cleanup } = await renderCardCanvases(root);
  try { await savePng(canvases[side === 'front' ? 0 : 1], `WTS-IDCARD-${memberIdFilePart(memberId)}-${side.toUpperCase()}.png`); }
  finally { cleanup(); }
}

export async function downloadIdCard(root, memberId) {
  const { canvases, cleanup } = await renderCardCanvases(root);
  const safeId = memberIdFilePart(memberId);
  try {
    try {
      const blob = await pdfFromCanvases(canvases);
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url; link.download = `WTS-IDCARD-${safeId}.pdf`;
      document.body.appendChild(link); link.click(); link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      return { type: 'pdf' };
    } catch {
      await savePng(canvases[0], `WTS-IDCARD-${safeId}-FRONT.png`);
      await savePng(canvases[1], `WTS-IDCARD-${safeId}-BACK.png`);
      return { type: 'png' };
    }
  } finally { cleanup(); }
}

export default MembershipIdCard;
