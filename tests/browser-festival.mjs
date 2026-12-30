import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { createServer } from 'node:net';

const root = process.cwd();
const browser = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(existsSync);
assert.ok(browser, 'Chrome or Edge is required for browser verification');
const port = await new Promise((resolve) => { const server = createServer(); server.listen(0, '127.0.0.1', () => { const value = server.address().port; server.close(() => resolve(value)); }); });
const profile = path.join(root, 'artifacts', `festival-chrome-${Date.now()}`);
await mkdir(profile, { recursive: true });
const chrome = spawn(browser, ['--headless=new', '--disable-gpu', '--no-first-run', '--disable-background-networking', `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, 'about:blank'], { windowsHide: true, stdio: 'ignore' });
let socket;
try {
  let page;
  for (let attempt = 0; attempt < 60; attempt++) {
    try { page = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find((item) => item.type === 'page'); if (page) break; } catch { /* Starting. */ }
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  assert.ok(page, 'Browser debug page started');
  socket = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { socket.addEventListener('open', resolve, { once: true }); socket.addEventListener('error', reject, { once: true }); });
  let nextId = 0;
  const pending = new Map();
  socket.addEventListener('message', (event) => { const message = JSON.parse(event.data); if (!message.id) return; const entry = pending.get(message.id); if (!entry) return; pending.delete(message.id); message.error ? entry.reject(new Error(message.error.message)) : entry.resolve(message.result); });
  const command = (method, params = {}) => new Promise((resolve, reject) => { const id = ++nextId; pending.set(id, { resolve, reject }); socket.send(JSON.stringify({ id, method, params })); });
  const evaluate = async (expression) => { const result = await command('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }); if (result.exceptionDetails) throw new Error(result.exceptionDetails.text); return result.result.value; };
  const until = async (expression) => { for (let attempt = 0; attempt < 80; attempt++) { if (await evaluate(expression)) return; await new Promise((resolve) => setTimeout(resolve, 150)); } throw new Error(`Timed out: ${expression}`); };
  await command('Page.enable'); await command('Runtime.enable');
  const url = 'http://127.0.0.1:5173/festival-browser-test.html';
  await command('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await command('Page.navigate', { url });
  await until("document.querySelector('.festival-dialog__continue') !== null");
  assert.equal(await evaluate("document.querySelector('[role=dialog]')?.getAttribute('aria-modal')"), 'true');
  assert.equal(await evaluate("document.activeElement?.getAttribute('aria-label')"), 'Close festival greeting');
  assert.ok(await evaluate("document.querySelector('.festival-dialog__flag')?.naturalWidth > 0 && document.querySelector('.festival-dialog__brand img')?.naturalWidth > 0"));
  const desktop = await command('Page.captureScreenshot', { format: 'png' });
  await writeFile(path.join(root, 'artifacts', 'festival-desktop.png'), Buffer.from(desktop.data, 'base64'));
  await command('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await command('Page.reload');
  await until("document.querySelector('.festival-dialog__continue') !== null");
  const metrics = await evaluate("(() => { const dialog = document.querySelector('.festival-dialog'); const close = document.querySelector('.festival-dialog__close').getBoundingClientRect(); return { width: innerWidth, scrollWidth: document.documentElement.scrollWidth, dialogRight: dialog.getBoundingClientRect().right, closeRight: close.right, dialogHeight: dialog.getBoundingClientRect().height, viewHeight: innerHeight }; })()");
  assert.equal(metrics.width, 390); assert.ok(metrics.scrollWidth <= 390 && metrics.dialogRight <= 390 && metrics.closeRight <= 390, JSON.stringify(metrics));
  assert.ok(metrics.dialogHeight <= metrics.viewHeight, JSON.stringify(metrics));
  const mobile = await command('Page.captureScreenshot', { format: 'png' });
  await writeFile(path.join(root, 'artifacts', 'festival-mobile.png'), Buffer.from(mobile.data, 'base64'));
  await evaluate("document.querySelector('.festival-dialog').scrollTop = document.querySelector('.festival-dialog').scrollHeight");
  assert.ok(await evaluate("(() => { const button = document.querySelector('.festival-dialog__continue').getBoundingClientRect(); return button.bottom <= innerHeight && button.top >= 0; })()"), 'Continue button is reachable on mobile');
  const mobileBottom = await command('Page.captureScreenshot', { format: 'png' });
  await writeFile(path.join(root, 'artifacts', 'festival-mobile-bottom.png'), Buffer.from(mobileBottom.data, 'base64'));
  await command('Emulation.setDeviceMetricsOverride', { width: 320, height: 600, deviceScaleFactor: 2, mobile: true });
  await command('Page.reload');
  await until("document.querySelector('.festival-dialog__continue') !== null");
  assert.ok(await evaluate("document.documentElement.scrollWidth <= innerWidth && document.querySelector('.festival-dialog').getBoundingClientRect().right <= innerWidth"), 'small Android width has no horizontal overflow');
  await evaluate("document.querySelector('.festival-dialog').scrollTop = document.querySelector('.festival-dialog').scrollHeight");
  assert.ok(await evaluate("document.querySelector('.festival-dialog__continue').getBoundingClientRect().bottom <= innerHeight"), 'Continue remains reachable with mobile browser bars');
  await evaluate("document.querySelector('.festival-dialog__continue').click()");
  await until("document.querySelector('.festival-dialog') === null");
  assert.equal(await evaluate("sessionStorage.getItem('wts-festival:wts-new-year-pongal-2027:welcome')"), '1');
  await command('Page.reload');
  await until("document.readyState === 'complete'");
  assert.equal(await evaluate("document.querySelector('.festival-dialog') === null"), true, 'dismissal persists across navigation in this session');
  for (const location of ['home', 'member']) {
    await command('Page.navigate', { url: `${url}?banner=${location}` });
    await until(`document.querySelector('.festival-banner--${location}') !== null`);
    assert.ok(await evaluate(`document.querySelector('.festival-banner--${location}')?.textContent.includes('Happy New Year 2027')`));
  }
  await command('Page.navigate', { url: `${url}?banner=admin` });
  await until("document.querySelector('.festival-banner--admin') !== null");
  assert.ok(await evaluate("document.querySelector('.festival-banner--admin img[src*=wts-official-flag-artwork]')?.naturalWidth > 0"));
  const admin = await command('Page.captureScreenshot', { format: 'png' });
  await writeFile(path.join(root, 'artifacts', 'festival-admin-banner.png'), Buffer.from(admin.data, 'base64'));
  await evaluate("document.querySelector('.festival-banner__close').click()");
  assert.equal(await evaluate("document.querySelector('.festival-banner--admin') === null"), true);
  await command('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await command('Page.navigate', { url: 'http://127.0.0.1:5173/' });
  await until("document.querySelector('.home-contact') !== null");
  assert.ok(await evaluate("document.documentElement.scrollWidth <= innerWidth && innerWidth === 390"), 'actual homepage content and festival banner fit a 390px mobile viewport');
  console.log(`PASS festival desktop dialog, 390px mobile layout, focus, dismissal, and admin banner; ${JSON.stringify(metrics)}`);
} finally {
  socket?.close(); chrome.kill();
}
