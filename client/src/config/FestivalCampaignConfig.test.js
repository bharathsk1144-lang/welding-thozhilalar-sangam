import test from 'node:test';
import assert from 'node:assert/strict';
import { activeFestivalPhase, kolkataDateKey, festivalCampaign } from './FestivalCampaignConfig.js';

test('Kolkata dates select the correct festival phase and expire without a deployment', () => {
  const phase = (instant) => activeFestivalPhase(new Date(instant))?.id ?? null;
  assert.equal(kolkataDateKey(new Date('2026-12-28T18:30:00Z')), '2026-12-29');
  assert.equal(phase('2026-12-28T18:29:59Z'), null);
  assert.equal(phase('2026-12-28T18:30:00Z'), 'advance');
  assert.equal(phase('2026-12-31T18:30:00Z'), 'new-year');
  assert.equal(phase('2027-01-10T18:30:00Z'), 'pongal');
  assert.equal(phase('2027-01-17T18:29:59Z'), 'pongal');
  assert.equal(phase('2027-01-17T18:30:00Z'), null);
  assert.equal(activeFestivalPhase(new Date('2027-01-01T00:00:00Z'), { ...festivalCampaign, enabled: false }), null);
});
