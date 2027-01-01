import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { existsSync, readFileSync } from 'node:fs';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { inflateSync } from 'node:zlib';
import jsQR from '../client/node_modules/jsqr/dist/jsQR.js';

// Frontend-only export regression. The mock API has synthetic GET fixtures and no database.
const root = process.cwd();
const runRoot = path.join(root, 'artifacts', `card-social-export-${Date.now()}`);
await mkdir(runRoot, { recursive: true });
const card = { id: '000000000000000000000001', name: 'Synthetic Export Member', memberId: 'WTS-2026-000001',
  displayMemberId: 'WTS-TEST-REG-000001', district: 'Chennai', phoneNumber: '9876543200', dateOfBirth: '1990-01-01',
  fatherName: 'Synthetic Father', bloodGroup: 'O+', issueDate: '2026-10-21', expiresAt: '2029-10-21', isApproved: false,
  profilePhotoPath: '/uploads/synthetic-profile.png',
  permanentAddress: 'Synthetic house address, Test Street, Chennai 600001', status: 'Active Member', verificationStatus: 'Verified' };
let unexpectedRequests = 0;
let registrationOtpEnabled = false;
const aboutMembers = Array.from({ length: 8 }, (_, index) => ({
  id: `synthetic-${index + 1}`, name: `Synthetic Member ${index + 1}`,
  posting: `Synthetic responsibility ${index + 1}`,
  district: index === 6 ? '\u0b9a\u0bc7\u0bb2\u0bae\u0bcd' : null,
  photoUrl: `/api/about-members/images/synthetic-${index + 1}.png`
}));
const mock = createServer((request, response) => {
  response.setHeader('Access-Control-Allow-Origin', '*');
  response.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
  if (request.method === 'OPTIONS') { response.writeHead(204); response.end(); return; }
  if (request.method === 'GET' && request.url === '/api/districts') {
    response.setHeader('Content-Type', 'application/json'); response.end('[]'); return;
  }
  if (request.method === 'GET' && request.url === '/api/district-officers') {
    response.setHeader('Content-Type', 'application/json'); response.end('[]'); return;
  }
  if (request.method === 'GET' && request.url === '/api/about-members') {
    response.setHeader('Content-Type', 'application/json'); response.end(JSON.stringify(aboutMembers)); return;
  }
  if (request.method === 'GET' && /^\/api\/about-members\/images\/synthetic-[1-8]\.png$/.test(request.url || '')) {
    response.setHeader('Content-Type', 'image/png');
    response.end(readFileSync(path.join(root, 'tests', 'fixtures', 'synthetic-passport.png'))); return;
  }
  if (request.method === 'GET' && request.url === '/api/auth/registration-options') {
    response.setHeader('Content-Type', 'application/json'); response.end(JSON.stringify({ otpEnabled: registrationOtpEnabled })); return;
  }
  if (request.method === 'GET' && request.url === `/api/admin/districts/${encodeURIComponent(card.district)}/approved-id-cards`) {
    response.setHeader('Content-Type', 'application/json');
    response.end(JSON.stringify({ district: card.district, count: card.isApproved ? 1 : 0,
      cards: card.isApproved ? [{ id: card.id, memberId: card.memberId }] : [] })); return;
  }
  if (request.method === 'GET' && request.url === '/api/website-content') {
    response.setHeader('Content-Type', 'application/json'); response.end(JSON.stringify({
      aboutMarkdown: readFileSync(path.join(root, 'client', 'src', 'content', 'about-tamil.md'), 'utf8'), gallery: [], products: [], revision: 0
    })); return;
  }
  if (request.method === 'GET' && request.url === card.profilePhotoPath) {
    response.setHeader('Content-Type', 'image/png');
    response.setHeader('Cache-Control', 'private, no-store');
    response.end(readFileSync(path.join(root, 'client', 'public', 'wts-logo-client-transparent.png')));
    return;
  }
  const signature = request.url?.match(new RegExp(`^/api/users/${card.id}/officer-signatures/(president|secretary|treasurer)$`));
  if (request.method === 'GET' && signature) {
    response.setHeader('Content-Type', 'image/png');
    response.setHeader('Cache-Control', 'private, no-store');
    response.end(readFileSync(path.join(root, 'server', 'Assets', 'OfficerSignatures', `state-${signature[1]}-signature-blue.png`)));
    return;
  }
  if (request.method !== 'GET' || request.url !== `/api/users/${card.id}/id-card`) {
    unexpectedRequests++; response.writeHead(405); response.end(); return;
  }
  response.setHeader('Content-Type', 'application/json'); response.end(JSON.stringify(card));
});
await new Promise(resolve => mock.listen(0, '127.0.0.1', resolve));
const apiBase = `http://127.0.0.1:${mock.address().port}/api`;
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(action, label, timeout = 45000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    try { const result = await action(); if (result) return result; } catch { }
    await delay(100);
  }
  throw new Error(`Timed out: ${label}`);
}

// Undo PNG row filters, also used by PDF's PNG predictor for embedded RGB images.
function rows(data, width, height, channels) {
  const stride = width * channels, output = Buffer.alloc(stride * height);
  assert.equal(data.length, (stride + 1) * height, 'raster scanline size');
  for (let y = 0; y < height; y++) {
    const type = data[y * (stride + 1)];
    for (let x = 0; x < stride; x++) {
      const a = x >= channels ? output[y * stride + x - channels] : 0;
      const b = y ? output[(y - 1) * stride + x] : 0;
      const c = y && x >= channels ? output[(y - 1) * stride + x - channels] : 0;
      const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
      const filter = [0, a, b, Math.floor((a + b) / 2), pa <= pb && pa <= pc ? a : pb <= pc ? b : c][type];
      assert.notEqual(filter, undefined, 'supported PNG predictor');
      output[y * stride + x] = (data[y * (stride + 1) + 1 + x] + filter) & 255;
    }
  }
  return { data: output, width, height, channels };
}
function pngRaster(buffer) {
  assert.equal(buffer.subarray(1, 4).toString(), 'PNG');
  const width = buffer.readUInt32BE(16), height = buffer.readUInt32BE(20);
  assert.equal(buffer[24], 8); assert.equal(buffer[28], 0, 'non-interlaced PNG');
  const channels = { 2: 3, 6: 4 }[buffer[25]], chunks = [];
  assert.ok(channels, 'RGB/RGBA export');
  for (let offset = 8; offset < buffer.length;) {
    const length = buffer.readUInt32BE(offset), type = buffer.toString('ascii', offset + 4, offset + 8);
    if (type === 'IDAT') chunks.push(buffer.subarray(offset + 8, offset + 8 + length));
    offset += length + 12;
  }
  return rows(inflateSync(Buffer.concat(chunks)), width, height, channels);
}
function pdfRasters(buffer) {
  const text = buffer.toString('latin1'), images = [];
  for (const match of text.matchAll(/\/Subtype \/Image\b/g)) {
    const start = match.index, stream = text.indexOf('stream', start), dictionary = text.slice(start, stream);
    if (!dictionary.includes('/DeviceRGB')) continue;
    const width = Number(dictionary.match(/\/Width (\d+)/)[1]), height = Number(dictionary.match(/\/Height (\d+)/)[1]);
    const length = Number(dictionary.match(/\/Length (\d+)/)[1]);
    let offset = stream + 6;
    if (buffer[offset] === 13) offset++; if (buffer[offset] === 10) offset++;
    let data = buffer.subarray(offset, offset + length);
    if (dictionary.includes('/FlateDecode')) data = inflateSync(data);
    if (data.length === width * height * 3) images.push({ data, width, height, channels: 3 });
    else images.push(rows(data, width, height, 3));
  }
  return images;
}
const EXPORT_SCALE = 638 / 340;
function assertIconPixels(raster, geometry) {
  for (const box of geometry.icons) {
    let maroon = 0;
    for (let y = Math.ceil(box.y * EXPORT_SCALE); y < Math.floor((box.y + box.height) * EXPORT_SCALE); y++) {
      for (let x = Math.ceil(box.x * EXPORT_SCALE); x < Math.floor((box.x + box.width) * EXPORT_SCALE); x++) {
        const index = (y * raster.width + x) * raster.channels;
        const [r, g, b] = raster.data.subarray(index, index + 3);
        if (r >= 70 && r < 150 && g < 60 && b < 90) maroon++;
      }
    }
    assert.ok(maroon >= 12, `${box.label} icon has visible maroon artwork in downloaded raster (${maroon} pixels)`);
  }
}
function assertContentPixels(rasters, geometry) {
  for (const box of geometry.content) {
    const raster = rasters[box.side];
    let ink = 0;
    for (let y = Math.ceil(box.y * EXPORT_SCALE); y < Math.floor((box.y + box.height) * EXPORT_SCALE); y++) {
      for (let x = Math.ceil(box.x * EXPORT_SCALE); x < Math.floor((box.x + box.width) * EXPORT_SCALE); x++) {
        const index = (y * raster.width + x) * raster.channels;
        const [r, g, b] = raster.data.subarray(index, index + 3);
        if ((r > 35 && r < 165 && g < 140 && b < 145) || (b > 90 && b < 240 && b > r * 1.3 && b > g * 1.15)) ink++;
      }
    }
    assert.ok(ink >= 20, `${box.label} remains visible in actual exported raster (${ink} pixels)`);
  }
}
function assertBadgePixels(raster, geometry) {
  assert.ok(geometry.badge, 'approved card has sticker geometry');
  const { x, y, width, height } = geometry.badge;
  let green = 0;
  for (let row = Math.ceil(y * EXPORT_SCALE); row < Math.floor((y + height) * EXPORT_SCALE); row++) {
    for (let col = Math.ceil(Math.max(x, geometry.photoRight) * EXPORT_SCALE); col < Math.floor((x + width) * EXPORT_SCALE); col++) {
      const i = (row * raster.width + col) * raster.channels;
      const [red, g, blue] = raster.data.subarray(i, i + 3);
      if (g > 90 && g > red * 1.4 && g > blue * 1.3) green++;
    }
  }
  assert.ok(green >= 20, `VERIFIED artwork has visible green pixels outside the photo in the export (${green})`);
}

function assertFlagPixels(raster, geometry) {
  const { x, y, width, height } = geometry.flag;
  let red = 0, yellow = 0;
  for (let row = Math.ceil(y * EXPORT_SCALE); row < Math.floor((y + height) * EXPORT_SCALE); row++) {
    for (let col = Math.ceil(x * EXPORT_SCALE); col < Math.floor((x + width) * EXPORT_SCALE); col++) {
      const index = (row * raster.width + col) * raster.channels;
      const [r, g, b] = raster.data.subarray(index, index + 3);
      if (r > 130 && g < 110 && b < 100) red++;
      if (r > 170 && g > 130 && b < 100) yellow++;
    }
  }
  assert.ok(red > 40 && yellow > 40, `official red/yellow flag appears in export (${red} red, ${yellow} yellow pixels)`);
}
function qrDestination(raster) {
  const rgba = new Uint8ClampedArray(raster.width * raster.height * 4);
  for (let pixel = 0; pixel < raster.width * raster.height; pixel++) {
    for (let color = 0; color < 3; color++) rgba[pixel * 4 + color] = raster.data[pixel * raster.channels + color];
    rgba[pixel * 4 + 3] = 255;
  }
  return jsQR(rgba, raster.width, raster.height)?.data;
}
let frontend, chrome, socket;
try {
  // Sentinels are layout fixtures only, never real/client addresses or live configuration.
  for (const scenario of [
    { mode: 'missing-addresses', office: '', president: '', approved: false },
    { mode: 'approved-long-addresses', office: 'OFFICE-ADDRESS-TEST-ONLY அலுவலக முகவரி '.repeat(8).trim(),
      president: 'PRESIDENT-ADDRESS-TEST-ONLY தலைவர் வீட்டு முகவரி '.repeat(8).trim(), approved: true },
    { mode: 'unapproved-address', office: 'OFFICE-ADDRESS-TEST-ONLY', president: 'PRESIDENT-NOT-APPROVED-TEST-ONLY', approved: false },
    { mode: 'corrected-member', office: '', president: '', approved: true }
  ]) {
    const { mode } = scenario;
    if (mode === 'corrected-member') Object.assign(card, {
      name: 'Corrected Synthetic Member', district: 'Madurai', phoneNumber: '9876543260',
      dateOfBirth: '1991-02-03', fatherName: 'Corrected Father', bloodGroup: 'A+',
      permanentAddress: 'Corrected synthetic address, Madurai 600002'
    });
    card.isApproved = scenario.approved;
    registrationOtpEnabled = mode !== 'missing-addresses';
    const output = path.join(runRoot, mode); await mkdir(output);
    const instagram = '@welding_thozhilalargal_sangam';
    const facebook = 'வெல்டிங் தொழிலாளர்கள் சங்கம்';
    const portProbe = createServer();
    await new Promise(resolve => portProbe.listen(0, '127.0.0.1', resolve));
    const port = portProbe.address().port;
    await new Promise(resolve => portProbe.close(resolve));
    frontend = spawn(process.execPath, [path.join(root, 'client/node_modules/vite/bin/vite.js'), '--host', '127.0.0.1', '--port', String(port), '--strictPort'], {
      cwd: path.join(root, 'client'), windowsHide: true, stdio: 'ignore', env: { ...process.env,
        VITE_API_BASE_URL: apiBase, VITE_WTS_INSTAGRAM_ID: '', VITE_WTS_FACEBOOK_ID: '', VITE_WTS_YOUTUBE_URL: '',
        VITE_WTS_WEBSITE_URL: 'https://www.weldingthozhilalarsangam.com', VITE_WTS_OFFICE_ADDRESS: scenario.office,
        VITE_WTS_PRESIDENT_HOME_ADDRESS: scenario.president,
        VITE_WTS_PRESIDENT_HOME_ADDRESS_APPROVED_FOR_PUBLICATION: String(scenario.approved) }
    });
    const origin = `http://127.0.0.1:${port}`;
    await until(async () => { assert.equal(frontend.exitCode, null, 'isolated Vite is running'); return (await fetch(origin)).ok; }, 'isolated Vite');
    const binary = process.env.WTS_TEST_BROWSER || ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(existsSync);
    assert.ok(binary, 'Chrome or Edge required');
    const profile = path.join(output, 'chrome-profile'); await mkdir(profile);
    chrome = spawn(binary, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check', '--disable-background-networking',
      '--remote-debugging-port=0', `--user-data-dir=${profile}`, 'about:blank'], { windowsHide: true, stdio: 'ignore' });
    const debugPort = await until(async () => (await readFile(path.join(profile, 'DevToolsActivePort'), 'utf8')).split('\n')[0], 'browser');
    const target = await (await fetch(`http://127.0.0.1:${debugPort}/json/new?about:blank`, { method: 'PUT' })).json();
    socket = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
    let sequence = 0; const pending = new Map();
    socket.onmessage = ({ data }) => {
      const message = JSON.parse(data);
      if (!message.id || !pending.has(message.id)) return;
      const item = pending.get(message.id); pending.delete(message.id); clearTimeout(item.timer);
      message.error ? item.reject(new Error(message.error.message)) : item.resolve(message.result);
    };
    const command = (method, params = {}) => new Promise((resolve, reject) => {
      const id = ++sequence, timer = setTimeout(() => { pending.delete(id); reject(new Error(`Browser timeout: ${method}`)); }, 45000);
      pending.set(id, { resolve, reject, timer }); socket.send(JSON.stringify({ id, method, params }));
    });
    const evaluate = async expression => {
      const result = await command('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
      if (result.exceptionDetails) throw new Error(JSON.stringify(result.exceptionDetails));
      return result.result.value;
    };
    await command('Page.enable'); await command('Network.enable');
    await command('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: output });
    await command('Page.addScriptToEvaluateOnNewDocument', { source: `(() => {
      const original = HTMLCanvasElement.prototype.toDataURL;
      HTMLCanvasElement.prototype.toDataURL = function(...args) {
        const back = document.querySelector('.card-pair--export [data-card-side=back]');
        if (back && this.width >= 638) {
          const bounds = back.getBoundingClientRect();
          const front = document.querySelector('.card-pair--export [data-card-side=front]');
          const badge = front.querySelector('.pass-verified-badge')?.getBoundingClientRect();
          const photo = front.querySelector('.pass-portrait').getBoundingClientRect();
          const flag = front.querySelector('.pass-brand__flag-frame').getBoundingClientRect();
          const frontBounds = front.getBoundingClientRect();
          window.__exportGeometry = { flag: { x: flag.x-frontBounds.x, y: flag.y-frontBounds.y, width: flag.width, height: flag.height }, badge: badge && { x: badge.x-frontBounds.x, y: badge.y-frontBounds.y, width: badge.width, height: badge.height }, photoRight: photo.right-frontBounds.x, icons: [...back.querySelectorAll('.pass-contact-icon')].map(icon => {
            const r = icon.getBoundingClientRect(); return { label: icon.getAttribute('aria-label'), x:r.x-bounds.x, y:r.y-bounds.y, width:r.width, height:r.height };
          }), content: [
            [0, '.pass-brand__names', 'Official names'], [0, '.pass-office p', 'Front office address'],
            [0, '.pass-office > span:last-child', 'Official office email'],
            [0, '.pass-signatures__president img', 'State President signature'],
            [0, '.pass-signatures__secretary img', 'State General Secretary signature'],
            [0, '.pass-signatures__treasurer img', 'State Treasurer signature'],
            [1, '.pass-address dd', 'Member house address'],
            [1, '.pass-organization-contact dl > div:nth-child(2) dd', 'Tamil Facebook name'],
            [1, '.pass-organization-contact dl > div:nth-child(3) dd', 'YouTube URL'],
            [1, '.pass-organization-contact dl > div:nth-child(4) dd', 'Website URL'],
            [1, '.pass-thirukkural p', 'Two-line Tamil verse']
          ].map(([side, selector, label]) => {
            const parent = document.querySelector('.card-pair--export [data-card-side=' + (side ? 'back' : 'front') + ']');
            const p = parent.getBoundingClientRect(), r = parent.querySelector(selector).getBoundingClientRect();
            return { side, label, x:r.x-p.x, y:r.y-p.y, width:r.width, height:r.height };
          }) };
        }
        return original.apply(this, args);
      };
    })();` });
    await command('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1100, deviceScaleFactor: 1, mobile: false });
    await command('Page.navigate', { url: `${origin}/id-card/${card.id}` });
    await until(() => evaluate("document.querySelectorAll('.pass-contact-icon').length === 4"), 'card social icons');
    assert.deepEqual(await evaluate("[...document.querySelectorAll('.pass-organization-contact dd')].map(node => node.textContent)"), [instagram, facebook, 'youtube.com/@WeldingThozhilalargalSangam', 'www.weldingthozhilalarsangam.com']);
    assert.deepEqual(await evaluate("[...document.querySelectorAll('.pass-contact-icon')].map(svg => [svg.getAttribute('aria-label'), svg.getAttribute('role')])"), [['Instagram', 'img'], ['Facebook', 'img'], ['YouTube', 'img'], ['Website', 'img']]);
    assert.ok(await evaluate("!/(Instagram|Facebook|YouTube|Website):/.test(document.querySelector('.pass-organization-contact').textContent)"));
    assert.equal(await evaluate("document.querySelectorAll('.pass-organization-contact a').length"), 0, 'no invented social profile links');
    assert.equal(await evaluate("document.querySelector('.pass-address dd').textContent"), card.permanentAddress);
    assert.deepEqual(await evaluate("[...document.querySelectorAll('.member-pass--front .pass-office p > span')].map(node => node.textContent)"), [
      '146 C1, Velayudha Nagar, T. Palur Main Road', 'Jayankondam, Ariyalur District – 621802'
    ]);
    assert.deepEqual(await evaluate("[...document.querySelectorAll('.pass-office > span')].map(node => node.textContent)"),
      ['8940456060 · 8110868818', 'weldingthozhilargalsangam@gmail.com']);
    assert.ok(await evaluate("document.querySelector('.member-pass--front .pass-brand__flag')?.getAttribute('src') === '/images/wts-official-flag-artwork.png'"), 'official flag appears on the front of the ID Card');
    assert.ok(await until(() => evaluate("document.querySelector('.member-pass--front .pass-brand__flag')?.naturalWidth > 0"), 'ID card flag loads'));
    assert.ok(await evaluate("(() => { const flag = document.querySelector('.member-pass--front .pass-brand__flag-frame').getBoundingClientRect(); const card = document.querySelector('.member-pass--front').getBoundingClientRect(); return flag.right <= card.right && flag.left > card.left + card.width / 2 && flag.top < card.top + 90; })()"), 'flag is in the front top-right corner');
    assert.equal(await evaluate("document.querySelector('.site-footer a[href^=\"mailto:\"]')?.textContent"),
      'weldingthozhilargalsangam@gmail.com');
    assert.ok(await evaluate(`(() => {
      const lines = [...document.querySelectorAll('.member-pass--front .pass-office p > span')];
      return lines.length === 2 && lines.every(line => getComputedStyle(line).fontWeight >= 700 && line.getBoundingClientRect().height <= parseFloat(getComputedStyle(line).lineHeight) + 1 && line.scrollWidth <= line.clientWidth);
    })()`), 'approved office address fits exactly two visual lines');
    assert.equal(await evaluate("document.querySelector('.pass-front-fields .pass-field:nth-child(2) dt')?.textContent"), 'POSTING');
    assert.equal(await evaluate("document.querySelectorAll('.pass-verified-badge').length"), scenario.approved ? 1 : 0);
    assert.ok(await until(() => evaluate("document.querySelector('.pass-portrait > img:not(.pass-verified-badge)')?.naturalWidth > 0"), 'protected synthetic photo loads'));
    assert.equal(await evaluate("document.querySelector('.card-preview__heading [role=status]') !== null"), !scenario.approved);
    if (scenario.approved) assert.ok(await evaluate(`(() => {
      const badge = document.querySelector('.pass-verified-badge').getBoundingClientRect();
      const photo = document.querySelector('.pass-portrait').getBoundingClientRect();
      const name = document.querySelector('.pass-name').getBoundingClientRect();
      const card = document.querySelector('.member-pass--front').getBoundingClientRect();
      return document.querySelector('.pass-verified-badge').naturalWidth > 0 && getComputedStyle(document.querySelector('.pass-verified-badge')).zIndex === '2' &&
        badge.width <= 36 && badge.height <= 36 && badge.left >= photo.left && badge.top >= photo.top + photo.height / 2 &&
        badge.right < card.right && badge.bottom < name.top;
    })()`), 'VERIFIED sticker stays at photo bottom right without covering face, name or card edge');
    assert.ok(await until(() => evaluate("[...document.querySelectorAll('.pass-signatures img')].length === 3 && [...document.querySelectorAll('.pass-signatures img')].every(img => img.complete && img.naturalWidth > 0)"), 'three authenticated officer signature images'));
    assert.deepEqual(await evaluate("[...document.querySelectorAll('.pass-signatures > div')].map(node => [node.querySelector('strong').textContent, ...[...node.querySelectorAll('small')].map(x => x.textContent)])"), [
      ['A. முரளிதரன்', 'மாநில தலைவர்', 'State President'],
      ['K. சங்கர்', 'மாநில பொதுச் செயலாளர்', 'State General Secretary'],
      ['S. விக்னேஷ்', 'மாநில பொருளாளர்', 'State Treasurer']
    ]);
    assert.ok(await evaluate("!document.querySelector('.pass-president') && !document.querySelector('.membership-card').textContent.includes('President’s Home Address') && !document.querySelector('.membership-card').textContent.includes(\"President's Home Address\")"), 'President home address section is absent from both card sides');
    assert.ok(await evaluate("!document.querySelector('.member-pass--back .pass-office')"), 'no office address section remains on the back');
    if (!scenario.approved && scenario.president) assert.ok(await evaluate(`!document.querySelector('.membership-card').textContent.includes(${JSON.stringify(scenario.president)})`), 'unapproved President address is not rendered');
    assert.equal(await evaluate("document.querySelector('.member-pass--front .pass-id dd').textContent"), card.displayMemberId);
    assert.equal(await evaluate("document.querySelector('.member-pass--back').textContent.includes('Member ID')"), false);
    assert.ok(await evaluate(`(() => {
      const back = document.querySelector('.member-pass--back');
      const verse = back.querySelector('.pass-thirukkural');
      const qr = back.querySelector('.pass-website-qr');
      const footer = back.querySelector('.pass-return-note');
      const lines = [...verse.querySelectorAll('p span')];
      return lines.length === 2 && lines[0].textContent === 'தெய்வத்தான் ஆகா தெனினும் முயற்சிதன்' &&
        lines[1].textContent === 'மெய்வருத்தக் கூலி தரும்.' &&
        !back.textContent.includes('திருக்குறள் எண்: 619') && !back.textContent.includes('அதிகாரம் 62') &&
        getComputedStyle(verse).textAlign === 'left' && Number(getComputedStyle(verse.querySelector('p')).fontWeight) >= 700 &&
        lines.every(line => line.scrollWidth <= line.clientWidth && line.getBoundingClientRect().left === verse.querySelector('p').getBoundingClientRect().left) &&
        lines[1].getBoundingClientRect().top > lines[0].getBoundingClientRect().top &&
        verse.getBoundingClientRect().top > qr.getBoundingClientRect().bottom &&
        verse.getBoundingClientRect().bottom <= footer.getBoundingClientRect().top;
    })()`), 'exact two-line bold Tamil verse is left-aligned below QR without clipping or footer overlap');
    if (mode === 'corrected-member') {
      assert.equal(await evaluate("document.querySelector('.pass-name dd').textContent"), card.name);
      assert.equal(await evaluate("document.querySelector('.pass-front-fields .pass-field:nth-child(3) dd').textContent"), card.district);
      assert.equal(await evaluate("document.querySelector('.pass-back-fields .pass-field:nth-child(2) dd').textContent"), card.phoneNumber);
      assert.equal(await evaluate("document.querySelector('.pass-back-fields .pass-field:last-child dd').textContent"), card.permanentAddress);
      assert.equal(card.issueDate, '2026-10-21'); assert.equal(card.expiresAt, '2029-10-21');
    }
    assert.ok(await evaluate("!document.querySelector('.membership-card').textContent.toLowerCase().includes('aadhaar')"));
    assert.equal(await evaluate("document.querySelector('.pass-brand__names > span').textContent"), 'Welding Thozhilalar Sangam');
    assert.equal(await evaluate("document.querySelector('.pass-brand__names strong').textContent"), facebook);
    assert.ok(await evaluate("document.querySelector('.pass-brand img').getAttribute('src') === '/wts-logo-client-transparent.png' && getComputedStyle(document.querySelector('.pass-brand img')).objectFit === 'contain'"));
    for (const width of [320, 390, 1440]) {
      await command('Emulation.setDeviceMetricsOverride', { width, height: 1100, deviceScaleFactor: 1, mobile: width < 600 });
      if (scenario.approved) assert.ok(await evaluate(`(() => {
        const badge = document.querySelector('.pass-verified-badge').getBoundingClientRect();
        const photo = document.querySelector('.pass-portrait').getBoundingClientRect();
        const name = document.querySelector('.pass-name').getBoundingClientRect();
        const front = document.querySelector('.member-pass--front').getBoundingClientRect();
        return badge.left >= photo.left && badge.top >= photo.top + photo.height / 2 && badge.right < front.right && badge.bottom < name.top;
      })()`), `VERIFIED badge fits beside the photo at ${width}px`);
      assert.ok(await evaluate(`(() => {
        const icons = [...document.querySelectorAll('.pass-contact-icon')].map(node => node.getBoundingClientRect());
        const logo = document.querySelector('.pass-brand img').getBoundingClientRect();
        const names = document.querySelector('.pass-brand__names').getBoundingClientRect();
        const identity = document.querySelector('.pass-brand__identity').getBoundingClientRect();
        const office = document.querySelector('.pass-office').getBoundingClientRect();
        const portrait = document.querySelector('.pass-portrait').getBoundingClientRect();
        const english = document.querySelector('.pass-brand__names > span').getBoundingClientRect();
        const tamil = document.querySelector('.pass-brand__names strong').getBoundingClientRect();
        const front = document.querySelector('.member-pass--front').getBoundingClientRect();
        const centered = r => Math.abs((r.left + r.right) / 2 - (front.left + front.right) / 2) < 2;
        const address = [...document.querySelectorAll('.pass-office p > span')];
        const light = selector => { const c = getComputedStyle(document.querySelector(selector)).backgroundColor.match(/\\d+/g).map(Number); return c[0] > 220 && c[1] > 180 && c[2] > 90; };
        return icons.every(r => r.width === 12 && r.height === 12 && Math.abs(r.x - icons[0].x) < 1) &&
          logo.left >= front.left && logo.right < (front.left + front.right) / 2 && centered(names) && centered(english) && centered(tamil) && getComputedStyle(document.querySelector('.pass-brand__names')).textAlign === 'center' &&
          address.every(line => parseFloat(getComputedStyle(line.parentElement).fontSize) >= 12 && line.scrollWidth <= line.clientWidth) &&
          light('.pass-brand') && light('.pass-back-heading') && light('.pass-return-note') &&
          identity.bottom <= office.top && office.bottom < portrait.top && getComputedStyle(document.querySelector('.pass-office')).textAlign === 'center' &&
          [...document.querySelectorAll('.pass-organization-contact dd, .pass-office p, .pass-brand__names')].every(node => node.scrollWidth <= node.clientWidth && node.scrollHeight <= node.clientHeight + 1) && document.documentElement.scrollWidth <= innerWidth;
      })()`), `centered titles, larger address, light card panels and wrapped values fit ${width}px`);
    }
    const screenshot = await command('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true });
    await writeFile(path.join(output, 'preview.png'), Buffer.from(screenshot.data, 'base64'));
    // Exercise both PNG fallback and PDF download from the mobile viewport.
    await command('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
    await command('Network.setBlockedURLs', { urls: ['*jspdf*'] });
    await evaluate("[...document.querySelectorAll('button')].find(button => button.textContent.trim() === 'Download ID Card').click()");
    await until(async () => (await readdir(output)).filter(name => /-(FRONT|BACK)\.png$/.test(name)).length === 2, 'separate PNG fallback');
    const pngNames = (await readdir(output)).filter(name => /-(FRONT|BACK)\.png$/.test(name));
    const front = pngRaster(await readFile(path.join(output, pngNames.find(name => name.endsWith('-FRONT.png')))));
    const back = pngRaster(await readFile(path.join(output, pngNames.find(name => name.endsWith('-BACK.png')))));
    for (const raster of [front, back]) assert.deepEqual([raster.width, raster.height], [638, 1012], 'each PNG is one full-size CR80 side');
    await command('Network.setBlockedURLs', { urls: [] });
    // Wait for the old download to settle before reload; otherwise readiness can
    // observe the old DOM and try to click its transient 'Preparing' button.
    await until(() => evaluate("[...document.querySelectorAll('button')].some(button => button.textContent.trim() === 'Download ID Card' && !button.disabled)"), 'PNG export settled');
    await evaluate('window.__cardReloadMarker = true');
    await command('Page.reload');
    await until(() => evaluate("!window.__cardReloadMarker && document.querySelectorAll('.pass-contact-icon').length === 4 && [...document.querySelectorAll('button')].some(button => button.textContent.trim() === 'Download ID Card' && !button.disabled)"), 'new document card reload');
    await evaluate("[...document.querySelectorAll('button')].find(button => button.textContent.trim() === 'Download ID Card').click()");
    const pdfName = await until(async () => (await readdir(output)).find(name => name.endsWith('.pdf')), 'PDF download');
    const pdf = await readFile(path.join(output, pdfName));
    assert.equal((pdf.toString('latin1').match(/\/Type \/Page\b/g) || []).length, 2, 'PDF contains front and back');
    const pageSizes = [...pdf.toString('latin1').matchAll(/\/MediaBox\s*\[0 0 ([\d.]+) ([\d.]+)\]/g)];
    assert.equal(pageSizes.length, 2, 'both PDF pages declare a physical card size');
    for (const [, width, height] of pageSizes) assert.ok(
      Math.abs(Number(width) * 25.4 / 72 - 53.98) < 0.02 && Math.abs(Number(height) * 25.4 / 72 - 85.60) < 0.02,
      'PDF page measures 53.98 × 85.60 mm');
    const images = pdfRasters(pdf); assert.equal(images.length, 2, 'PDF embeds both card rasters');
    for (const raster of images) assert.deepEqual([raster.width, raster.height], [638, 1012], 'PDF embeds a full-resolution card side');
    const geometry = await evaluate('window.__exportGeometry');
    assertIconPixels(back, geometry);
    assertContentPixels([front, back], geometry);
    assertFlagPixels(front, geometry);
    assert.equal(qrDestination(back), 'https://www.weldingthozhilalarsangam.com/', 'PNG back QR scans to official HTTPS website');
    if (scenario.approved) assertBadgePixels(front, geometry);
    assertIconPixels(images[1], geometry);
    assertContentPixels(images, geometry);
    assertFlagPixels(images[0], geometry);
    assert.equal(qrDestination(images[1]), 'https://www.weldingthozhilalarsangam.com/', 'PDF back QR scans to official HTTPS website');
    if (scenario.approved) assertBadgePixels(images[0], geometry);
    console.log(`PASS ${mode}: separate 638 × 1012 PNG sides and 53.98 × 85.60 mm PDF retain card content`);
    if (mode === 'corrected-member') {
      const zip = await evaluate(`(async () => {
        const { buildDistrictCardZip } = await import('/src/api/bulkIdCards.js');
        const result = await buildDistrictCardZip('Madurai');
        const bytes = new Uint8Array(await result.blob.arrayBuffer());
        const text = new TextDecoder('latin1').decode(bytes);
        return { count: result.count, signature: String.fromCharCode(...bytes.slice(0, 4)),
          filename: text.includes('WTS-IDCARD-WTS-2026-000001'), pdf: text.includes('%PDF-'),
          pageSizes: [...text.matchAll(/\\/MediaBox\\s*\\[0 0 ([\\d.]+) ([\\d.]+)\\]/g)].map((match) => match.slice(1).map(Number)),
          festival: text.includes('Happy New Year 2027') };
      })()`);
      assert.equal(zip.count, 1, 'bulk ZIP contains one approved synthetic member');
      assert.equal(zip.signature, 'PK\u0003\u0004', 'bulk output is a ZIP file');
      assert.ok(zip.filename && zip.pdf && !zip.festival, 'ZIP contains the ID card PDF without festival decorations');
      assert.equal(zip.pageSizes.length, 2, 'bulk card PDF has both sides');
      for (const [width, height] of zip.pageSizes) assert.ok(
        Math.abs(width * 25.4 / 72 - 53.98) < 0.02 && Math.abs(height * 25.4 / 72 - 85.60) < 0.02,
        'bulk PDF preserves CR80 physical size');
      console.log('PASS synthetic admin bulk ZIP: approved card, both CR80 pages, no festival artwork');
    }
    await command('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1100, deviceScaleFactor: 1, mobile: false });
    if (mode === 'missing-addresses') {
      await command('Page.navigate', { url: `${origin}/register` });
      await until(() => evaluate("document.querySelector('.form-panel form') !== null"), 'registration form');
      assert.ok(await evaluate("!document.querySelector('input[autocomplete=one-time-code]') && [...document.querySelectorAll('button')].some(button => button.textContent.trim() === 'Continue')"), 'registration starts without OTP');
      await evaluate(`(() => {
        const fields = document.querySelectorAll('.form-panel input');
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
        for (const [field, value] of [[fields[0], 'Synthetic Member'], [fields[1], '9876543210']]) {
          setter.call(field, value); field.dispatchEvent(new Event('input', { bubbles: true }));
        }
        document.querySelector('.form-panel form').requestSubmit();
      })()`);
      await until(() => evaluate("document.querySelector('.registration-form') !== null"), 'registration details without OTP');
      assert.ok(await evaluate(`(() => {
        const address = document.querySelector('textarea[name=permanentAddress]');
        const pin = document.querySelector('input[name=pincode]');
        const aadhaar = document.querySelector('input[name=aadhaarNumber]');
        return address?.closest('label')?.textContent.includes('முழு முகவரி மற்றும் அஞ்சல் குறியீடு / Full Address with Pincode') &&
          address.placeholder.includes('வீட்டு எண்') && pin?.required && pin.maxLength === 6 &&
          aadhaar && !aadhaar.required && aadhaar.closest('label')?.textContent.includes('Aadhaar Number (Optional)') &&
          !aadhaar.closest('label')?.querySelector('.required-star') &&
          !document.querySelector('input[name=aadhaarPhoto], input[type=file][name*=aadhaar i]');
      })()`), 'full address, required pincode and optional Aadhaar number without photo upload');
      assert.ok(await evaluate("!document.querySelector('input[autocomplete=one-time-code]')"));
      assert.ok(await evaluate(`(() => {
        const box = document.querySelector('input[name="consentAccepted"]');
        const headings = [...document.querySelectorAll('.registration-form .tamil-document h3')];
        const rules = document.querySelector('.registration-full-rules');
        return box && !box.checked && rules && !rules.open &&
          rules.querySelector('summary').textContent.includes('Read Full Rules') &&
          box.closest('label').textContent.includes('நான் வழங்கிய தகவல்கள் அனைத்தும் உண்மையானவை') && headings.length === 10 &&
          document.querySelector('.registration-form .tamil-document').textContent.includes('மூன்று ஆண்டுகளுக்கு ஒருமுறை அடையாள அட்டை புதுப்பித்து') &&
          document.querySelector('.registration-form .tamil-document').textContent.includes('நமது சங்கத்தின் முக்கியக் கொள்கை');
      })()`), 'short consent is visible and all ten registration rules remain available in the full-rules section');
      await evaluate(`(() => {
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
        for (const [name, value] of [['dateOfBirth', '29-02-2000'], ['pincode', '600001']]) {
          const input = document.querySelector('input[name=' + name + ']');
          setter.call(input, value); input.dispatchEvent(new Event('input', { bubbles: true }));
        }
        const address = document.querySelector('textarea[name=permanentAddress]');
        Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(address, 'Synthetic restored address');
        address.dispatchEvent(new Event('input', { bubbles: true }));
        document.dispatchEvent(new Event('visibilitychange'));
      })()`);
      await until(() => evaluate("sessionStorage.getItem('wtsRegistrationDraftV1')?.includes('Synthetic restored address')"), 'registration draft persisted');
      assert.ok(await evaluate("!sessionStorage.getItem('wtsRegistrationDraftV1').includes('password') && !sessionStorage.getItem('wtsRegistrationDraftV1').includes('aadhaarPhoto')"));
      await command('Page.reload');
      await until(() => evaluate("document.querySelector('.form-panel form') !== null && document.querySelector('.notice.success')?.textContent.includes('Your registration details have been restored.')"), 'draft recovery notice');
      await evaluate("document.querySelector('.form-panel form').requestSubmit()");
      await until(() => evaluate("document.querySelector('textarea[name=permanentAddress]')?.value === 'Synthetic restored address' && document.querySelector('input[name=dateOfBirth]')?.value === '29-02-2000'"), 'draft form values restored');
      console.log('PASS registration: identity continues to details without OTP or a write request');
      await command('Page.navigate', { url: `${origin}/about` });
      await until(() => evaluate("document.querySelectorAll('.tamil-document__body h1[id^=part-]').length === 8"), 'full About page');
      await until(() => evaluate("document.querySelectorAll('.about-members__grid .leadership-card').length === 8"), 'eight synthetic About profiles');
      assert.ok(await evaluate(`(() => {
        const cards = [...document.querySelectorAll('.about-members__grid .leadership-card')];
        return cards.every((card, index) => card.querySelector('h3')?.textContent === 'Synthetic Member ' + (index + 1) &&
          card.querySelector('img')?.getAttribute('src')?.endsWith('synthetic-' + (index + 1) + '.png')) &&
          cards.every((card, index) => index === 6
            ? card.textContent.includes('\u0b9a\u0bc7\u0bb2\u0bae\u0bcd')
            : !card.textContent.includes('\u0b9a\u0bc7\u0bb2\u0bae\u0bcd')) &&
          getComputedStyle(document.querySelector('.about-members__grid')).gridTemplateColumns.split(' ').length === 4;
      })()`), 'eight ordered portraits, optional district and desktop grid');
      assert.ok(await evaluate(`(() => {
        const body = document.querySelector('.tamil-document__body');
        return [...body.querySelectorAll('h3')].filter(h => h.textContent.startsWith('விதி ')).length === 30 &&
          body.textContent.includes('மூன்று ஆண்டுகளுக்கு ஒருமுறை உறுப்பினர் அடையாள அட்டை புதுப்பித்து') &&
          document.querySelector('#recommendations + ol')?.querySelectorAll('li').length === 5 &&
          body.textContent.includes('சங்கத்தின் இறுதி உறுதிமொழி');
      })()`), 'all About rules, recommendations and pledge render');
      await command('Emulation.setDeviceMetricsOverride', { width: 390, height: 850, deviceScaleFactor: 1, mobile: true });
      assert.ok(await evaluate('document.documentElement.scrollWidth <= innerWidth'), 'About page fits mobile viewport');
      assert.equal(await evaluate("getComputedStyle(document.querySelector('.about-members__grid')).gridTemplateColumns.split(' ').length"), 1, 'About cards stack on mobile');
      console.log('PASS About: 8 parts, 30 rules, 5 recommendations, pledge and mobile layout');
    }
    if (mode === 'approved-long-addresses') {
      await command('Page.navigate', { url: `${origin}/register` });
      await until(() => evaluate("document.querySelector('.form-panel form') !== null"), 'OTP-required registration form');
      assert.ok(await evaluate("[...document.querySelectorAll('button')].some(button => button.textContent.trim() === 'Send OTP') && !document.querySelector('.registration-form')"), 'explicit required-OTP mode retains verification step');
      console.log('PASS registration: required-OTP mode retains the verification step');
    }
    socket.close(); socket = null;
    chrome.kill(); await new Promise(resolve => chrome.once('exit', resolve)); chrome = null;
    frontend.kill(); await new Promise(resolve => frontend.once('exit', resolve)); frontend = null;
  }
  assert.equal(unexpectedRequests, 0, 'no registration/write or unexpected API requests');
  console.log(`ALL SOCIAL EXPORT CHECKS PASSED. No MongoDB access. Artifacts: ${runRoot}`);
} finally {
  socket?.close(); chrome?.kill(); frontend?.kill();
  await new Promise(resolve => mock.close(resolve));
}
