import React from 'react';
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import MembershipIdCard, { createIdCardPdfBlob, downloadIdCardPng, printIdCard } from './src/components/MembershipIdCard.jsx';
import './src/styles.css';
import './src/styles/redesign.css';

const params = new URLSearchParams(location.search);
const long = params.has('long') || params.has('extreme');
const extreme = params.has('extreme');
const repeat = (text, count) => Array(count).fill(text).join(' ');
const card = {
  id: '', isApproved: false, memberId: 'WTS-TEST-001', issueDate: '2026-12-29', expiresAt: '2029-12-29',
  name: long ? repeat('திரு அருண்குமார் Velmurugan', extreme ? 12 : 3) : 'அருண்குமார் Velmurugan',
  posting: long ? repeat('மாவட்ட ஒருங்கிணைப்பாளர்', 2) : 'MEMBER', district: 'Ariyalur',
  permanentAddress: long ? repeat('146 C1, வேலாயுத நகர், T Palur Main Road, ஜெயங்கொண்டம் அரியலூர்', extreme ? 12 : 3) : '146 C1, Velayudha Nagar, Jayankondam',
  fatherName: long ? repeat('சுப்பிரமணியன் Subramanian', 2) : 'Subramanian',
  phoneNumber: '9000000000', bloodGroup: 'O+', dateOfBirth: '1990-01-01', status: 'Member'
};
flushSync(() => createRoot(document.getElementById('root')).render(<MembershipIdCard card={card} />));
const output = document.getElementById('result');
const root = document.querySelector('.card-pair');
setTimeout(async () => {
  const baseline = [...root.querySelectorAll('[data-card-side]')].map((side) => ({ side: side.dataset.cardSide, scroll: side.scrollHeight, client: side.clientHeight }));
  const png = [];
  const originalToBlob = HTMLCanvasElement.prototype.toBlob;
  HTMLCanvasElement.prototype.toBlob = function (callback, ...args) { png.push([this.width, this.height]); return originalToBlob.call(this, callback, ...args); };
  try {
    const pdf = await createIdCardPdfBlob(root);
    const mediaBoxes = [...(await pdf.text()).matchAll(/\/MediaBox\s*\[([^\]]+)\]/g)].map((match) => match[1]);
    await downloadIdCardPng(root, 'WTS-TEST-001', 'front');
    await downloadIdCardPng(root, 'WTS-TEST-001', 'back');
    let printCalls = 0;
    let printClasses = [];
    const originalClasses = [...root.querySelectorAll('[data-card-side]')].map((side) => side.className);
    window.print = () => {
      printCalls += 1;
      printClasses = [...root.querySelectorAll('[data-card-side]')].map((side) => side.className);
      window.dispatchEvent(new Event('afterprint'));
    };
    await Promise.all([printIdCard(root), printIdCard(root)]);
    const restoredClasses = [...root.querySelectorAll('[data-card-side]')].map((side) => side.className);
    output.textContent = JSON.stringify({ long, extreme, baseline, pdfBytes: pdf.size, mediaBoxes, png, printCalls, printClasses, printRestored: JSON.stringify(originalClasses) === JSON.stringify(restoredClasses), result: 'pass' });
  } catch (error) {
    output.textContent = JSON.stringify({ long, extreme, baseline, result: 'error', message: error.message });
  }
}, 1000);
