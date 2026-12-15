// Redirections des anciennes fiches produit — Mikado Deco (ADR 0014)
// -------------------------------------------------------------------
// data/redirections.json est produit par l'importateur (schéma mikado.redirections@2, exports/site/
// de mikado-importer) et copié tel quel dans le dépôt du site : chaque nouvelle livraison remplace la
// précédente, le site ne l'édite jamais à la main. Seul le champ `status` décide :
//
//   { "from": "ancien-handle", "to": "handle-publie" | "/collections/<handle>", "status": 301 }
//   { "from": "ancien-handle", "status": 410 }   // retirée pour de bon, aucune destination
//
// Règle d'or, posée par l'importateur : UNE FICHE PUBLIÉE PASSE TOUJOURS AVANT LA TABLE. Les routes
// cherchent d'abord la fiche dans Shopify ; la table ne s'applique qu'aux handles sans fiche publiée.
// Les sections `a_verifier`, `rules` et `incomplete` du fichier sont ignorées (Cyril tranche).
// Pas de règles dans vercel.json : 4 386 entrées dépassent sa limite (2 048) et seraient aveugles à
// la fiche publiée.
import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR } from './paths.ts';

export const SCHEMA = 'mikado.redirections@2';
const FILE = path.join(DATA_DIR, 'redirections.json');
// 301 et 410 : une fiche republiée sous un ancien handle réapparaît en une heure au plus à l'edge
// (pas de purge par URL sur Vercel), cinq minutes au plus dans un navigateur.
export const CACHE_CONTROL = 'public, max-age=300, s-maxage=3600';

export type Redirect =
  | { readonly status: 410 }
  | { readonly status: 301; readonly to: string };

type TableInfo = {
  schema: string | null;
  generatedAt: string | null;
  counts: Readonly<Record<string, number>>;
  entries: number;
  error: string | null;
};

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;

function parseEntry(value: unknown): [string, Redirect] | null {
  if (!isRecord(value) || typeof value.from !== 'string' || !value.from) return null;
  if (value.status === 410) return [value.from, { status: 410 }];
  if (value.status === 301 && typeof value.to === 'string' && value.to) return [value.from, { status: 301, to: value.to }];
  return null;
}

function countsOf(value: unknown): Record<string, number> {
  if (!isRecord(value)) return {};
  return Object.fromEntries(Object.entries(value).filter((pair): pair is [string, number] => typeof pair[1] === 'number'));
}

const MAP = new Map<string, Redirect>();
let table: TableInfo = { schema: null, generatedAt: null, counts: {}, entries: 0, error: null };
try {
  const raw: unknown = JSON.parse(fs.readFileSync(FILE, 'utf8'));
  const schema = isRecord(raw) ? raw.schema : undefined;
  if (!isRecord(raw) || schema !== SCHEMA) throw new Error(`schéma ${typeof schema === 'string' && schema ? schema : 'absent'} (attendu ${SCHEMA})`);
  const list = Array.isArray(raw.redirections) ? raw.redirections : [];
  for (const value of list) {
    const entry = parseEntry(value);
    if (entry) MAP.set(entry[0], entry[1]);
  }
  table = { schema: SCHEMA, generatedAt: typeof raw.generated_at === 'string' ? raw.generated_at : null, counts: countsOf(raw.counts), entries: MAP.size, error: null };
} catch (e) {
  // Table absente ou invalide : le site fonctionne sans redirections (404 comme avant), et /api/health le dit.
  const message = e instanceof Error ? e.message : String(e);
  table = { schema: null, generatedAt: null, counts: {}, entries: 0, error: message };
  console.warn('[redirections] table ignorée :', message);
}

// Entrée de la table pour un ancien handle ; null si inconnu.
export const lookupRedirect = (handle: unknown): Redirect | null => MAP.get(String(handle || '')) || null;
// Cible HTTP d'une entrée 301 : un chemin tel quel, ou la fiche publiée du nouveau handle.
export const redirectTarget = (entry: { readonly to: string }): string => (entry.to.startsWith('/') ? entry.to : '/produit.html?handle=' + encodeURIComponent(entry.to));
// Pour /api/health et les tests.
export const redirectionStats = (): TableInfo => ({ ...table });
