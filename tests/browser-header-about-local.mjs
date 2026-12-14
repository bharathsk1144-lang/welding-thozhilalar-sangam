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
  else if (request.url === '/api/website-content') response.end(JSON.stringify({ aboutMarkdown: readFileSync(path.join(root, 'client/src/content/about-tamil.md'), 'utf8') }));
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
  let sequence = 0; const pending = new Map();
  socket.onmessage = ({ data }) => {
    const message = JSON.parse(data); const item = pending.get(message.id); if (!item) return;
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
  await until(() => evaluate("document.querySelector('.nav-admin__flag-wave') !== null"), 'header');
  const details = await evaluate("(() => { const flag = document.querySelector('.nav-admin__flag-wave'); const logo = document.querySelector('.brand-logo'); const r = flag.getBoundingClientRect(); return { flagDisplay: getComputedStyle(flag).display, flagRect: {x:r.x,y:r.y,width:r.width,height:r.height}, svg: flag.outerHTML.slice(0,400), logoRadius: getComputedStyle(logo).borderRadius, adminRect: document.querySelector('.nav-admin').getBoundingClientRect().toJSON() }; })()");
  assert.ok(details.flagRect.width > 0 && details.flagRect.height > 0, 'flag visible in desktop header');
  const clip = { ...details.flagRect, scale: 3 };
  const before = (await command('Page.captureScreenshot', { format: 'png', clip })).data;
  await pause(800);
  const after = (await command('Page.captureScreenshot', { format: 'png', clip })).data;
  await writeFile(path.join(root, 'artifacts/flag-wave-before.png'), Buffer.from(before, 'base64'));
  await writeFile(path.join(root, 'artifacts/flag-wave-after.png'), Buffer.from(after, 'base64'));
  assert.notEqual(createHash('sha256').update(before).digest('hex'), createHash('sha256').update(after).digest('hex'), 'flag visibly waves');
  await command('Page.navigate', { url: `${origin}/about` });
  await until(() => evaluate("document.querySelectorAll('.about-members__grid img').length === 8"), 'eight verified cards');
  for (let index = 0; index < 8; index++) {
    await evaluate(`document.querySelectorAll('.about-members__grid img')[${index}].scrollIntoView({ block: 'center' })`);
    await until(() => evaluate(`document.querySelectorAll('.about-members__grid img')[${index}].complete && document.querySelectorAll('.about-members__grid img')[${index}].naturalWidth > 0`), `approved photo ${index + 1}`);
  }
  const cards = await evaluate("[...document.querySelectorAll('.about-members__grid .leadership-card')].map(card => ({ name: card.querySelector('h3').textContent, posting: card.querySelector('p').textContent, district: card.querySelectorAll('p')[1]?.textContent || null, photo: card.querySelector('img').getAttribute('src') }))");
  assert.deepEqual(cards, profiles.map(({ name, posting, district, photoUrl }) => ({ name, posting, district, photo: photoUrl })));
  await command('Emulation.setDeviceMetricsOverride', { width: 390, height: 850, deviceScaleFactor: 1, mobile: true });
  assert.ok(await evaluate("getComputedStyle(document.querySelector('.about-members__grid')).gridTemplateColumns.split(' ').length === 1 && document.documentElement.scrollWidth <= innerWidth"));
  await evaluate("document.querySelector('.menu-toggle').click(); document.querySelector('.nav-admin__flag-wave').scrollIntoView({ block: 'center' })");
  const mobileFlag = await evaluate("(() => { const r = document.querySelector('.nav-admin__flag-wave').getBoundingClientRect(); return { x: r.x + scrollX, y: r.y + scrollY, width: r.width, height: r.height, scale: 3 }; })()");
  assert.ok(mobileFlag.width > 0 && mobileFlag.x + mobileFlag.width <= 390);
  const mobileBefore = (await command('Page.captureScreenshot', { format: 'png', clip: mobileFlag })).data;
  await pause(800);
  const mobileAfter = (await command('Page.captureScreenshot', { format: 'png', clip: mobileFlag })).data;
  assert.notEqual(mobileBefore, mobileAfter, 'flag waves in the mobile navigation');
  console.log('PASS eight approved photos and manifest mappings render in desktop/mobile Chrome');
} finally {
  socket?.close(); browser?.kill(); vite?.kill(); api.close();
  await rm(profileDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
}
