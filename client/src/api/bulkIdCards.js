import { createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { Zip, ZipPassThrough } from 'fflate';
import MembershipIdCard, { createIdCardPdfBlob } from '../components/MembershipIdCard.jsx';
import { api } from './client.js';
import { memberIdFilePart } from './memberId.js';

export async function buildDistrictCardZip(district, onProgress, signal) {
  const batch = await api.approvedDistrictCards(district, signal);
  if (batch.district !== district || batch.count !== batch.cards?.length) throw new Error('District card list changed. Refresh and try again.');
  if (!batch.count) throw new Error('No approved ID cards are available in this district.');
  const parts = [];
  let writer;
  const done = new Promise((resolve, reject) => {
    writer = new Zip((error, chunk, final) => {
      if (error) reject(error);
      else { parts.push(chunk); if (final) resolve(); }
    });
  });
  const host = document.createElement('div');
  Object.assign(host.style, { position: 'fixed', left: '-10000px', top: '0', width: '760px', pointerEvents: 'none' });
  host.setAttribute('aria-hidden', 'true');
  document.body.appendChild(host);
  const reactRoot = createRoot(host);
  try {
    for (let index = 0; index < batch.cards.length; index += 1) {
      if (signal?.aborted) throw new DOMException('Download cancelled.', 'AbortError');
      const reference = batch.cards[index];
      const card = await api.idCard(reference.id, signal);
      if (!card.isApproved || card.district !== district || card.memberId !== reference.memberId)
        throw new Error('A member card changed during export. Refresh and try again.');
      flushSync(() => reactRoot.render(createElement(MembershipIdCard, { card })));
      const root = host.querySelector('.card-pair');
      const pdf = await createIdCardPdfBlob(root);
      if (!root.querySelector('.pass-portrait img')) throw new Error(`Passport photo unavailable for ${reference.memberId}. No ZIP was downloaded.`);
      const filename = `WTS-IDCARD-${memberIdFilePart(reference.memberId)}-${reference.id.slice(-6)}.pdf`;
      const entry = new ZipPassThrough(filename);
      writer.add(entry);
      entry.push(new Uint8Array(await pdf.arrayBuffer()), true);
      onProgress?.(index + 1, batch.count);
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    writer.end();
    await done;
    return { blob: new Blob(parts, { type: 'application/zip' }), count: batch.count };
  } finally {
    reactRoot.unmount();
    host.remove();
  }
}
