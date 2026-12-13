import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';

test('the eight client-approved About portraits match their numbered manifest entries', () => {
  const manifest = JSON.parse(readFileSync(resolve('../server/Assets/AboutMembers/manifest.json'), 'utf8'));
  assert.deepEqual(manifest, JSON.parse(readFileSync(resolve('../docs/client-content/about-member-manifest.json'), 'utf8')));
  assert.equal(manifest.length, 8);
  for (const [index, member] of manifest.entries()) {
    assert.equal(member.photo, `p${index + 1}.png`);
    assert.ok(member.name && member.posting);
    const photo = readFileSync(resolve('public/images/about-members', member.photo));
    assert.equal(createHash('sha256').update(photo).digest('hex'), member.sha256);
  }
  assert.equal(new Set(manifest.map(member => member.sha256)).size, 8);
  assert.ok(manifest.slice(0, 6).every(member => member.district === null));
  assert.equal(manifest[6].district, 'சேலம்');
  assert.equal(manifest[7].district, null);
});
