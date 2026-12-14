// Message des fêtes (lib/holiday-notice.js) : affiché du 1er décembre au 6 janvier inclus, puis éteint seul.
const test = require('node:test');
const assert = require('node:assert/strict');
const { holidayNotice } = require('../lib/holiday-notice.ts');
const at = iso => Date.parse(iso);

test('message des fêtes : présent pendant les fêtes, éteint le 7 janvier au matin', () => {
  assert.equal(holidayNotice(at('2026-11-30T23:00:00+01:00')), null);
  assert.match(holidayNotice(at('2026-12-10T10:00:00+01:00')), /pas garantir une livraison avant Noël/);
  assert.ok(holidayNotice(at('2027-01-06T23:30:00+01:00')));
  assert.equal(holidayNotice(at('2027-01-07T00:00:00+01:00')), null);
});

test('message des fêtes : seulement sur la ligne « à commander » de la fiche', () => {
  const src = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'v3/pdp-view.mjs'), 'utf8');
  const line = name => src.split('\n').find(l => l.includes(name)) || '';
  assert.doesNotMatch(line('if (s === "instock")     return `<span class="pcard__dot pcard__dot--stock"'), /holidayNote/);
  assert.equal((src.match(/holidayNote\(\)/g) || []).length, 2);
});
