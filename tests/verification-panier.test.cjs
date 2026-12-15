// Contrôle exhaustif borné du panier (verification/panier/panier.check.mjs) à chaque `npm test` : quantités,
// plafond des articles en promotion, empreinte de l'aperçu, délai et retrait annoncés. Le modèle TLA+ de l'aperçu
// (Java) se lance à part : bash verification/panier/verifier.sh.
const test = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const path = require('node:path');

test('panier : aucune règle cassée sur toutes les suites de 6 actions', () => {
  const out = execFileSync(process.execPath, [path.join(__dirname, '..', 'verification', 'panier', 'panier.check.mjs')], { encoding: 'utf8' });
  assert.match(out, /aucune règle cassée/);
});
