import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { existsSync, readFileSync } from 'node:fs';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';

// The fixture is created by SecurityRegression in a random, isolated database.
const fixture = JSON.parse(readFileSync(process.argv[2], 'utf8'));
assert.match(fixture.runRoot, /WTS_SecurityTests_|security-tests/i);
assert.match(fixture.apiUrl, /^http:\/\/127\.0\.0\.1:\d+$/);
const output = path.join(fixture.runRoot, 'registration-browser');
await mkdir(output, { recursive: true });
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function until(action, label, timeout = 45000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    try { const value = await action(); if (value) return value; } catch { /* page is changing */ }
    await delay(100);
  }
  throw new Error(`Timed out: ${label}`);
}
let vite, chrome, socket;
try {
  let port;
  for (const candidate of [5173, 5174, 5175]) {
    const probe = createServer();
    try {
      await new Promise((resolve, reject) => { probe.once('error', reject); probe.listen(candidate, '127.0.0.1', resolve); });
      port = candidate;
      await new Promise((resolve) => probe.close(resolve));
      break;
    } catch { probe.close(); }
  }
  assert.ok(port, 'allowed local Vite port available');
  const origin = `http://127.0.0.1:${port}`;
  vite = spawn(process.execPath, [path.join(fixture.root, 'client/node_modules/vite/bin/vite.js'),
    '--host', '127.0.0.1', '--port', String(port), '--strictPort'], {
    cwd: path.join(fixture.root, 'client'), windowsHide: true, stdio: 'ignore',
    env: { ...process.env, VITE_API_BASE_URL: `${fixture.apiUrl}/api` }
  });
  await until(async () => vite.exitCode === null && (await fetch(origin)).ok, 'isolated Vite');
  const binary = process.env.WTS_TEST_BROWSER || [
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
  ].find(existsSync);
  assert.ok(binary, 'Chrome or Edge required');
  const profile = path.join(output, 'chrome-profile');
  await mkdir(profile);
  chrome = spawn(binary, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
    '--disable-background-networking', '--remote-debugging-port=0', `--user-data-dir=${profile}`, 'about:blank'],
  { windowsHide: true, stdio: 'ignore' });
  const debugPort = await until(async () => (await readFile(path.join(profile, 'DevToolsActivePort'), 'utf8')).split('\n')[0], 'browser');
  const target = await (await fetch(`http://127.0.0.1:${debugPort}/json/new?about:blank`, { method: 'PUT' })).json();
  socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
  let sequence = 0;
  const pending = new Map();
  socket.onmessage = ({ data }) => {
    const message = JSON.parse(data);
    if (!message.id || !pending.has(message.id)) return;
    const item = pending.get(message.id); pending.delete(message.id); clearTimeout(item.timer);
    message.error ? item.reject(new Error(message.error.message)) : item.resolve(message.result);
  };
  const command = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++sequence;
    const timer = setTimeout(() => { pending.delete(id); reject(new Error(`Browser timeout: ${method}`)); }, 45000);
    pending.set(id, { resolve, reject, timer });
    socket.send(JSON.stringify({ id, method, params }));
  });
  const evaluate = async (expression) => {
    const result = await command('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (result.exceptionDetails) throw new Error(JSON.stringify(result.exceptionDetails));
    return result.result.value;
  };
  await command('Page.enable'); await command('Network.enable');
  await command('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: output });
  await command('Page.navigate', { url: `${origin}/register` });
  await until(() => evaluate("document.querySelector('.form-panel input[autocomplete=name]') !== null"), 'registration identity');
  await evaluate(`(() => {
    const inputs = document.querySelectorAll('.form-panel input');
    for (const [element, value] of [[inputs[0], 'Synthetic Duplicate'], [inputs[1], ${JSON.stringify(fixture.phone)}]]) {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(element, value);
      element.dispatchEvent(new Event('input', { bubbles: true }));
    }
    document.querySelector('.form-panel form').requestSubmit();
  })()`);
  await until(() => evaluate("document.querySelector('.form-panel .notice.error')?.textContent.includes('already registered')"), 'duplicate guidance');
  assert.ok(await evaluate("document.querySelector('a[href=\"/user-login\"]') !== null"));
  console.log('PASS browser duplicate mobile guidance and login route');

  await command('Page.navigate', { url: `${origin}/user-login` });
  await until(() => evaluate("document.querySelector('.user-login-card form') !== null"), 'login form');
  await evaluate(`(() => {
    const inputs = document.querySelectorAll('.user-login-card input');
    for (const [element, value] of [[inputs[0], ${JSON.stringify(fixture.phone)}], [inputs[1], ${JSON.stringify(fixture.password)}]]) {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(element, value);
      element.dispatchEvent(new Event('input', { bubbles: true }));
    }
    document.querySelector('.user-login-card form').requestSubmit();
  })()`);
  await until(() => evaluate("document.querySelector('.member-pass--front') !== null"), 'approved member card');
  assert.ok(await evaluate("document.querySelector('.pass-verified-badge') !== null"));
  const otherStatus = await evaluate(`fetch(${JSON.stringify(`${fixture.apiUrl}/api/users/${fixture.otherId}/id-card`)}, {
    headers: { Authorization: 'Bearer ' + sessionStorage.getItem('wtsUserToken') }
  }).then(response => response.status)`);
  assert.equal(otherStatus, 403);
  await command('Emulation.setDeviceMetricsOverride', { width: 375, height: 740, deviceScaleFactor: 1, mobile: true });
  assert.ok(await evaluate("document.querySelector('.member-pass--front').getBoundingClientRect().width <= innerWidth"));
  await command('Emulation.clearDeviceMetricsOverride');
  await evaluate("[...document.querySelectorAll('button')].find(button => button.textContent.trim() === 'Download ID Card').click()");
  const pdfName = await until(async () => (await readdir(output)).find((name) => name.endsWith('.pdf')), 'member PDF');
  const pdf = await readFile(path.join(output, pdfName));
  assert.equal(pdf.subarray(0, 4).toString(), '%PDF');
  await command('Page.reload', { ignoreCache: true });
  await until(() => evaluate("document.querySelector('.member-pass--front') !== null"), 'card after reload');
  console.log('PASS browser approved card, PDF, mobile width, reload and member ownership');

  await evaluate(`localStorage.setItem('adminToken', ${JSON.stringify(fixture.adminToken)})`);
  await command('Page.navigate', { url: `${origin}/admin/dashboard` });
  await until(() => evaluate(`[...document.querySelectorAll('select[aria-label="District filter"] option')].some(option => option.value === ${JSON.stringify(fixture.batchDistrict)})`), 'admin district filter');
  await evaluate(`(() => { const input = document.querySelector('#admin-member-search'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, '+91${fixture.phone}'); input.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  await until(() => evaluate(`document.querySelector('.member-search__row')?.textContent.includes(${JSON.stringify(fixture.phone)})`), 'global admin mobile search');
  assert.ok(await evaluate("document.querySelector('.member-search__row .pending-avatar') !== null && document.querySelector('.member-search__row a')?.getAttribute('href')?.startsWith('/admin/users/')"));
  console.log('PASS browser admin global mobile search with protected member photo');
  await evaluate(`(() => {
    const select = document.querySelector('select[aria-label="District filter"]');
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(select, ${JSON.stringify(fixture.batchDistrict)});
    select.dispatchEvent(new Event('change', { bubbles: true }));
  })()`);
  await until(() => evaluate("document.querySelector('.district-card-downloads')?.textContent.includes('1 approved cards eligible')"), 'approved district count');
  await command('Emulation.setDeviceMetricsOverride', { width: 375, height: 740, deviceScaleFactor: 1, mobile: true });
  assert.ok(await evaluate("document.querySelector('.district-card-downloads').getBoundingClientRect().width <= innerWidth"));
  await command('Emulation.clearDeviceMetricsOverride');
  await evaluate("[...document.querySelectorAll('button')].find(button => button.textContent.trim() === 'Download All ID Cards (ZIP)').click()");
  const zipName = await until(async () => (await readdir(output)).find((name) => name.endsWith('.zip')), 'district ZIP', 120000);
  const require = createRequire(path.join(fixture.root, 'client', 'package.json'));
  const { unzipSync } = require('fflate');
  const entries = unzipSync(await readFile(path.join(output, zipName)));
  const files = Object.entries(entries);
  assert.equal(files.length, 1);
  assert.match(files[0][0], /WTS-IDCARD-.*\.pdf$/);
  assert.ok(files[0][0].includes(fixture.batchMemberId));
  const exportedPdf = Buffer.from(files[0][1]);
  assert.equal(exportedPdf.subarray(0, 4).toString(), '%PDF');
  assert.equal((exportedPdf.toString('latin1').match(/\/Type\s*\/Page\b/g) || []).length, 2);
  console.log('PASS browser admin district ZIP contains exactly one approved two-page PDF');

  await evaluate(`(() => {
    const select = document.querySelector('select[aria-label="District filter"]');
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(select, 'Coimbatore');
    select.dispatchEvent(new Event('change', { bubbles: true }));
  })()`);
  await until(() => evaluate("document.querySelector('.district-card-downloads')?.textContent.includes('50 approved cards eligible')"), '50-card district count');
  await evaluate("[...document.querySelectorAll('button')].find(button => button.textContent.trim() === 'Download All ID Cards (ZIP)').click()");
  const largeZipName = 'WTS-IDCARDS-Coimbatore.zip';
  await until(async () => {
    if (!(await readdir(output)).includes(largeZipName)) return false;
    try { return Object.keys(unzipSync(await readFile(path.join(output, largeZipName)))).length === 50; }
    catch { return false; }
  }, '50-card district ZIP', 600000);
  const largeEntries = Object.entries(unzipSync(await readFile(path.join(output, largeZipName))));
  assert.equal(largeEntries.length, 50);
  assert.ok(largeEntries.every(([name, bytes]) => name.endsWith('.pdf') && Buffer.from(bytes).subarray(0, 4).toString() === '%PDF' &&
    (Buffer.from(bytes).toString('latin1').match(/\/Type\s*\/Page\b/g) || []).length === 2));
  console.log('PASS browser 50-card district ZIP contains 50 two-page PDFs');

  await command('Emulation.setDeviceMetricsOverride', { width: 1365, height: 900, deviceScaleFactor: 1, mobile: false });
  await command('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] });
  await command('Page.navigate', { url: `${origin}/` });
  await until(() => evaluate("document.querySelectorAll('.leadership-card img').length === 3"), 'public leadership portraits');
  const officers = await evaluate("[...document.querySelectorAll('.leadership-card')].map(card => ({ name: card.querySelector('h3')?.textContent, role: card.querySelector('p')?.textContent, image: card.querySelector('img')?.getAttribute('src') }))");
  assert.deepEqual(officers.map(({ role }) => role), ['மாநில தலைவர்', 'மாநில பொதுச் செயலாளர்', 'மாநில பொருளாளர்']);
  assert.deepEqual(officers.map(({ image }) => image), ['/images/officers/state-president.png', '/images/officers/state-general-secretary.png', '/images/officers/state-treasurer.png']);
  const flagPlacement = await evaluate("(() => { const logo = document.querySelector('.brand-logo').getBoundingClientRect(); const admin = document.querySelector('.nav-admin').getBoundingClientRect(); const flag = document.querySelector('.nav-admin__flag-wave'); return { moved: flag.closest('.nav-admin') !== null && flag.getBoundingClientRect().left >= admin.left, removedFromBrand: !document.querySelector('.brand .brand-flag'), cloth: flag.querySelectorAll('.nav-admin__flag-segment').length === 16 && getComputedStyle(flag.querySelector('.nav-admin__flag-segment')).animationName === 'wts-cloth-ripple', logoVisible: logo.width > 0 && getComputedStyle(document.querySelector('.brand-logo')).borderRadius === '50%' }; })()");
  assert.ok(flagPlacement.moved && flagPlacement.removedFromBrand && flagPlacement.cloth && flagPlacement.logoVisible,
    `header placement and cloth filter: ${JSON.stringify(flagPlacement)}`);
  const flagClip = await evaluate("(() => { const r = document.querySelector('.nav-admin__flag-wave').getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height, scale: 3 }; })()");
  const wavingBefore = (await command('Page.captureScreenshot', { format: 'png', clip: flagClip })).data;
  await delay(800);
  const wavingAfter = (await command('Page.captureScreenshot', { format: 'png', clip: flagClip })).data;
  await writeFile(path.join(output, 'flag-before.png'), Buffer.from(wavingBefore, 'base64'));
  await writeFile(path.join(output, 'flag-after.png'), Buffer.from(wavingAfter, 'base64'));
  assert.notEqual(createHash('sha256').update(wavingBefore).digest('hex'), createHash('sha256').update(wavingAfter).digest('hex'), 'flag artwork visibly deforms over time');
  await command('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  assert.ok(await evaluate("getComputedStyle(document.querySelector('.nav-admin__flag-wave')).display === 'none' && getComputedStyle(document.querySelector('.nav-admin__flag-static')).display !== 'none'"));
  await command('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] });
  for (const width of [320, 375]) {
    await command('Emulation.setDeviceMetricsOverride', { width, height: 740, deviceScaleFactor: 1, mobile: true });
    assert.ok(await evaluate("[...document.querySelectorAll('.leadership-card')].every(card => card.getBoundingClientRect().width <= innerWidth)"));
    await evaluate("document.querySelector('.menu-toggle')?.click()");
    assert.ok(await evaluate("document.querySelector('.nav-admin__flag-wave').getBoundingClientRect().right <= innerWidth && document.documentElement.scrollWidth <= innerWidth"));
    await evaluate("document.querySelector('.menu-toggle')?.click()");
  }
  await command('Emulation.clearDeviceMetricsOverride');
  await command('Emulation.setDeviceMetricsOverride', { width: 1365, height: 900, deviceScaleFactor: 1, mobile: false });
  await command('Page.navigate', { url: `${origin}/about` });
  await until(() => evaluate("document.querySelectorAll('.about-members__grid .leadership-card img').length === 8"), 'eight approved About cards');
  for (let index = 0; index < 8; index++) {
    await evaluate(`document.querySelectorAll('.about-members__grid img')[${index}].scrollIntoView({ block: 'center' })`);
    await until(() => evaluate(`document.querySelectorAll('.about-members__grid img')[${index}].complete && document.querySelectorAll('.about-members__grid img')[${index}].naturalWidth > 0`), `approved About photo ${index + 1}`);
  }
  const manifest = JSON.parse(readFileSync(path.join(fixture.root, 'server/Assets/AboutMembers/manifest.json'), 'utf8'));
  const cards = await evaluate("[...document.querySelectorAll('.about-members__grid .leadership-card')].map(card => ({ name: card.querySelector('h3').textContent, posting: card.querySelector('.leadership-card__copy p').textContent, district: card.querySelectorAll('.leadership-card__copy p')[1]?.textContent || null, photo: card.querySelector('img').getAttribute('src'), loaded: card.querySelector('img').naturalWidth > 0 }))");
  assert.deepEqual(cards.map(({ name, posting, district, photo, loaded }) => ({ name, posting, district, photo, loaded })),
    manifest.map(member => ({ name: member.name, posting: member.posting, district: member.district, photo: `/images/about-members/${member.photo}`, loaded: true })));
  assert.equal(await evaluate("getComputedStyle(document.querySelector('.about-members__grid')).gridTemplateColumns.split(' ').length"), 4);
  await command('Emulation.setDeviceMetricsOverride', { width: 390, height: 850, deviceScaleFactor: 1, mobile: true });
  assert.ok(await evaluate("getComputedStyle(document.querySelector('.about-members__grid')).gridTemplateColumns.split(' ').length === 1 && document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll('.about-members__grid img')].every(img => img.naturalWidth > 0)"));
  await command('Emulation.clearDeviceMetricsOverride');
  console.log('PASS browser all eight verified About portraits load on desktop and mobile');
  console.log('PASS browser leadership portraits, identities and mobile layout');
} finally {
  socket?.close();
  if (chrome && chrome.exitCode === null) chrome.kill();
  if (vite && vite.exitCode === null) vite.kill();
}
