// Index du catalogue dans Vercel Blob — ADR 0002, étape 2 (variante plan Hobby)
// ------------------------------------------------------------------------------
// Avant : chaque instance de la fonction relisait l'index sur le CDN de son propre
// endpoint /index-catalogue/<partie>.json ; CDN froid (déploiement, 24 h sans visite)
// → construction dans la requête d'un visiteur (13 à 60 s), et deux rendus possibles
// d'une même URL (liste de repli puis liste indexée).
//
// Maintenant : une route protégée (POST /api/cron/catalog-index, appelée toutes les
// 30 min par .github/workflows/warm-cache.yml — le Cron Vercel du plan Hobby ne permet
// qu'une exécution par jour) construit l'index et l'écrit ici, en 1 + PARTS fichiers
// JSON publics plus un `meta.json` (date, nombre de produits, URL des parties). Toutes
// les instances le lisent en un `list` + quelques `fetch` (~200 ms) au lieu de le
// reconstruire. Sans token Blob (dev, tests, Blob indisponible), rien ne change :
// l'ancien chemin reste en repli (catalog-scope.js).
//
// Les URL Blob sont publiques : c'est la même donnée que /index-catalogue aujourd'hui.
// `cacheControlMaxAge` = 60 s (minimum Blob) : une réécriture est visible en une minute.
import * as blobSdk from '@vercel/blob';
const PREFIX = 'catalog-index/';
const CACHE_MAX_AGE = 60;
import { isRecord } from '../guards.ts';
import type { CatalogIndex } from '../catalog-index.ts';

const WRITE_OPTIONS = { access: 'public', addRandomSuffix: false, allowOverwrite: true, cacheControlMaxAge: CACHE_MAX_AGE, contentType: 'application/json; charset=utf-8' } as const;
// Opérations Blob injectables (les tests passent les leurs).
type Put = (pathname: string, body: string, options: typeof WRITE_OPTIONS) => Promise<{ url: string }>;
type List = (options: { prefix: string; limit: number }) => Promise<{ blobs?: { pathname: string; url: string }[] }>;
type Fetch = (url: string, init?: RequestInit) => Promise<Pick<Response, 'ok' | 'status' | 'json' | 'text'>>;
const blobPut: Put = (...a) => blobSdk.put(...a);
const blobList: List = (...a) => blobSdk.list(...a);
const isOptionalNumber = (value: unknown): value is number | undefined => value === undefined || typeof value === 'number';
export interface IndexMeta {
  version: 1;
  // Écrits par writeIndex ; un meta plus ancien peut ne pas les porter.
  builtAt?: number;
  buildMs?: number;
  count?: number;
  parts: number;
  urls: Record<string, string>;
  writtenAt?: string;
}
const isMeta = (value: unknown): value is IndexMeta => isRecord(value) && value.version === 1 && isRecord(value.urls)
  && Object.values(value.urls).every((url) => typeof url === 'string') && Number.isInteger(value.parts)
  && isOptionalNumber(value.builtAt) && isOptionalNumber(value.buildMs) && isOptionalNumber(value.count);


function blobConfigured(env: NodeJS.ProcessEnv = process.env): boolean {
  return Boolean(env.BLOB_READ_WRITE_TOKEN);
}

const partNames = (parts: number): string[] => ['membres', ...Array.from({ length: parts }, (_, i) => String(i))];

// Écrit les parties empaquetées (packIndex) puis meta.json ; renvoie le contenu de meta.
async function writeIndex(packed: { membres: string; parts: string[] }, meta: { builtAt: number; buildMs?: number; count: number }, { put = blobPut }: { put?: Put } = {}): Promise<IndexMeta> {
  const files: [string, string][] = [['membres', packed.membres], ...packed.parts.map((text, i): [string, string] => [String(i), text])];
  const results = await Promise.all(files.map(([name, body]) => put(`${PREFIX}${name}.json`, body, WRITE_OPTIONS)));
  const urls = Object.fromEntries(results.map((r, i) => [files[i]?.[0], r.url]));
  const metaDoc: IndexMeta = { version: 1, ...meta, parts: packed.parts.length, urls, writtenAt: new Date().toISOString() };
  await put(`${PREFIX}meta.json`, JSON.stringify(metaDoc), WRITE_OPTIONS);
  return metaDoc;
}

// meta.json du store, ou null s'il n'y a pas encore d'index.
async function readMeta({ list = blobList, fetch = globalThis.fetch }: { list?: List; fetch?: Fetch } = {}): Promise<IndexMeta | null> {
  const { blobs = [] } = await list({ prefix: `${PREFIX}meta.json`, limit: 5 });
  const entry = blobs.find((b) => b.pathname === `${PREFIX}meta.json`);
  if (!entry) return null;
  const response = await fetch(entry.url, { cache: 'no-store' });
  if (!response.ok) throw new Error(`Index Blob meta HTTP ${response.status}`);
  const meta: unknown = await response.json();
  if (!isMeta(meta)) throw new Error('Index Blob : meta invalide');
  return meta;
}

// L'index complet (déballé par `unpack`, c.-à-d. unpackIndex) et son meta, ou null.
async function readIndex({ unpack, list, fetch = globalThis.fetch }: { unpack: (membres: string, parts: string[]) => CatalogIndex; list?: List; fetch?: Fetch }): Promise<{ index: CatalogIndex; meta: IndexMeta } | null> {
  const meta = await readMeta({ list, fetch });
  if (!meta) return null;
  const texts = await Promise.all(partNames(meta.parts).map(async (name) => {
    const url = meta.urls[name];
    if (!url) throw new Error(`Index Blob : partie ${name} absente du meta`);
    const response = await fetch(url);
    if (!response.ok) throw new Error(`Index Blob ${name} HTTP ${response.status}`);
    return response.text();
  }));
  const [membres = '', ...parts] = texts;
  return { index: unpack(membres, parts), meta };
}

// Petit document JSON à côté de l'index (Black Month : pièces remisées précalculées par le cron).
async function writeJson(name: string, doc: unknown, { put = blobPut }: { put?: Put } = {}): Promise<{ url: string }> {
  return put(`${PREFIX}${name}`, JSON.stringify(doc), WRITE_OPTIONS);
}
async function readJson(name: string, { list = blobList, fetch = globalThis.fetch }: { list?: List; fetch?: Fetch } = {}): Promise<unknown> {
  const { blobs = [] } = await list({ prefix: `${PREFIX}${name}`, limit: 5 });
  const entry = blobs.find((b) => b.pathname === `${PREFIX}${name}`);
  if (!entry) return null;
  const response = await fetch(entry.url, { cache: 'no-store' });
  if (!response.ok) throw new Error(`Blob ${name} HTTP ${response.status}`);
  return response.json();
}

export { PREFIX, blobConfigured, writeIndex, readMeta, readIndex, readJson, writeJson, partNames };
