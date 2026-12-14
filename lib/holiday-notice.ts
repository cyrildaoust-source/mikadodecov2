// Message des fêtes sur les fiches des articles à commander (demande de Cyril du 02/12/2026, transmise par la
// Secrétaire) : les fournisseurs ne garantissent plus de livraison avant Noël. Bloc `avisFetes` de
// data/campaigns.json : affiché entre `startsAt` et `endsAt` seulement (extinction automatique), jamais sur un
// article en stock ni indisponible. Pour le retirer plus tôt : `"enabled": false`.
import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR } from './paths.ts';
import { now } from './christmas.ts';
import { errorMessage, isRecord } from './guards.ts';

interface HolidayNotice {
  enabled: boolean;
  startsAt: number;
  endsAt: number;
  text: string;
}

let CONFIG: HolidayNotice = { enabled: false, startsAt: 0, endsAt: 0, text: '' };
try {
  const campaigns: unknown = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'campaigns.json'), 'utf8'));
  const raw = isRecord(campaigns) && isRecord(campaigns.avisFetes) ? campaigns.avisFetes : {};
  CONFIG = { enabled: raw.enabled === true, startsAt: Date.parse(String(raw.startsAt)), endsAt: Date.parse(String(raw.endsAt)), text: String(raw.text || '').trim() };
} catch (e) { console.warn('[avis-fetes] configuration ignorée :', errorMessage(e)); }

// Texte à afficher maintenant, ou null.
function holidayNotice(at = now(), cfg = CONFIG): string | null {
  return cfg.enabled && cfg.text && at >= cfg.startsAt && at < cfg.endsAt ? cfg.text : null;
}

export { holidayNotice };
