import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { existsSync, readFileSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';

const root = path.resolve(import.meta.dirname, '..');
const manifest = JSON.parse(readFileSync(path.join(root, 'server/Assets/AboutMembers/manifest.json'), 'utf8'));
const profiles = manifest.map((member, index) => ({ id: `verified-${index + 1}`, name: member.name,
  posting: member.posting, district: member.district, photoUrl: `/images/about-members/${member.photo}` }));
const api = createServer((request, response) => {
  response.setHeader('Access-Control-Allow-Origin', '*');
  response.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  if (request.method === 'OPTIONS') { response.writeHead(204).end(); return; }
  response.setHeader('Content-Type', 'application/json');
  if (request.url === '/api/about-members') response.end(JSON.stringify(profiles));
  else if (request.url === '/api/website-content') response.end(JSON.stringify({ aboutMarkdown: readFileSync(path.join(root, 'client/src/content/about-tamil.md'), 'utf8'), gallery: [
    { id: '4014ebe8-47a0-45f7-ad68-99775542b77e', title: 'Old Vice President', description: '', imagePath: '/uploads/content-old1.jpg', order: 1 },
    { id: '9e44e58b-10b0-41d2-8fcc-eba27d212eb2', title: 'Old President', description: '', imagePath: '/uploads/content-old2.jpg', order: 0 },
    { id: 'f1eb8776-f15d-4a77-8018-5e371f4c0dbd', title: 'Old Secretary', description: '', imagePath: '/uploads/content-old3.jpg', order: 2 },
    { id: 'event-photo', title: 'Event photo', description: 'Unrelated gallery item', imagePath: '', order: 3 }
  ] }));
  else if (request.url === '/api/districts' || request.url === '/api/district-officers') response.end('[]');
  else response.writeHead(404).end('{}');
});
await new Promise(resolve => api.listen(0, '127.0.0.1', resolve));
const profileDir = await mkdtemp(path.join(tmpdir(), 'wts-header-browser-'));
let vite, browser, socket;
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(action, label, timeout = 30000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) { try { const value = await action(); if (value) return value; } catch {} await pause(100); }
  throw new Error(`Timed out: ${label}`);
}
try {
  const vitePort = 5185;
  const origin = `http://127.0.0.1:${vitePort}`;
  vite = spawn(process.execPath, [path.join(root, 'client/node_modules/vite/bin/vite.js'), '--host', '127.0.0.1', '--port', String(vitePort), '--strictPort'], {
    cwd: path.join(root, 'client'), windowsHide: true, stdio: 'ignore',
    env: { ...process.env, VITE_API_BASE_URL: `http://127.0.0.1:${api.address().port}/api` }
  });
  await until(async () => (await fetch(origin)).ok, 'Vite');
  const binary = process.env.WTS_TEST_BROWSER || ['C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(existsSync);
  assert.ok(binary, 'Chrome or Edge is required');
  browser = spawn(binary, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
    '--disable-background-networking', '--remote-debugging-port=0', `--user-data-dir=${profileDir}`, 'about:blank'],
  { windowsHide: true, stdio: 'ignore' });
  const debugPort = await until(async () => (await readFile(path.join(profileDir, 'DevToolsActivePort'), 'utf8')).split('\n')[0], 'Chrome');
  const target = await (await fetch(`http://127.0.0.1:${debugPort}/json/new?about:blank`, { method: 'PUT' })).json();
  socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
  let sequence = 0; const pending = new Map(); const browserErrors = [];
  socket.onmessage = ({ data }) => {
    const message = JSON.parse(data);
    if (message.method === 'Runtime.exceptionThrown') browserErrors.push(message.params.exceptionDetails.text);
    if (message.method === 'Runtime.consoleAPICalled' && message.params.type === 'error') browserErrors.push(message.params.args.map(arg => arg.value || arg.description || '').join(' '));
    const item = pending.get(message.id); if (!item) return;
    pending.delete(message.id); clearTimeout(item.timer);
    message.error ? item.reject(new Error(message.error.message)) : item.resolve(message.result);
  };
  const command = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++sequence; const timer = setTimeout(() => { pending.delete(id); reject(new Error(`Timed out: ${method}`)); }, 30000);
    pending.set(id, { resolve, reject, timer }); socket.send(JSON.stringify({ id, method, params }));
  });
  const evaluate = async expression => {
    const result = await command('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (result.exceptionDetails) throw new Error(JSON.stringify(result.exceptionDetails));
    return result.result.value;
  };
  await command('Page.enable'); await command('Runtime.enable');
  await command('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] });
  await command('Emulation.setDeviceMetricsOverride', { width: 1365, height: 900, deviceScaleFactor: 1, mobile: false });
  await command('Page.navigate', { url: origin });
  await until(() => evaluate("document.querySelector('.header-flag__canvas') !== null"), 'header');
  const details = await evaluate("(() => { const flag = document.querySelector('.header-flag'); const logo = document.querySelector('.brand-logo'); const r = flag.getBoundingClientRect(); return { flagRect: r.toJSON(), logoRect: logo.getBoundingClientRect().toJSON(), adminRect: document.querySelector('.nav-admin').getBoundingClientRect().toJSON(), logoRadius: getComputedStyle(logo).borderRadius }; })()");
  assert.ok(details.flagRect.width >= 80 && details.flagRect.height > 0 && details.logoRect.right < details.flagRect.left && details.adminRect.right <= details.flagRect.left, 'logo left, flag right, Admin unobstructed');
  assert.equal(details.logoRadius, '50%');
  await until(() => evaluate("(() => { const canvas = document.querySelector('.header-flag__canvas'); const image = document.querySelector('.header-flag__static'); return image.complete && image.naturalWidth === 1536 && image.naturalHeight === 1024 && canvas.getContext('2d').getImageData(100, 130, 1, 1).data[3] > 0; })()"), 'complete official artwork is loaded and drawn');
  assert.ok(await evaluate("(() => { const c = document.querySelector('.header-flag__canvas').getContext('2d'); const left = c.getImageData(100,130,1,1).data; const right = c.getImageData(500,130,1,1).data; const emblem = c.getImageData(300,340,1,1).data; return left[0] > 80 && left[1] < 40 && right[0] > 80 && right[1] < 40 && emblem[0] > 150 && emblem[1] > 100 && emblem[3] > 200; })()"), 'both red flags and golden bottom emblem are drawn');
  assert.ok(await evaluate("(() => { const flag = document.querySelector('.header-flag'); const canvas = flag.querySelector('canvas'); const still = flag.querySelector('img'); return canvas.width / canvas.height === 1.5 && getComputedStyle(flag).overflow === 'visible' && getComputedStyle(still).objectFit === 'contain'; })()"), 'full aspect ratio and uncropped fallback');
  const clip = { ...details.flagRect, scale: 3 };
  const before = (await command('Page.captureScreenshot', { format: 'png', clip })).data;
  await pause(800);
  const after = (await command('Page.captureScreenshot', { format: 'png', clip })).data;
  await writeFile(path.join(root, 'artifacts/flag-wave-before.png'), Buffer.from(before, 'base64'));
  await writeFile(path.join(root, 'artifacts/flag-wave-after.png'), Buffer.from(after, 'base64'));
  await writeFile(path.join(root, 'artifacts/header-double-flag-desktop.png'), Buffer.from((await command('Page.captureScreenshot', { format: 'png' })).data, 'base64'));
  assert.notEqual(createHash('sha256').update(before).digest('hex'), createHash('sha256').update(after).digest('hex'), 'flag visibly waves');
  await command('Page.navigate', { url: `${origin}/about` });
  await until(() => evaluate("document.querySelectorAll('.about-members__grid img').length === 8"), 'eight verified cards');
  for (let index = 0; index < 8; index++) {
    await evaluate(`document.querySelectorAll('.about-members__grid img')[${index}].scrollIntoView({ block: 'center' })`);
    await until(() => evaluate(`document.querySelectorAll('.about-members__grid img')[${index}].complete && document.querySelectorAll('.about-members__grid img')[${index}].naturalWidth > 0`), `approved photo ${index + 1}`);
  }
  const cards = await evaluate("[...document.querySelectorAll('.about-members__grid .leadership-card')].map(card => ({ name: card.querySelector('h3').textContent, posting: card.querySelector('p').textContent, district: card.querySelectorAll('p')[1]?.textContent || null, photo: card.querySelector('img').getAttribute('src') }))");
  assert.deepEqual(cards, profiles.map(({ name, posting, district, photoUrl }) => ({ name, posting, district, photo: photoUrl })));
  await writeFile(path.join(root, 'artifacts/about-members-desktop.png'), Buffer.from((await command('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true })).data, 'base64'));
  await command('Page.navigate', { url: `${origin}/gallery` });
  await until(() => evaluate("document.querySelectorAll('.website-items img').length === 8"), 'eight gallery portraits');
  assert.ok(await evaluate("document.querySelectorAll('.website-items article').length === 9 && document.querySelector('.website-items').textContent.includes('Event photo') && !document.querySelector('.website-items').textContent.includes('Old Vice President') && !document.querySelector('.website-items').textContent.includes('Old President') && !document.querySelector('.website-items').textContent.includes('Old Secretary')"), 'legacy portraits are hidden and unrelated content remains');
  assert.deepEqual(await evaluate("[...document.querySelectorAll('.website-items img')].map(img => img.getAttribute('src'))"), profiles.map(profile => profile.photoUrl));
  for (let index = 0; index < 8; index++) {
    await evaluate(`document.querySelectorAll('.website-items img')[${index}].scrollIntoView({ block: 'center' })`);
    await until(() => evaluate(`document.querySelectorAll('.website-items img')[${index}].naturalWidth > 0`), `gallery photo ${index + 1}`);
  }
  await writeFile(path.join(root, 'artifacts/gallery-members-desktop.png'), Buffer.from((await command('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true })).data, 'base64'));
  await command('Page.navigate', { url: `${origin}/about` });
  await until(() => evaluate("document.querySelectorAll('.about-members__grid img').length === 8"), 'About page after gallery');
  await command('Emulation.setDeviceMetricsOverride', { width: 390, height: 850, deviceScaleFactor: 1, mobile: true });
  assert.ok(await evaluate("getComputedStyle(document.querySelector('.about-members__grid')).gridTemplateColumns.split(' ').length === 1 && document.documentElement.scrollWidth <= innerWidth"));
  const mobileFlag = await evaluate("(() => { const r = document.querySelector('.header-flag').getBoundingClientRect(); return { x: r.x + scrollX, y: r.y + scrollY, width: r.width, height: r.height, scale: 3 }; })()");
  assert.ok(mobileFlag.width > 0 && mobileFlag.x + mobileFlag.width <= 390);
  const mobileBefore = (await command('Page.captureScreenshot', { format: 'png', clip: mobileFlag })).data;
  await pause(800);
  const mobileAfter = (await command('Page.captureScreenshot', { format: 'png', clip: mobileFlag })).data;
  assert.notEqual(mobileBefore, mobileAfter, 'flag waves in the mobile header');
  await writeFile(path.join(root, 'artifacts/header-double-flag-mobile.png'), Buffer.from((await command('Page.captureScreenshot', { format: 'png' })).data, 'base64'));
  await command('Emulation.setDeviceMetricsOverride', { width: 320, height: 700, deviceScaleFactor: 1, mobile: true });
  assert.ok(await evaluate("(() => { const logo = document.querySelector('.brand-logo').getBoundingClientRect(); const flag = document.querySelector('.header-flag').getBoundingClientRect(); const menu = document.querySelector('.menu-toggle').getBoundingClientRect(); return logo.right < menu.left && menu.right <= flag.left && flag.right <= innerWidth && document.documentElement.scrollWidth <= innerWidth; })()"), 'logo, Menu and flag fit at 320px');
  await evaluate("document.querySelector('.menu-toggle').click()");
  assert.ok(await evaluate("document.querySelector('.topnav--open') !== null && document.querySelector('.header-flag').getBoundingClientRect().right <= innerWidth"), 'open mobile navigation does not overlap the flag');
  await command('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  assert.ok(await evaluate("getComputedStyle(document.querySelector('.header-flag__canvas')).display === 'none' && getComputedStyle(document.querySelector('.header-flag__still')).display !== 'none'"));
  assert.deepEqual(browserErrors.filter(error => !error.includes('React does not recognize the `%s` prop') || !error.includes('fetchPriority')), [], 'no new browser console errors or uncaught exceptions');
  console.log('PASS eight approved photos and manifest mappings render in desktop/mobile Chrome');
} finally {
  socket?.close(); browser?.kill(); vite?.kill(); api.close();
  await rm(profileDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
}
