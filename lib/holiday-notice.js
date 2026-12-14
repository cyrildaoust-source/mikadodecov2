// Message des fêtes sur les fiches des articles à commander (demande de Cyril du 02/12/2026, transmise par la
// Secrétaire) : les fournisseurs ne garantissent plus de livraison avant Noël. Bloc `avisFetes` de
// data/campaigns.json : affiché entre `startsAt` et `endsAt` seulement (extinction automatique), jamais sur un
// article en stock ni indisponible. Pour le retirer plus tôt : `"enabled": false`.
const fs = require('fs');
const path = require('path');
const { DATA_DIR } = require('./paths.ts');
const { now } = require('./christmas');

let CONFIG = { enabled: false, startsAt: 0, endsAt: 0, text: '' };
try {
  const raw = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'campaigns.json'), 'utf8')).avisFetes || {};
  CONFIG = { enabled: raw.enabled === true, startsAt: Date.parse(raw.startsAt), endsAt: Date.parse(raw.endsAt), text: String(raw.text || '').trim() };
} catch (e) { console.warn('[avis-fetes] configuration ignorée :', e.message); }

// Texte à afficher maintenant, ou null.
function holidayNotice(at = now(), cfg = CONFIG) {
  return cfg.enabled && cfg.text && at >= cfg.startsAt && at < cfg.endsAt ? cfg.text : null;
}

module.exports = { holidayNotice };
