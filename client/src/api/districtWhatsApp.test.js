import assert from 'node:assert/strict';
import test from 'node:test';
import { hasUsableDistrictWhatsAppLink } from './districtWhatsApp.js';

test('district group link accepts a configured HTTPS invite only', () => {
  assert.equal(hasUsableDistrictWhatsAppLink('https://chat.whatsapp.com/synthetic-staging-test-only'), true);
  for (const value of ['', 'https://chat.whatsapp.com/replace-with-chennai',
    'http://chat.whatsapp.com/synthetic-staging-test-only', 'https://other.example/synthetic-staging-test-only',
    'https://chat.whatsapp.com/synthetic-staging-test-only?redirect=1']) {
    assert.equal(hasUsableDistrictWhatsAppLink(value), false, value);
  }
});
