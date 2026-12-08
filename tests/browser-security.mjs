import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { existsSync, readFileSync } from 'node:fs';
import { mkdir, readFile, readdir } from 'node:fs/promises';
import path from 'node:path';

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
} finally {
  socket?.close();
  if (chrome && chrome.exitCode === null) chrome.kill();
  if (vite && vite.exitCode === null) vite.kill();
}
