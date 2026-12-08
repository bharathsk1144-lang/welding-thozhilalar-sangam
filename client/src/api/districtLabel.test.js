import test from 'node:test';
import assert from 'node:assert/strict';
import { districtLabel } from './districtLabel.js';

test('Sivagangai display spelling preserves the stored district key', () => {
  assert.equal(districtLabel('Sivaganga'), 'Sivagangai');
  assert.equal(districtLabel('SIVAGANGA'), 'Sivagangai');
  assert.equal(districtLabel('Chennai'), 'Chennai');
});
