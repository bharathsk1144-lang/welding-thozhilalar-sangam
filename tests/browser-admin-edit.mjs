import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { existsSync, readFileSync } from 'node:fs';
import { mkdir, readFile, readdir } from 'node:fs/promises';
import path from 'node:path';

// Called by SecurityRegression with a random, isolated MongoDB database and
// synthetic member. Never targets a public API or a production record.
const fixture = JSON.parse(readFileSync(process.argv[2], 'utf8'));
assert.match(fixture.runRoot, /WTS_SecurityTests_|security-tests/i);
assert.match(fixture.apiUrl, /^http:\/\/127\.0\.0\.1:\d+$/);
const output = path.join(fixture.runRoot, 'admin-edit-browser');
await mkdir(output, { recursive: true });
const delay = (ms) => new Promise(resolve => setTimeout(resolve, ms));
async function until(action, label, timeout = 45000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    try { const value = await action(); if (value) return value; } catch { /* wait for page state */ }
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
      await new Promise((resolve, reject) => {
        probe.once('error', reject);
        probe.listen(candidate, '127.0.0.1', resolve);
      });
      port = candidate;
      await new Promise(resolve => probe.close(resolve));
      break;
    } catch { probe.close(); }
  }
  assert.ok(port, 'an allowed development Vite port is available');
  vite = spawn(process.execPath, [path.join(fixture.root, 'client/node_modules/vite/bin/vite.js'),
    '--host', '127.0.0.1', '--port', String(port), '--strictPort'], {
    cwd: path.join(fixture.root, 'client'), windowsHide: true, stdio: 'ignore',
    env: { ...process.env, VITE_API_BASE_URL: `${fixture.apiUrl}/api` }
  });
  const origin = `http://127.0.0.1:${port}`;
  await until(async () => vite.exitCode === null && (await fetch(origin)).ok, 'isolated Vite');
  const binary = process.env.WTS_TEST_BROWSER || [
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
  ].find(existsSync);
  assert.ok(binary, 'Chrome or Edge required');
  const profile = path.join(output, 'chrome-profile');
  await mkdir(profile);
  chrome = spawn(binary, ['--headless=new', '--disable-gpu', '--no-first-run',
    '--no-default-browser-check', '--disable-background-networking',
    '--remote-debugging-port=0', `--user-data-dir=${profile}`, 'about:blank'],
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
    message.error ? item.reject(new Error(`${item.method}: ${message.error.message}${item.expression ? ` (${item.expression.slice(0, 160)})` : ''}`)) : item.resolve(message.result);
  };
  const command = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++sequence;
    const timer = setTimeout(() => { pending.delete(id); reject(new Error(`Browser timeout: ${method}`)); }, 45000);
    pending.set(id, { resolve, reject, timer, method, expression: params.expression });
    socket.send(JSON.stringify({ id, method, params }));
  });
  const evaluate = async expression => {
    const result = await command('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (result.exceptionDetails) throw new Error(JSON.stringify(result.exceptionDetails));
    return result.result.value;
  };
  await command('Page.enable'); await command('Network.enable');
  await command('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: output });
  await command('Page.navigate', { url: origin });
  await until(() => evaluate('document.readyState === "complete"'), 'frontend load');
  await evaluate(`localStorage.setItem('adminToken', ${JSON.stringify(fixture.adminToken)})`);
  await command('Page.navigate', { url: `${origin}/admin/dashboard` });
  await until(() => evaluate('document.querySelector(\'a[href="/admin/members/add"]\') !== null'), 'admin Add Member action');
  await command('Page.navigate', { url: `${origin}/admin/members/add` });
  await until(() => evaluate("document.querySelector('.admin-assisted-registration h1')?.textContent.includes('Admin Assisted Registration')"), 'assisted registration form');
  await until(() => evaluate("document.querySelector('.admin-assisted-registration select[name=district] option[value=Coimbatore]') !== null"), 'assisted district options');
  assert.ok(await evaluate("['name','phoneNumber','dateOfBirth','district','permanentAddress','posting','profilePhoto','consentAccepted','assistedVerificationReason'].every(name => document.querySelector('.admin-assisted-registration [name=' + name + ']'))"));
  assert.ok(await evaluate("document.querySelector('.admin-assisted-registration [name=consentAccepted]').required && document.querySelector('.admin-assisted-registration [name=assistedVerificationReason]').required"));
  await command('Emulation.setDeviceMetricsOverride', { width: 375, height: 740, deviceScaleFactor: 1, mobile: true });
  assert.ok(await evaluate("document.querySelector('.admin-assisted-registration').getBoundingClientRect().right <= innerWidth + 1"));
  await command('Emulation.clearDeviceMetricsOverride');
  console.log('PASS admin Add Member form, consent, offline verification and mobile layout');
  await evaluate(`(() => {
    const form = document.querySelector('.admin-assisted-registration form');
    const values = { name: 'Browser Assisted Synthetic Member', phoneNumber: '9876543299', password: 'Synthetic@2027',
      confirmPassword: 'Synthetic@2027', dateOfBirth: '01-01-1990', fatherName: 'Synthetic Father',
      permanentAddress: 'Synthetic test house, Coimbatore 641001', pincode: '641001',
      assistedVerificationReason: 'Member confirmed the mobile number in person.' };
    for (const [name, value] of Object.entries(values)) {
      const field = form.elements.namedItem(name);
      const prototype = field.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      Object.getOwnPropertyDescriptor(prototype, 'value').set.call(field, value);
      field.dispatchEvent(new Event('input', { bubbles: true }));
    }
    for (const [name, value] of Object.entries({ bloodGroup: 'O+', district: 'Coimbatore' })) {
      const field = form.elements.namedItem(name); field.value = value; field.dispatchEvent(new Event('change', { bubbles: true }));
    }
    form.elements.namedItem('consentAccepted').click();
  })()`);
  assert.ok(await evaluate("document.querySelector('.admin-assisted-registration [name=district]').value === 'Coimbatore'"), 'assisted district selected');
  await evaluate(`(() => {
    const originalFetch = window.fetch;
    window.__assistedResponses = [];
    window.fetch = async (...args) => {
      const response = await originalFetch(...args);
      if (String(args[0]).includes('/admin-assisted-register'))
        window.__assistedResponses.push({ status: response.status, body: await response.clone().text() });
      return response;
    };
  })()`);
  const documentNode = (await command('DOM.getDocument')).root.nodeId;
  const photoNode = (await command('DOM.querySelector', { nodeId: documentNode, selector: '.admin-assisted-registration input[name=profilePhoto]' })).nodeId;
  await command('DOM.setFileInputFiles', { nodeId: photoNode, files: [path.join(fixture.root, 'tests', 'fixtures', 'synthetic-passport.png')] });
  await until(() => evaluate("document.querySelector('.admin-assisted-registration .upload-preview')?.complete || document.querySelector('.admin-assisted-registration .notice.error') !== null"), 'admin selected photo checked');
  assert.equal(await evaluate("document.querySelector('.admin-assisted-registration .notice.error')?.textContent || null"), null, 'synthetic passport accepted by local inspection');
  assert.equal(await evaluate("document.querySelector('.admin-assisted-registration form button.primary').disabled"), false, 'submit enabled with consent');
  await evaluate("document.querySelector('.admin-assisted-registration form').requestSubmit()");
  await until(() => evaluate("document.querySelector('.admin-assisted-registration .done-card a[href^=\"/admin/users/\"]') !== null || document.querySelector('.admin-assisted-registration .notice.error') !== null"), 'admin assisted submit result');
  if (await evaluate("document.querySelector('.admin-assisted-registration .notice.error')?.textContent.includes('Too many attempts')")) {
    assert.ok(await evaluate("!document.querySelector('.admin-assisted-registration form button.primary').disabled && document.querySelector('.admin-assisted-registration [name=phoneNumber]').value === '9876543299'"),
      'rate-limited assisted form preserves member details and restores Submit');
    await delay(61000);
    await evaluate("document.querySelector('.admin-assisted-registration form').requestSubmit()");
    await until(() => evaluate("document.querySelector('.admin-assisted-registration .notice.error') === null"), 'assisted retry begins');
    await until(() => evaluate("document.querySelector('.admin-assisted-registration .done-card a[href^=\"/admin/users/\"]') !== null || document.querySelector('.admin-assisted-registration .notice.error') !== null"), 'assisted retry after rate-limit window');
  }
  assert.equal(await evaluate("document.querySelector('.admin-assisted-registration .notice.error')?.textContent || null"), null,
    `admin assisted submit succeeds: ${JSON.stringify(await evaluate('window.__assistedResponses'))}`);
  const createdLink = await evaluate("document.querySelector('.admin-assisted-registration .done-card a[href^=\"/admin/users/\"]')?.getAttribute('href')");
  await command('Page.navigate', { url: `${origin}${createdLink}` });
  await until(() => evaluate("[...document.querySelectorAll('.detail-actions button')].some(button => button.textContent.trim() === 'Approve member')"), 'created member approval action');
  await evaluate("[...document.querySelectorAll('.detail-actions button')].find(button => button.textContent.trim() === 'Approve member').click()");
  await until(() => evaluate("document.querySelector('.admin-id-preview .pass-verified-badge') !== null"), 'approved member verified card');
  await evaluate("[...document.querySelectorAll('.detail-actions button')].find(button => button.textContent.trim() === 'Download ID Card').click()");
  await until(async () => (await readdir(output)).some((name) => /^WTS-IDCARD-.*\.pdf$/.test(name)), 'approved member PDF download');
  console.log('PASS browser UI: assisted registration submit, admin approval, Member ID card PDF download');
  await command('Page.navigate', { url: `${origin}/register` });
  await until(() => evaluate("document.querySelector('.form-panel input[autocomplete=name]') !== null"), 'public identity form');
  await evaluate(`(() => {
    const inputs = document.querySelectorAll('.form-panel form input');
    for (const [field, value] of [[inputs[0], 'Browser Public Synthetic Member'], [inputs[1], '9876543297']]) {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(field, value);
      field.dispatchEvent(new Event('input', { bubbles: true }));
    }
    document.querySelector('.form-panel form').requestSubmit();
  })()`);
  await until(() => evaluate("document.querySelector('input[autocomplete=one-time-code]') !== null"), 'public SMS OTP form');
  const publicOtp = await until(async () => {
    const response = await fetch(`${fixture.apiUrl}/__test-capture/9876543297`, { headers: { 'X-Test-Capture': fixture.captureKey } });
    if (!response.ok) return null;
    const code = await response.text();
    return /^\d{6}$/.test(code) ? code : null;
  }, 'synthetic public OTP capture');
  await evaluate(`(() => {
    const field = document.querySelector('input[autocomplete=one-time-code]');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(field, ${JSON.stringify(publicOtp)});
    field.dispatchEvent(new Event('input', { bubbles: true }));
    field.closest('form').requestSubmit();
  })()`);
  await until(() => evaluate("document.querySelector('.registration-form [name=district]') !== null"), 'verified public details form');
  await evaluate(`(() => {
    const form = document.querySelector('.registration-form');
    const values = { password: 'Synthetic@2027', confirmPassword: 'Synthetic@2027', dateOfBirth: '01-01-1990',
      fatherName: 'Synthetic Father', permanentAddress: 'Synthetic public test house, Coimbatore 641001', pincode: '641001' };
    for (const [name, value] of Object.entries(values)) {
      const field = form.elements.namedItem(name);
      const prototype = field.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      Object.getOwnPropertyDescriptor(prototype, 'value').set.call(field, value);
      field.dispatchEvent(new Event('input', { bubbles: true }));
    }
    for (const [name, value] of Object.entries({ bloodGroup: 'O+', district: 'Coimbatore' })) {
      const field = form.elements.namedItem(name); field.value = value; field.dispatchEvent(new Event('change', { bubbles: true }));
    }
  })()`);
  await evaluate("(() => { const field = document.querySelector('.registration-form [name=district]'); field.value = 'Chennai'; field.dispatchEvent(new Event('change', { bubbles: true })); })()");
  await until(() => evaluate("document.querySelector('[name=hasJoinedWhatsAppGroup]')?.required === true"), 'configured district join confirmation');
  assert.ok(await evaluate("document.querySelector('.whatsapp-box a[href^=\"https://chat.whatsapp.com/\"]') !== null"),
    'configured district shows its join link');
  await evaluate("document.querySelector('[name=hasJoinedWhatsAppGroup]').click()");
  await evaluate("(() => { const field = document.querySelector('.registration-form [name=district]'); field.value = 'Coimbatore'; field.dispatchEvent(new Event('change', { bubbles: true })); })()");
  await until(() => evaluate("document.querySelector('.whatsapp-box [role=status]') !== null"), 'missing-link district follow-up');
  await evaluate("(() => { const field = document.querySelector('.registration-form [name=district]'); field.value = 'Chennai'; field.dispatchEvent(new Event('change', { bubbles: true })); })()");
  await until(() => evaluate("document.querySelector('[name=hasJoinedWhatsAppGroup]')?.checked === false"), 'district change clears previous joined claim');
  await evaluate("(() => { const field = document.querySelector('.registration-form [name=district]'); field.value = 'Coimbatore'; field.dispatchEvent(new Event('change', { bubbles: true })); })()");
  await until(() => evaluate("document.querySelector('.whatsapp-box [role=status]') !== null"), 'missing-link district restored');
  assert.ok(await evaluate("!document.querySelector('[name=districtGroupFollowUpAcknowledged], [name=hasJoinedWhatsAppGroup]') && document.querySelector('.whatsapp-box [role=status]') !== null"),
    'placeholder district link presents office follow-up without another required step');
  await evaluate("document.querySelector('.registration-form').requestSubmit()");
  await until(() => evaluate("document.querySelector('.registration-field-error')?.textContent.toLowerCase().includes('check')"), 'public required field feedback');
  assert.equal(await evaluate("document.querySelector('.registration-form button.primary').disabled"), false, 'submit remains usable after validation error');
  await evaluate("document.querySelector('[name=consentAccepted]').click()");
  const publicDoc = (await command('DOM.getDocument')).root.nodeId;
  const publicPhoto = (await command('DOM.querySelector', { nodeId: publicDoc, selector: '.registration-form input[name=profilePhoto]' })).nodeId;
  await command('DOM.setFileInputFiles', { nodeId: publicPhoto, files: [path.join(fixture.root, 'tests', 'fixtures', 'synthetic-passport.png')] });
  await until(() => evaluate("document.querySelector('.registration-form .upload-preview')?.complete || document.querySelector('.form-panel .notice.error') !== null"), 'public photo checked');
  assert.equal(await evaluate("document.querySelector('.form-panel .notice.error')?.textContent || null"), null, 'public synthetic photo accepted');
  await evaluate("document.querySelector('.registration-form').requestSubmit()");
  await until(() => evaluate("document.querySelector('.form-panel .done-card') !== null || document.querySelector('.form-panel .notice.error') !== null"), 'public submit result');
  assert.equal(await evaluate("document.querySelector('.form-panel .notice.error')?.textContent || null"), null, 'public submission succeeds');
  const publicId = await evaluate("JSON.parse(localStorage.getItem('wtsUser')).userId");
  await command('Page.navigate', { url: `${origin}/admin/users/${publicId}` });
  await until(() => evaluate("document.querySelector('.details-panel')?.textContent.includes('Browser Public Synthetic Member')"), 'public member admin review');
  assert.ok(await evaluate("document.querySelector('.details-panel')?.textContent.includes('Office follow-up required after review')"));
  await evaluate("[...document.querySelectorAll('.detail-actions button')].find(button => button.textContent.trim() === 'Approve member').click()");
  await until(() => evaluate("document.querySelector('.admin-id-preview .pass-verified-badge') !== null"), 'public member approval and card');
  const previousFiles = new Set(await readdir(output));
  await evaluate("[...document.querySelectorAll('.detail-actions button')].find(button => button.textContent.trim() === 'Download ID Card').click()");
  await until(async () => (await readdir(output)).some((name) => name.endsWith('.pdf') && !previousFiles.has(name)), 'public approved PDF download');
  console.log('PASS browser UI: OTP public registration with missing group link, office follow-up, admin approval, ID card PDF');
  await command('Page.navigate', { url: `${origin}/admin/dashboard` });
  const pendingRow = (id) => `#pending-approvals [data-member-record-id="${id}"]`;
  await until(() => evaluate(`document.querySelector(${JSON.stringify(pendingRow(fixture.pendingId))}) !== null`), 'pending registration notification');
  const initialPendingCount = await evaluate("Number(document.querySelector('[aria-label$=\"pending registrations\"] strong')?.textContent)");
  assert.ok(initialPendingCount >= 3);
  await until(() => evaluate(`document.querySelector(${JSON.stringify(pendingRow(fixture.pendingId))})?.querySelector('img.pending-avatar')?.complete`), 'protected pending photo');
  assert.ok(await evaluate(`document.querySelector(${JSON.stringify(pendingRow(fixture.pendingId))})?.querySelector('img.pending-avatar')?.naturalWidth > 0`));
  assert.ok(await evaluate(`document.querySelector(${JSON.stringify(pendingRow(fixture.pendingId))})?.textContent.includes('9888888821')`));
  await command('Emulation.setDeviceMetricsOverride', { width: 375, height: 740, deviceScaleFactor: 1, mobile: true });
  assert.ok(await evaluate(`document.querySelector(${JSON.stringify(pendingRow(fixture.pendingId))}).getBoundingClientRect().right <= innerWidth`));
  await command('Emulation.clearDeviceMetricsOverride');
  assert.equal(await evaluate(`document.querySelector(${JSON.stringify(pendingRow(fixture.pendingId))}).querySelector('a')`), null, 'notification opens preview without View navigation');
  await evaluate(`document.querySelector(${JSON.stringify(pendingRow(fixture.pendingId))}).querySelector('button').click()`);
  await until(() => evaluate("document.querySelector('.quick-card-dialog .member-pass--back') !== null"), 'pending quick preview');
  assert.equal(await evaluate("document.querySelectorAll('.quick-card-dialog .member-pass').length"), 2);
  assert.ok(await evaluate("document.querySelector('.quick-card-draft-banner')?.textContent.includes('DRAFT – NOT APPROVED')"));
  assert.equal(await evaluate("document.querySelector('.quick-card-dialog .pass-verified-badge')"), null);
  assert.ok(await evaluate("document.querySelector('.quick-card-dialog .pass-website-qr') !== null"));
  assert.ok(await evaluate("[...document.querySelectorAll('.quick-card-dialog .member-pass')].every(card => getComputedStyle(card, '::after').content.includes('DRAFT'))"));
  await command('Emulation.setDeviceMetricsOverride', { width: 375, height: 740, deviceScaleFactor: 1, mobile: true });
  assert.ok(await evaluate("document.querySelector('.quick-card-dialog').getBoundingClientRect().width <= innerWidth && document.querySelector('.quick-card-dialog .member-pass').getBoundingClientRect().width <= innerWidth"));
  await command('Emulation.clearDeviceMetricsOverride');
  console.log('PASS pending quick preview front/back, draft watermark, QR and mobile width');
  await evaluate("[...document.querySelectorAll('.quick-card-actions button')].find(button => button.textContent.trim() === 'Approve').click()");
  await until(() => evaluate(`document.querySelector(${JSON.stringify(pendingRow(fixture.pendingId))}) === null && document.querySelector('.quick-card-draft-banner') === null`), 'quick preview approval refreshes notification and card');
  assert.equal(await evaluate("document.querySelector('.quick-card-draft-banner')"), null);
  assert.ok(await evaluate("document.querySelector('.quick-card-dialog .pass-verified-badge') !== null"));
  await evaluate("[...document.querySelectorAll('.quick-card-actions button')].find(button => button.textContent.trim() === 'Close').click()");
  await evaluate(`document.querySelector(${JSON.stringify(pendingRow(fixture.rejectedId))}).querySelector('button').click()`);
  await until(() => evaluate("document.querySelector('.quick-card-draft-banner') !== null"), 'reject candidate draft preview');
  await evaluate("[...document.querySelectorAll('.quick-card-actions button')].find(button => button.textContent.trim() === 'Reject').click()");
  await until(() => evaluate(`document.querySelector(${JSON.stringify(pendingRow(fixture.rejectedId))}) === null && document.querySelector('.quick-card-dialog .pass-member-status')?.textContent.includes('Rejected')`), 'quick preview rejection refresh');
  assert.ok(await evaluate("document.querySelector('.quick-card-draft-banner') !== null"));
  await evaluate("[...document.querySelectorAll('.quick-card-actions button')].find(button => button.textContent.trim() === 'Close').click()");
  await evaluate(`document.querySelector(${JSON.stringify(pendingRow(fixture.correctionId))}).querySelector('button').click()`);
  await until(() => evaluate("document.querySelector('.quick-card-draft-banner') !== null"), 'correction candidate draft preview');
  await evaluate("window.prompt = () => 'Synthetic correction requested'");
  await evaluate("[...document.querySelectorAll('.quick-card-actions button')].find(button => button.textContent.trim() === 'Request Correction').click()");
  await until(() => evaluate(`document.querySelector(${JSON.stringify(pendingRow(fixture.correctionId))}) === null && document.querySelector('.quick-card-dialog .pass-member-status')?.textContent.includes('Correction requested')`), 'quick preview correction refresh');
  await evaluate("[...document.querySelectorAll('.quick-card-actions button')].find(button => button.textContent.trim() === 'Close').click()");
  assert.equal(await evaluate("Number(document.querySelector('[aria-label$=\"pending registrations\"] strong')?.textContent)"), initialPendingCount - 3);
  console.log('PASS pending notification quick preview Approve, Reject and Request Correction refresh');
  console.log('PASS approved quick preview has VERIFIED badge and no draft watermark');
  console.log('PASS admin pending notification and in-app approval');
  const memberLink = `a[href="/admin/users/${fixture.userId}"]`;
  // The dashboard list is paged. Locate this fixture through the existing search UI.
  await evaluate(`(() => {
    const field = document.querySelector('#admin-member-search');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(field, '9876543260');
    field.dispatchEvent(new Event('input', { bubbles: true }));
  })()`);
  await until(() => evaluate(`document.querySelector('.member-search__results ${memberLink}') !== null`), 'synthetic member in Admin Users search');
  await evaluate(`document.querySelector(${JSON.stringify(memberLink)}).click()`);
  await until(() => evaluate("document.querySelector('.details-panel h1')?.textContent === 'Corrected synthetic member'"), 'member View');
  assert.ok(await evaluate("document.querySelector('.details-panel')?.textContent.includes('•••• •••• 0124')"), 'admin View shows masked Aadhaar number');
  assert.ok(await evaluate("!document.querySelector('.details-panel')?.textContent.includes('234567890124')"), 'admin View does not expose full Aadhaar number');
  await evaluate("[...document.querySelectorAll('.detail-actions button')].find(button => button.textContent.trim() === 'Edit').click()");
  await until(() => evaluate("document.querySelector('.registration-form input[name=name]') !== null"), 'prepopulated Edit form');
  assert.ok(await evaluate("[...document.querySelectorAll('.registration-form input[readonly]')].some(input => input.value === '•••• •••• 0124')"), 'admin Edit shows read-only masked Aadhaar number');
  assert.equal(await evaluate("document.querySelector('.registration-form input[name=name]').value"), 'Corrected synthetic member');
  assert.equal(await evaluate("document.querySelector('.registration-form input[name=phoneNumber]').value"), '9876543260');
  assert.equal(await evaluate("document.querySelector('.registration-form select[name=district]').value"), 'Madurai');
  assert.equal(await evaluate("document.querySelector('.registration-form input[name=posting]')?.value"), 'ஊர் தலைவர்');
  assert.ok(await evaluate("[...document.querySelectorAll('.registration-form button')].some(button => button.textContent.trim() === 'Cancel')"));
  await evaluate(`(() => {
    const values = { name: 'Browser Edited Synthetic Member', phoneNumber: '9876543261',
      fatherName: 'Browser Corrected Father', permanentAddress: 'Browser synthetic address, Coimbatore 600003',
      pincode: '600003' };
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    for (const [name, value] of Object.entries(values)) {
      const field = document.querySelector('.registration-form [name=' + name + ']');
      if (field.tagName === 'TEXTAREA') {
        Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(field, value);
      } else setter.call(field, value);
      field.dispatchEvent(new Event('input', { bubbles: true }));
    }
    const district = document.querySelector('.registration-form select[name=district]');
    district.value = 'Coimbatore'; district.dispatchEvent(new Event('change', { bubbles: true }));
    const posting = document.querySelector('.registration-form input[name=posting]');
    setter.call(posting, '  மாவட்ட தலைவர்  '); posting.dispatchEvent(new Event('input', { bubbles: true }));
  })()`);
  assert.equal(await evaluate("document.querySelector('.registration-form select[name=district]').value"), 'Coimbatore');
  await evaluate("document.querySelector('.registration-form').requestSubmit()");
  await until(() => evaluate("document.querySelector('.details-panel h1')?.textContent === 'Browser Edited Synthetic Member' && document.querySelector('.notice.success')?.textContent.includes('saved successfully')"), 'saved member View');
  await until(() => evaluate("document.querySelector('.admin-id-preview .pass-name dd')?.textContent === 'Browser Edited Synthetic Member'"), 'refreshed card preview');
  assert.equal(await evaluate("[...document.querySelectorAll('.admin-id-preview .pass-field')].find(field => field.textContent.includes('POSTING'))?.querySelector('dd')?.textContent"), 'மாவட்ட தலைவர்');
  assert.equal(await evaluate("document.querySelector('.admin-id-preview .pass-front-fields .pass-field:nth-child(3) dd').textContent"), 'Coimbatore');
  assert.equal(await evaluate("document.querySelector('.admin-id-preview .pass-back-fields .pass-field:nth-child(2) dd').textContent"), '9876543261');
  console.log('PASS admin Users View Edit Save and refreshed details/card preview');

  await evaluate("[...document.querySelectorAll('.photo-grid button')].find(button => button.textContent.trim() === 'Crop current photo').click()");
  await until(() => evaluate("document.querySelector('.photo-cropper button.primary:not(:disabled)') !== null"), 'private current photo opens for cropping');
  await evaluate("[...document.querySelectorAll('.photo-cropper button')].find(button => button.textContent.trim() === 'Cancel').click()");
  await until(() => evaluate("document.querySelector('.photo-cropper') === null"), 'current-photo crop cancelled');
  const dom = await command('DOM.getDocument');
  const photoInput = await command('DOM.querySelector', { nodeId: dom.root.nodeId, selector: '.photo-grid input[type=file]' });
  assert.ok(photoInput.nodeId, 'admin photo replacement input exists');
  await command('DOM.setFileInputFiles', { nodeId: photoInput.nodeId, files: [fixture.photoPath] });
  await until(() => evaluate("document.querySelector('.photo-cropper button.primary:not(:disabled)') !== null || document.querySelector('.photo-cropper [role=alert]') !== null"), 'passport crop image loaded');
  assert.equal(await evaluate("document.querySelector('.photo-cropper [role=alert]')?.textContent || ''"), '', 'uploaded photo opens in cropper');
  await evaluate("(() => { const zoom = document.querySelector('.photo-cropper input[type=range]'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(zoom, '1.2'); zoom.dispatchEvent(new Event('input', { bubbles: true })); })()");
  await evaluate("[...document.querySelectorAll('.photo-cropper button')].find(button => button.textContent.trim() === 'Save photo').click()");
  await until(() => evaluate("document.querySelector('.notice.success')?.textContent.includes('Passport photo updated')"), 'admin crop saved');
  await until(() => evaluate("document.querySelector('.admin-id-preview .pass-portrait img')?.getAttribute('src')?.startsWith('blob:')"), 'updated private photo loads in card preview');
  console.log('PASS admin passport crop updates profile and card preview');

  await command('Network.setBlockedURLs', { urls: ['*jspdf*'] });
  await evaluate("[...document.querySelectorAll('.detail-actions button')].find(button => button.textContent.trim() === 'Download ID Card').click()");
  const pngNames = await until(async () => {
    const names = await readdir(output);
    return names.find(name => name.endsWith('-FRONT.png')) && names.find(name => name.endsWith('-BACK.png'))
      ? names.filter(name => name.endsWith('-FRONT.png') || name.endsWith('-BACK.png')) : null;
  }, 'separate front/back PNG fallback');
  for (const pngName of pngNames) {
    const png = await readFile(path.join(output, pngName));
    assert.equal(png.subarray(1, 4).toString(), 'PNG');
    assert.equal(png.readUInt32BE(16), 638, 'CR80 PNG width');
    assert.equal(png.readUInt32BE(20), 1012, 'CR80 PNG height');
  }
  console.log('PASS updated card front/back CR80 PNG exports');

  await command('Network.setBlockedURLs', { urls: [] });
  await until(() => evaluate("[...document.querySelectorAll('.detail-actions button')].some(button => button.textContent.trim() === 'Download ID Card' && !button.disabled)"), 'PNG export settled');
  await command('Page.reload');
  // Page.reload may return while the old DOM is still present; wait for navigation to begin.
  await new Promise((resolve) => setTimeout(resolve, 300));
  await until(() => evaluate("document.querySelector('.admin-id-preview .pass-name dd')?.textContent === 'Browser Edited Synthetic Member' && [...document.querySelectorAll('.detail-actions button')].some(button => button.textContent.trim() === 'Download ID Card' && !button.disabled)"), 'updated card and download action after reload');
  await evaluate("[...document.querySelectorAll('.detail-actions button')].find(button => button.textContent.trim() === 'Download ID Card').click()");
  const pdfName = await until(async () => (await readdir(output)).find(name => name.endsWith('.pdf')), 'PDF download');
  const pdf = await readFile(path.join(output, pdfName));
  assert.equal(pdf.subarray(0, 4).toString(), '%PDF');
  assert.equal((pdf.toString('latin1').match(/\/Type \/Page\b/g) || []).length, 2, 'PDF contains both card sides');
  console.log('PASS updated card two-page PDF export');

  await evaluate("document.querySelector('.back-link').click()");
  await until(() => evaluate("document.querySelector('#admin-member-search') !== null"), 'returned Admin User List');
  await evaluate(`(() => {
    const field = document.querySelector('#admin-member-search');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(field, '9876543261');
    field.dispatchEvent(new Event('input', { bubbles: true }));
  })()`);
  await until(() => evaluate(`document.querySelector('.member-search__results ${memberLink}') !== null`), 'refreshed Admin User search');
  assert.equal(await evaluate(`document.querySelector('.member-search__results ${memberLink}').closest('article').querySelector('strong').textContent`), 'Browser Edited Synthetic Member');
  await evaluate(`document.querySelector('.member-search__results ${memberLink}').closest('article').querySelector('button').click()`);
  await until(() => evaluate("document.querySelector('.quick-card-dialog .pass-name dd')?.textContent === 'Browser Edited Synthetic Member'"), 'quick preview after edit');
  await evaluate("[...document.querySelectorAll('.quick-card-actions button')].find(button => button.textContent.trim() === 'Edit').click()");
  await until(() => evaluate("document.querySelector('.registration-form input[name=posting]') !== null"), 'quick preview opens existing edit form');
  await evaluate(`(() => { const field = document.querySelector('.registration-form textarea[name=permanentAddress]');
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(field, 'Quick preview updated synthetic address');
    field.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  await evaluate("document.querySelector('.registration-form').requestSubmit()");
  await until(async () => {
    const saved = await evaluate("document.querySelector('.quick-card-dialog .pass-address dd')?.textContent === 'Quick preview updated synthetic address'");
    if (saved) return true;
    const failure = await evaluate("document.querySelector('.notice.error')?.textContent");
    if (failure) throw new Error(failure);
    return false;
  }, 'Edit returns to refreshed quick preview').catch(async (error) => {
    const state = await evaluate("({ path: location.pathname, error: document.querySelector('.notice.error')?.textContent, address: document.querySelector('.quick-card-dialog .pass-address dd')?.textContent, form: !!document.querySelector('.registration-form') })");
    throw new Error(`${error.message}; browser state: ${JSON.stringify(state)}`);
  });
  await evaluate(`(() => {
    const field = document.querySelector('#admin-member-search');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(field, '9876543261');
    field.dispatchEvent(new Event('input', { bubbles: true }));
  })()`);
  await until(() => evaluate(`document.querySelector('.member-search__results ${memberLink}') !== null`), 'member search after quick preview edit');
  assert.equal(await evaluate(`document.querySelector('.member-search__results ${memberLink}').closest('article').querySelector('strong').textContent`), 'Browser Edited Synthetic Member');
  await evaluate("[...document.querySelectorAll('.quick-card-actions button')].find(button => button.textContent.trim() === 'Close').click()");
  console.log('PASS quick preview Edit returns to refreshed card and User List');
  await command('Page.navigate', { url: `${origin}/admin/website-content` });
  await until(() => evaluate("document.querySelector('.website-content-admin h1')?.textContent === 'Website Content' && [...document.querySelectorAll('.website-content-admin .detail-actions button')].some(button => button.textContent === 'Edit')"), 'admin content editor');
  await evaluate("[...document.querySelectorAll('.content-tabs button')].find(button => button.textContent === 'Gallery').click()");
  await until(() => evaluate("document.querySelectorAll('.website-content-admin .gallery-member-card').length === 8"), 'eight approved portraits in admin gallery');
  const approved = JSON.parse(readFileSync(path.join(fixture.root, 'server/Assets/AboutMembers/manifest.json'), 'utf8'));
  assert.deepEqual(await evaluate("[...document.querySelectorAll('.website-content-admin .gallery-member-card')].map(card => ({ name: card.querySelector('h2').textContent, posting: card.querySelector('p').textContent, photo: card.querySelector('img').getAttribute('src') }))"), approved.map(member => ({ name: member.name, posting: member.posting, photo: `/images/about-members/${member.photo}` })));
  await evaluate("[...document.querySelectorAll('.website-content-admin .detail-actions button')].find(button => button.textContent === 'Edit').click()");
  await evaluate("[...document.querySelectorAll('.website-content-admin .detail-actions button')].find(button => button.textContent === 'Preview').click()");
  await until(() => evaluate("[...document.querySelectorAll('.website-content-admin .detail-actions button')].some(button => button.textContent === 'Edit')"), 'content preview');
  await evaluate("[...document.querySelectorAll('.website-content-admin .detail-actions button')].find(button => button.textContent === 'Edit').click()");
  await evaluate(`(() => {
    const field = document.querySelector('.website-items input[maxlength="150"]');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(field, 'Browser Updated Gallery');
    field.dispatchEvent(new Event('input', { bubbles: true }));
  })()`);
  await evaluate("[...document.querySelectorAll('.website-content-admin .detail-actions button')].find(button => button.textContent === 'Save').click()");
  await until(() => evaluate("document.querySelector('.website-content-admin .notice.success')?.textContent.includes('saved')"), 'content saved');
  await command('Page.navigate', { url: `${origin}/gallery` });
  await until(() => evaluate("document.querySelector('.website-items h2')?.textContent === 'Browser Updated Gallery'"), 'public gallery update');
  await command('Page.navigate', { url: `${origin}/admin/website-content` });
  await until(() => evaluate("[...document.querySelectorAll('.website-content-admin .detail-actions button')].some(button => button.textContent === 'Edit')"), 'About content editor reload');
  await evaluate("[...document.querySelectorAll('.website-content-admin .detail-actions button')].find(button => button.textContent === 'Edit').click()");
  await evaluate(`(() => { const field = document.querySelector('.website-content-admin textarea:not(.content-editor)');
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(field, 'Browser updated synthetic contact');
    field.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  await evaluate("[...document.querySelectorAll('.website-content-admin .detail-actions button')].find(button => button.textContent === 'Preview').click()");
  await until(() => evaluate("document.querySelector('.website-content-admin .content-contact')?.textContent === 'Browser updated synthetic contact'"), 'About preview');
  await evaluate("[...document.querySelectorAll('.website-content-admin .detail-actions button')].find(button => button.textContent === 'Save').click()");
  await until(() => evaluate("document.querySelector('.website-content-admin .notice.success')?.textContent.includes('saved')"), 'About saved');
  await command('Page.navigate', { url: `${origin}/about` });
  await until(() => evaluate("document.querySelector('.about-page .content-contact')?.textContent === 'Browser updated synthetic contact'"), 'public About persistence');
  await command('Page.navigate', { url: `${origin}/admin/website-content` });
  await until(() => evaluate("[...document.querySelectorAll('.website-content-admin .detail-actions button')].some(button => button.textContent === 'Edit')"), 'Products content editor reload');
  await evaluate("[...document.querySelectorAll('.content-tabs button')].find(button => button.textContent === 'Products').click()");
  await evaluate("[...document.querySelectorAll('.website-content-admin .detail-actions button')].find(button => button.textContent === 'Edit').click()");
  await evaluate(`(() => { const field = document.querySelector('.website-items input[maxlength="150"]');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(field, 'Browser updated synthetic product');
    field.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  await evaluate("[...document.querySelectorAll('.website-content-admin .detail-actions button')].find(button => button.textContent === 'Save').click()");
  await until(() => evaluate("document.querySelector('.website-content-admin .notice.success')?.textContent.includes('saved')"), 'Products saved');
  await command('Page.navigate', { url: `${origin}/products` });
  await until(() => evaluate("document.querySelector('.website-items h2')?.textContent === 'Browser updated synthetic product'"), 'public Products persistence');
  console.log('PASS admin About, Gallery and Products editing, preview and public persistence');
  await evaluate("localStorage.removeItem('adminToken'); sessionStorage.setItem('wtsUserToken', 'member-only')");
  await command('Page.navigate', { url: `${origin}/admin/users/${fixture.otherId}` });
  await until(() => evaluate("location.pathname === '/admin/login'"), 'member blocked from Edit UI');
  console.log('PASS refreshed Admin User List and member denied Edit UI');
} finally {
  socket?.close(); chrome?.kill(); vite?.kill();
}
