import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';

// Read-only production smoke test. No login, registration or member writes.
const root = path.resolve(import.meta.dirname, '..');
const manifest = JSON.parse(readFileSync(path.join(root, 'server/Assets/AboutMembers/manifest.json'), 'utf8'));
const site = 'https://www.weldingthozhilalarsangam.com';
const api = 'https://welding-thozhilalar-sangam.onrender.com';
const output = path.join(root, 'artifacts', `live-release-${Date.now()}`);
await mkdir(output, { recursive: true });
const binary = process.env.WTS_TEST_BROWSER || ['C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(existsSync);
assert.ok(binary, 'Chrome or Edge is required');
for (const endpoint of ['/health/live', '/health/ready']) {
  const response = await fetch(api + endpoint);
  assert.equal(response.status, 200, `${endpoint} is healthy`);
}
const catalogResponse = await fetch(api + '/api/about-members');
assert.equal(catalogResponse.status, 200, 'public About API exists');
const catalog = await catalogResponse.json();
assert.equal(catalog.length, 8, 'public API serves eight profiles');
assert.deepEqual(catalog.map(({ name, posting, district, photoUrl }) => ({ name, posting, district, photoUrl })),
  manifest.map(member => ({ name: member.name, posting: member.posting, district: member.district,
    photoUrl: `/images/about-members/${member.photo}` })));
const flagResponse = await fetch(`${site}/images/wts-official-flag-artwork.png`);
assert.equal(flagResponse.status, 200, 'new official flag is deployed');
assert.equal(createHash('sha256').update(Buffer.from(await flagResponse.arrayBuffer())).digest('hex'),
  createHash('sha256').update(readFileSync(path.join(root, 'client/public/images/wts-official-flag-artwork.png'))).digest('hex'));
for (const member of manifest) {
  const response = await fetch(`${site}/images/about-members/${member.photo}`);
  assert.equal(response.status, 200, `${member.photo} is deployed`);
  assert.match(response.headers.get('content-type') || '', /^image\/png/, `${member.photo} has image MIME`);
  assert.equal(createHash('sha256').update(Buffer.from(await response.arrayBuffer())).digest('hex'), member.sha256,
    `${member.photo} matches the client-approved artwork`);
}
const browser = spawn(binary, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
  '--disable-background-networking', '--remote-debugging-port=0', `--user-data-dir=${output}`, 'about:blank'],
{ windowsHide: true, stdio: 'ignore' });
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(action, label, timeout = 45000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) { try { const value = await action(); if (value) return value; } catch {} await pause(150); }
  throw new Error(`Timed out: ${label}`);
}
let socket;
try {
  const port = await until(async () => (await readFile(path.join(output, 'DevToolsActivePort'), 'utf8')).split('\n')[0], 'browser');
  const target = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' })).json();
  socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
  let sequence = 0; const pending = new Map();
  socket.onmessage = ({ data }) => {
    const message = JSON.parse(data); const item = pending.get(message.id); if (!item) return;
    pending.delete(message.id); clearTimeout(item.timer);
    message.error ? item.reject(new Error(message.error.message)) : item.resolve(message.result);
  };
  const command = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++sequence; const timer = setTimeout(() => { pending.delete(id); reject(new Error(`Timed out: ${method}`)); }, 45000);
    pending.set(id, { resolve, reject, timer }); socket.send(JSON.stringify({ id, method, params }));
  });
  const evaluate = async expression => {
    const result = await command('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (result.exceptionDetails) throw new Error(JSON.stringify(result.exceptionDetails));
    return result.result.value;
  };
  await command('Page.enable'); await command('Runtime.enable');
  await command('Emulation.setDeviceMetricsOverride', { width: 1365, height: 900, deviceScaleFactor: 1, mobile: false });
  await command('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] });
  await command('Page.navigate', { url: site });
  await until(() => evaluate("document.querySelector('.header-flag__canvas') !== null && document.querySelectorAll('.leadership-card img').length === 3"), 'live header and leadership');
  const header = await evaluate("(() => { const logo = document.querySelector('.brand-logo'); const flag = document.querySelector('.header-flag__canvas'); const r = flag.getBoundingClientRect(); return { logo: logo.getBoundingClientRect().toJSON(), flag: r.toJSON(), admin: document.querySelector('.nav-admin').getBoundingClientRect().toJSON(), radius: getComputedStyle(logo).borderRadius, login: document.querySelector('.nav-admin').getAttribute('href') }; })()");
  assert.ok(header.logo.width > 0 && header.logo.x < header.flag.x && header.flag.width > 0 &&
    header.flag.x >= header.admin.right && header.radius === '50%' && header.login === '/admin/login');
  await until(() => evaluate("(() => { const canvas = document.querySelector('.header-flag__canvas'); const image = document.querySelector('.header-flag__static'); const ctx = canvas.getContext('2d'); return image.complete && image.naturalWidth === 1536 && image.naturalHeight === 1024 && [[100,130],[500,130],[300,340]].every(([x,y]) => ctx.getImageData(x,y,1,1).data[3] > 0); })()"), 'both live flags and bottom emblem are drawn');
  await writeFile(path.join(output, 'desktop-header.png'), Buffer.from((await command('Page.captureScreenshot', { format: 'png' })).data, 'base64'));
  const clip = { x: header.flag.x, y: header.flag.y, width: header.flag.width, height: header.flag.height, scale: 3 };
  const before = (await command('Page.captureScreenshot', { format: 'png', clip })).data;
  await pause(800);
  const after = (await command('Page.captureScreenshot', { format: 'png', clip })).data;
  await writeFile(path.join(output, 'flag-before.png'), Buffer.from(before, 'base64'));
  await writeFile(path.join(output, 'flag-after.png'), Buffer.from(after, 'base64'));
  assert.notEqual(before, after, 'live flag visibly waves');
  await command('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  assert.ok(await evaluate("getComputedStyle(document.querySelector('.header-flag__canvas')).display === 'none' && getComputedStyle(document.querySelector('.header-flag__still')).display !== 'none'"));
  await command('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] });
  await command('Page.navigate', { url: `${site}/about` });
  await until(() => evaluate("document.querySelectorAll('.about-members__grid img').length === 8"), 'live About cards');
  for (let index = 0; index < 8; index++) {
    await evaluate(`document.querySelectorAll('.about-members__grid img')[${index}].scrollIntoView({ block: 'center' })`);
    await until(() => evaluate(`document.querySelectorAll('.about-members__grid img')[${index}].complete && document.querySelectorAll('.about-members__grid img')[${index}].naturalWidth > 0`), `live approved portrait ${index + 1}`);
  }
  const cards = await evaluate("[...document.querySelectorAll('.about-members__grid .leadership-card')].map(card => ({ name: card.querySelector('h3').textContent, posting: card.querySelector('p').textContent, district: card.querySelectorAll('p')[1]?.textContent || null, photo: card.querySelector('img').getAttribute('src') }))");
  assert.deepEqual(cards, manifest.map(member => ({ name: member.name, posting: member.posting,
    district: member.district, photo: `/images/about-members/${member.photo}` })));
  assert.equal(await evaluate("getComputedStyle(document.querySelector('.about-members__grid')).gridTemplateColumns.split(' ').length"), 4);
  await command('Emulation.setDeviceMetricsOverride', { width: 390, height: 850, deviceScaleFactor: 1, mobile: true });
  assert.ok(await evaluate("getComputedStyle(document.querySelector('.about-members__grid')).gridTemplateColumns.split(' ').length === 1 && document.documentElement.scrollWidth <= innerWidth"));
  await command('Page.navigate', { url: `${site}/gallery` });
  await until(() => evaluate("document.querySelectorAll('.gallery-member-card').length === 8"), 'eight live gallery portraits');
  assert.deepEqual(await evaluate("[...document.querySelectorAll('.gallery-member-card')].map(card => ({ name: card.querySelector('h2').textContent, posting: card.querySelector('p').textContent, photo: card.querySelector('img').getAttribute('src') }))"),
    manifest.map(member => ({ name: member.name, posting: member.posting, photo: `/images/about-members/${member.photo}` })));
  assert.ok(await evaluate("![...document.querySelectorAll('.website-items article')].some(card => /T \\. பாலசுப்பிரமணியன்|A \\. முரளிதரன்|K \\. சங்கர்/.test(card.textContent))"), 'old three gallery photos are absent');
  await command('Page.navigate', { url: site });
  await until(() => evaluate("document.querySelector('.menu-toggle') !== null"), 'mobile header');
  assert.ok(await evaluate("document.querySelector('.header-flag__canvas').getBoundingClientRect().width > 0 && document.querySelector('.header-flag__canvas').getBoundingClientRect().right <= innerWidth && document.documentElement.scrollWidth <= innerWidth"));
  const mobileClip = await evaluate("(() => { const r = document.querySelector('.header-flag__canvas').getBoundingClientRect(); return { x: r.x + scrollX, y: r.y + scrollY, width: r.width, height: r.height, scale: 3 }; })()");
  const mobileBefore = (await command('Page.captureScreenshot', { format: 'png', clip: mobileClip })).data;
  await pause(800);
  const mobileAfter = (await command('Page.captureScreenshot', { format: 'png', clip: mobileClip })).data;
  await writeFile(path.join(output, 'mobile-header.png'), Buffer.from((await command('Page.captureScreenshot', { format: 'png' })).data, 'base64'));
  assert.notEqual(mobileBefore, mobileAfter, 'mobile flag visibly waves');
  console.log('PASS live API health, exact approved assets, waving flag, eight About photos and desktop/mobile layout');
} finally { socket?.close(); browser.kill(); }
