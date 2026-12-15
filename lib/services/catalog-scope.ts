// Index du catalogue (par portée et global) : construction, fraîcheur, pages filtrées.
// Extrait de server.js (phase 1 du plan d'architecture, octobre 2026) — code déplacé, pas réécrit.
import zlib from 'node:zlib';
import { filterParams, parseFilters, pctOff, type FilterInput, type FilterProduct } from '../catalog-filters.ts';
import { PARTS as INDEX_PARTS, buildCatalogIndex, packIndex, scopeProducts, unpackIndex, type CatalogIndex } from '../catalog-index.ts';
import * as store from './catalog-index-store.ts';
import { VARIANT_QUERY as CHAIR_VARIANT_QUERY, catalogueQuery, filterCatalog, readScopeCatalog, scopeQuery, type CatalogNode, type CatalogPage } from '../chair-catalog.ts';
import { acceptProduct, categoryScope, indexedCollections, memberSources, type FilterScope } from '../filter-scopes.ts';
import { shopifyFetch } from '../shopify/client.ts';
import { CARD_IMAGE_WIDTH, mapProduct, shopifyResize } from '../shopify/product-mapper.ts';
import { PRODUCT_CARD_FIELDS } from '../shopify/queries.ts';
import type { ShopifySeo } from '../shopify/types.ts';
import { bucket } from '../cache.ts';
import { errorMessage } from '../guards.ts';
import type { IndexMeta } from './catalog-index-store.ts';
import { ORIGIN } from '../config.ts';
import { getCollections } from './catalog.ts';
import { withLivePrices, stillPromoted } from '../live-prices.ts';

// Champs de carte : fragment PRODUCT_CARD_FIELDS de lib/shopify/queries.js (source unique).
const SCOPE_QUERY = scopeQuery(PRODUCT_CARD_FIELDS);
// Index filtrable par collection (Chaises et les sous-catégories) : toute la collection
// et toutes ses variantes, calculés une fois et frais 5 min. Un seul chargement à la fois
// par collection ; /api/revalidate vide ces index.
type ScopeIndex = Awaited<ReturnType<typeof readScopeCatalog>>;
const scopeCache = bucket<ScopeIndex>('catalog:index:');
const scopeLoading = new Map<string, Promise<ScopeIndex>>();
const SCOPE_FRESH = 5 * 60_000, SCOPE_STALE = 30 * 60_000;
function loadScopeIndex(handle: string): Promise<ScopeIndex> {
  const loading = scopeLoading.get(handle);
  if (loading) return loading;
  const pending = readScopeCatalog(
    async after => (await shopifyFetch<{ collection?: CatalogPage | null }>(SCOPE_QUERY, { handle, after })).collection,
    (node: CatalogNode) => {
      const card = mapProduct(node);
      card.variants.forEach(variant => { variant.image = shopifyResize(variant.image, CARD_IMAGE_WIDTH); });
      return card;
    },
    async (productHandle, after) => (await shopifyFetch<{ product?: { variants: CatalogNode['variants'] } | null }>(CHAIR_VARIANT_QUERY, { handle: productHandle, after })).product?.variants,
  ).then(data => { scopeCache.setEntry(handle, { data, expiry: Date.now() + SCOPE_FRESH }); return data; })
    .finally(() => { scopeLoading.delete(handle); });
  scopeLoading.set(handle, pending);
  return pending;
}
async function getScopeIndex(handle: string): Promise<ScopeIndex> {
  const entry = scopeCache.peek(handle), now = Date.now();
  if (entry && entry.expiry > now) return entry.data;
  const load = loadScopeIndex(handle);
  // Index expiré depuis peu : le visiteur reçoit la version précédente pendant que la
  // collection se relit (plusieurs secondes pour les plus grandes). Au-delà de 30 min,
  // ou si la relecture échoue longtemps, la page attend des données fraîches.
  if (entry && now - entry.expiry < SCOPE_STALE) { load.catch(error => console.warn('[catalog-refresh]', handle, errorMessage(error))); return entry.data; }
  return load;
}
// ─── Index commun des pages filtrées ───────────────────
// Tout le catalogue publié (fiches, variantes, filtres) et l'appartenance aux familles
// et sous-catégories. Sur Vercel, une fonction le construit (~1 min) derrière
// /index-catalogue/<partie>.json, que le CDN garde 15 min puis renouvelle en arrière-plan ;
// les autres instances le lisent au CDN. Hors Vercel (dev, tests), il est construit ici.
const CATALOGUE_QUERY = catalogueQuery(PRODUCT_CARD_FIELDS);
const INDEX_FRESH = 5 * 60_000, INDEX_STALE = 24 * 60 * 60_000, INDEX_WAIT = 4000, INDEX_RETRY = 10_000;
type IndexSource = 'blob' | 'cdn' | 'local';
type IndexResponse = { builtAt: number; count: number; texts: Record<string, string>; gzip: Record<string, Buffer> };
let indexEntry: { index: CatalogIndex; fetchedAt: number; source: IndexSource } | null = null;
let indexPending: Promise<CatalogIndex> | null = null, indexFailedAt = 0;
let indexBuilding: Promise<IndexResponse> | null = null, indexResponse: IndexResponse | null = null;
function indexCard(node: CatalogNode) {
  // Sans description : inutile aux listes ; allège l'index.
  const { description: _description, ...card } = mapProduct(node);
  card.variants.forEach(variant => { variant.image = shopifyResize(variant.image, CARD_IMAGE_WIDTH); });
  return card;
}
const buildIndexNow = () => buildCatalogIndex({ fetch: shopifyFetch, catalogueQuery: CATALOGUE_QUERY, variantQuery: CHAIR_VARIANT_QUERY, mapProduct: indexCard, handles: indexedCollections() });
function indexSourceURL(): string | null {
  if (process.env.CATALOG_INDEX_URL) return process.env.CATALOG_INDEX_URL;
  if (!process.env.VERCEL) return null;
  return (process.env.VERCEL_ENV === 'production' ? ORIGIN : 'https://' + process.env.VERCEL_URL) + '/index-catalogue';
}
async function fetchIndex(base: string): Promise<CatalogIndex> {
  const headers: Record<string, string> = {};
  // Les previews sont protégées : la fonction utilise le secret d'automatisation du projet.
  if (process.env.VERCEL_ENV !== 'production' && process.env.VERCEL_AUTOMATION_BYPASS_SECRET) headers['x-vercel-protection-bypass'] = process.env.VERCEL_AUTOMATION_BYPASS_SECRET;
  const texts = await Promise.all(['membres', ...Array.from({ length: INDEX_PARTS }, (_, i) => String(i))].map(async part => {
    const response = await fetch(`${base}/${part}.json`, { headers });
    if (!response.ok) throw new Error(`Index ${part} HTTP ${response.status}`);
    return response.text();
  }));
  const [membres = '', ...parts] = texts;
  return unpackIndex(membres, parts);
}
// Hors Vercel, même chemin que le CDN (allègement puis recollage) pour tester le transport.
async function buildIndexLocally(): Promise<CatalogIndex> {
  const packed = packIndex(await buildIndexNow());
  return unpackIndex(packed.membres, packed.parts);
}
// Source de l'index, dans l'ordre : Blob (écrit par POST /api/cron/catalog-index, ADR 0002
// étape 2), CDN de /index-catalogue (Blob encore vide ou indisponible), construction locale.
async function loadIndex(): Promise<{ index: CatalogIndex; source: IndexSource }> {
  if (store.blobConfigured()) {
    try {
      const got = await store.readIndex({ unpack: unpackIndex });
      if (got) return { index: got.index, source: 'blob' };
      console.warn('[catalog-index] Blob vide : repli sur le CDN / la construction');
    } catch (error) { console.warn('[catalog-index] Blob illisible :', errorMessage(error)); }
  }
  const url = indexSourceURL();
  if (url) return { index: await fetchIndex(url), source: 'cdn' };
  return { index: await buildIndexLocally(), source: 'local' };
}
// Construit l'index et l'écrit dans Blob (POST /api/cron/catalog-index). L'instance qui
// construit garde le résultat en mémoire et le sert aussi à /index-catalogue.
async function buildAndStoreIndex() {
  if (!store.blobConfigured()) throw Object.assign(new Error('Blob non configuré (BLOB_READ_WRITE_TOKEN)'), { status: 503 });
  const t0 = Date.now();
  const index = await buildIndexNow();
  const packed = packIndex(index);
  const meta = await store.writeIndex(packed, { builtAt: index.builtAt, buildMs: index.buildMs, count: index.products.length });
  indexEntry = { index: unpackIndex(packed.membres, packed.parts), fetchedAt: Date.now(), source: 'blob' };
  indexResponse = { builtAt: index.builtAt, count: index.products.length, texts: { membres: packed.membres, ...Object.fromEntries(packed.parts.map((text, i) => [String(i), text])) }, gzip: {} };
  metaCache = { at: Date.now(), meta };
  return { ...meta, ms: Date.now() - t0 };
}
function refreshIndex(): Promise<CatalogIndex> {
  if (!indexPending) {
    indexPending = loadIndex()
      .then(({ index, source }) => { indexEntry = { index, fetchedAt: Date.now(), source }; return index; })
      .catch(error => { indexFailedAt = Date.now(); console.warn('[catalog-index] lecture impossible', errorMessage(error)); throw error; })
      .finally(() => { indexPending = null; });
  }
  return indexPending;
}
// patient : attendre la construction complète (sitemap, lu par les robots et mis en cache).
async function getCatalogIndex({ patient = false }: { patient?: boolean } = {}): Promise<CatalogIndex> {
  const now = Date.now();
  if (indexEntry && now - indexEntry.fetchedAt < INDEX_FRESH) return indexEntry.index;
  if (indexEntry && now - indexEntry.index.builtAt < INDEX_STALE) {
    // Version précédente servie tout de suite ; la suivante arrive en arrière-plan.
    if (now - indexFailedAt > INDEX_RETRY) refreshIndex().catch(error => console.warn('[catalog-index] relecture', errorMessage(error)));
    return indexEntry.index;
  }
  if (!indexPending && now - indexFailedAt < INDEX_RETRY) throw new Error('Index indisponible (échec récent)');
  const pending = refreshIndex();
  pending.catch(() => {});
  if (patient) return pending;
  // Premier chargement après un déploiement : la page n'attend pas la construction complète.
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([pending, new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error('Index en préparation')), INDEX_WAIT); })]);
  } finally { clearTimeout(timer); }
}
const INDEX_PART_NAMES = new Set(['membres', ...Array.from({ length: INDEX_PARTS }, (_, i) => String(i))]);
async function scopeCollectionInfo(scope: FilterScope): Promise<{ handle: string; title: string; description: string | undefined; seo?: ShopifySeo | null }> {
  if (scope.kind !== 'subcategory' && scope.kind !== 'collection') return { handle: scope.handle, title: scope.label, description: scope.sub };
  try {
    const c = (await getCollections()).find(item => item.handle === scope.handle);
    return { handle: scope.handle, title: c?.name || scope.label, description: c?.description || '', seo: c?.seo };
  } catch { return { handle: scope.handle, title: scope.label, description: '' }; }
}
async function scopeProductsFor(scope: FilterScope): Promise<FilterProduct[]> {
  try { return scopeProducts(await getCatalogIndex(), scope, { acceptProduct, memberSources, categoryScope }); }
  catch (error) {
    if (scope.fallback !== 'collection') throw error;
    console.warn('[catalog-index] liste directe', scope.handle, errorMessage(error));
    return (await getScopeIndex(scope.handle)).products;
  }
}
// Résultats mémorisés par liste et par combinaison de filtres (la page non filtrée
// revient le plus souvent) ; ils se renouvellent avec l'index.
const scopePageMemo = new WeakMap<FilterProduct[], Map<string, ReturnType<typeof filterCatalog>>>();
const promotedMemo = new WeakMap<FilterProduct[], { key: string; list: FilterProduct[] }>();   // liste de l'index → { key, list } : même liste filtrée tant que les sorties sont les mêmes
async function livePromotions(products: FilterProduct[]): Promise<FilterProduct[]> {
  const kept = await stillPromoted(products);
  if (kept === products) return products;
  const key = kept.map((p) => p.card?.variantId).join(), seen = promotedMemo.get(products);
  if (seen?.key === key) return seen.list;
  promotedMemo.set(products, { key, list: kept });
  return kept;
}
async function getScopePage<S extends FilterScope>(scope: S, query: FilterInput) {
  const [indexed, collection, { DISPLAY_PAGE_SIZE }] = await Promise.all([scopeProductsFor(scope), scopeCollectionInfo(scope), import('../../v3/catalog-pagination.mjs')]);
  // Promotions : promo terminée dans Shopify = fiche retirée avant pagination, comptes et pages restent justes.
  const products = scope.kind === 'promotions' ? await livePromotions(indexed) : indexed;
  let memo = scopePageMemo.get(products);
  if (!memo) scopePageMemo.set(products, memo = new Map());
  const key = filterParams(parseFilters(query, { defaultSort: scope.defaultSort || 'pop' }), { defaultSort: scope.defaultSort || 'pop' }).toString();
  let result = memo.get(key);
  if (!result) {
    result = filterCatalog(products, query, DISPLAY_PAGE_SIZE, { categories: scope.categories, preferDiscount: Boolean(scope.preferDiscount), defaultSort: scope.defaultSort || 'pop' });
    const oldest = memo.keys().next();
    if (memo.size >= 200 && !oldest.done) memo.delete(oldest.value);
    memo.set(key, result);
  }
  // Prix et prix barrés relus dans Shopify pour les cartes de la page (l'index peut avoir jusqu'à 10 min de retard).
  const items = await withLivePrices(result.items || []);
  return { scope, collection, ...result, items };
}
// Nombre de fiches d'une page par tranche de prix (tuiles de budget de la page Idées cadeaux) : une
// finition dans la tranche suffit, comme le filtre min/max ; mémorisé par version d'index.
type Band = { min?: number | null; max?: number | null };
const bandMemo = new WeakMap<FilterProduct[], Map<string, number[]>>();
async function getScopeBandCounts(scope: FilterScope, bands: readonly Band[]): Promise<number[]> {
  const products = await scopeProductsFor(scope);
  let memo = bandMemo.get(products);
  if (!memo) bandMemo.set(products, memo = new Map());
  let counts = memo.get(scope.handle);
  if (!counts) memo.set(scope.handle, counts = bands.map(b => products.filter(p => p.variants.some(v => Number.isFinite(v.price) && (b.min == null || v.price >= b.min) && (b.max == null || v.price <= b.max))).length));
  return counts;
}
// Page Promotions : une tuile par famille du catalogue qui a des fiches en promotion (nombre réel). Mémorisé par
// version d'index. La photo de la tuile est celle de la famille (rendu), jamais celle d'un produit remisé.
type FamilyTile = { value: string; label: string; count: number };
const tilesMemo = new WeakMap<FilterProduct[], FamilyTile[]>();
async function getScopeFamilyTiles(scope: FilterScope): Promise<FamilyTile[]> {
  const products = await scopeProductsFor(scope);
  let tiles = tilesMemo.get(products);
  if (!tiles) {
    tilesMemo.set(products, tiles = (scope.categories || []).flatMap(c => {
      const count = products.filter(p => (p.category || []).includes(c.value)).length;
      return count ? [{ value: c.value, label: c.label, count }] : [];
    }));
  }
  return tiles;
}
// Nombre de fiches ayant au moins une finition remisée d'au moins n % (raccourcis « −20 % et plus »…).
const discountMemo = new WeakMap<FilterProduct[], Map<string, number[]>>();
async function getScopeDiscountCounts(scope: FilterScope, bands: readonly number[]): Promise<number[]> {
  const products = await scopeProductsFor(scope);
  let memo = discountMemo.get(products);
  if (!memo) discountMemo.set(products, memo = new Map());
  const key = bands.join(',');
  let counts = memo.get(key);
  if (!counts) memo.set(key, counts = bands.map(n => products.filter(p => (p.variants || []).some(v => pctOff(v) >= n)).length));
  return counts;
}
// Partie d'index servie par /index-catalogue/<part>.json : construite au plus une fois
// par INDEX_FRESH, gzippée à la demande et mémorisée par instance (état privé du module).
// meta.json de Blob, relu au plus une fois par minute (un appel `list` sinon à chaque hit).
let metaCache: { at: number; meta: IndexMeta | null } | null = null;
async function blobMeta(): Promise<IndexMeta | null> {
  if (metaCache && Date.now() - metaCache.at < 60_000) return metaCache.meta;
  const meta = await store.readMeta();
  metaCache = { at: Date.now(), meta };
  return meta;
}
// Partie d'index : adresse Blob où renvoyer, ou texte gzippé construit ici.
type IndexPart = { redirect: string; builtAt?: number; count?: number } | { gzip: Buffer; builtAt: number; count: number };
async function indexPart(part: string): Promise<IndexPart | null> {
  if (!INDEX_PART_NAMES.has(part)) return null;
  // Index déjà dans Blob : on y renvoie, aucune construction dans la requête.
  if (store.blobConfigured()) {
    try { const meta = await blobMeta(); const url = meta?.urls?.[part]; if (meta && url) return { redirect: url, builtAt: meta.builtAt, count: meta.count }; }
    catch (error) { console.warn('[index-catalogue] meta Blob illisible :', errorMessage(error)); }
  }
  if (!indexResponse || Date.now() - indexResponse.builtAt > INDEX_FRESH) {
    indexBuilding ||= buildIndexNow()
      .then(index => { const packed = packIndex(index); return { builtAt: index.builtAt, count: index.products.length, texts: { membres: packed.membres, ...Object.fromEntries(packed.parts.map((text, i) => [String(i), text])) }, gzip: {} }; })
      .finally(() => { indexBuilding = null; });
    indexResponse = await indexBuilding;
  }
  const gzip = indexResponse.gzip[part] ||= zlib.gzipSync(indexResponse.texts[part] ?? '');
  return { gzip, builtAt: indexResponse.builtAt, count: indexResponse.count };
}

// État de l'index pour /api/health : date de construction, âge, nombre de produits.
function indexStatus() {
  if (!indexEntry) return { loaded: false };
  const builtAt = indexEntry.index.builtAt;
  return { loaded: true, source: indexEntry.source || 'cdn', builtAt: new Date(builtAt).toISOString(), ageS: Math.round((Date.now() - builtAt) / 1000), products: indexEntry.index.products.length };
}

export { INDEX_PART_NAMES, buildAndStoreIndex, getCatalogIndex, getScopeBandCounts, getScopeDiscountCounts, getScopeFamilyTiles, getScopePage, indexPart, indexStatus };
