// Index commun des pages filtrées : tout le catalogue publié (fiches, variantes et
// données de filtre) dans l'ordre des ventes, et l'appartenance aux familles et
// sous-catégories. Il est construit en arrière-plan puis gardé par le CDN
// (/index-catalogue/<partie>.json) : aucune page n'attend la relecture de Shopify.
import { readScopeCatalog } from './chair-catalog.ts';
import { isPromoTagged } from './promo-tags.ts';
import { variantSearchWords } from './catalog-filters.ts';
import productVariant from '../v3/product-variant.js';   // module partagé avec le navigateur (UMD)
const { imageIdentity } = productVariant;
import { leadTimeFor } from './lead-time.ts';
import { isRecord } from './guards.ts';
import type { CatalogCard, FilterProduct, FilterVariant } from './catalog-filters.ts';
import type { CatalogNode, FetchVariants } from './chair-catalog.ts';
import type { FilterScope, MemberScope } from './filter-scopes.ts';
import type { PageInfo } from './shopify/types.ts';

// Transport GraphQL : la forme de la réponse est celle de la requête envoyée.
export type GraphFetch = <T>(query: string, variables: Record<string, unknown>) => Promise<T>;
export interface CatalogIndex {
  version: 1;
  builtAt: number;
  buildMs?: number;
  products: FilterProduct[];
  // Membres de chaque collection indexée (identifiants de fiches, ordre de Shopify).
  members: Record<string, string[]>;
}
interface MembersPage {
  collection?: { products: { pageInfo: PageInfo; nodes: { id: string }[] } } | null;
}

const MEMBERS_QUERY = `query CollectionMembers($handle: String!, $after: String) {
  collection(handle: $handle) { products(first: 250, after: $after) {
    pageInfo { hasNextPage endCursor }
    nodes { id }
  } }
}`;

async function pool<T, R>(items: readonly T[], limit: number, task: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = [];
  const queue = items.entries();   // file commune : chaque tâche prend l'élément suivant
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    for (const [i, item] of queue) results[i] = await task(item);
  }));
  return results;
}

async function readMembers(fetch: GraphFetch, handle: string): Promise<string[] | null> {
  const ids: string[] = [], cursors = new Set<string | null>();
  let after: string | null = null;
  do {
    if (cursors.has(after)) throw new Error('Member cursor did not advance');
    cursors.add(after);
    const collection: MembersPage['collection'] = (await fetch<MembersPage>(MEMBERS_QUERY, { handle, after })).collection;
    if (!collection) return null;
    ids.push(...collection.products.nodes.map(n => n.id));
    after = collection.products.pageInfo.hasNextPage ? collection.products.pageInfo.endCursor ?? null : null;
    if (collection.products.pageInfo.hasNextPage && !after) throw new Error('Missing member cursor');
  } while (after);
  return ids;
}

// fetch(query, variables) : transport Shopify ; mapProduct : carte commune du site.
interface BuildOptions {
  fetch: GraphFetch;
  catalogueQuery: string;
  variantQuery: string;
  mapProduct: (node: CatalogNode) => CatalogCard;
  handles: string[];
}
async function buildCatalogIndex({ fetch, catalogueQuery, variantQuery, mapProduct, handles }: BuildOptions): Promise<CatalogIndex> {
  const started = Date.now();
  const [catalogue, members] = await Promise.all([
    readScopeCatalog(
      async after => ({ handle: 'catalogue', title: 'Catalogue', products: (await fetch<{ products: NonNullable<Awaited<ReturnType<Parameters<typeof readScopeCatalog>[0]>>>['products'] }>(catalogueQuery, { after })).products }),
      mapProduct,
      async (handle, after) => (await fetch<{ product?: { variants: Awaited<ReturnType<FetchVariants>> } | null }>(variantQuery, { handle, after })).product?.variants,
    ),
    pool(handles, 6, handle => readMembers(fetch, handle)),
  ]);
  return {
    version: 1, builtAt: Date.now(), buildMs: Date.now() - started,
    products: catalogue.products,
    members: Object.fromEntries(handles.flatMap((h, i) => { const ids = members[i]; return ids ? [[h, ids]] : []; })),
  };
}

// Ordre « mélangé » : les marques se succèdent à tour de rôle (ordre des marques et ordre interne de chaque
// marque tirés au sort), ce qui mélange aussi les prix et les familles. La graine est le JOUR de construction
// de l'index : la page change chaque jour, mais reste la même pour un visiteur qui tourne les pages.
function seededRandom(seed: number): () => number {
  let t = seed >>> 0;
  return () => { t = (t + 0x6D2B79F5) >>> 0; let r = Math.imul(t ^ (t >>> 15), 1 | t); r ^= r + Math.imul(r ^ (r >>> 7), 61 | r); return ((r ^ (r >>> 14)) >>> 0) / 4294967296; };
}
function mixOrder<P extends { brand?: string; card?: { brand?: string } }>(products: readonly P[], seed: number): P[] {
  const rand = seededRandom(seed);
  const shuffle = <T>(list: readonly T[]): T[] => list.map((p): [number, T] => [rand(), p]).sort((a, b) => a[0] - b[0]).map(([, p]) => p);
  const byBrand = new Map<string, P[]>();
  for (const p of products) { const key = p.brand || p.card?.brand || ''; const group = byBrand.get(key); if (group) group.push(p); else byBrand.set(key, [p]); }
  const groups = shuffle([...byBrand.values()]).map(shuffle);
  const out: P[] = [];
  for (let round = 0; out.length < products.length; round++) for (const g of groups) { const p = g[round]; if (p) out.push(p); }
  return out;
}

// Produits d'une page filtrée, dans l'ordre des ventes (ou mélangé), avec leurs catégories.
// Calculé une fois par version d'index et par page.
type MembersOf = (handle: string | null | undefined) => Set<string> | null;
interface ScopeRules {
  acceptProduct: (scope: MemberScope, card: CatalogCard, membersOf: MembersOf) => boolean;
  memberSources: (scope: MemberScope) => string[];
  categoryScope: (scope: FilterScope, value: string) => MemberScope | null;
}
const scopeCache = new WeakMap<CatalogIndex, Map<string, FilterProduct[]>>();
function scopeProducts(index: CatalogIndex, scope: FilterScope, { acceptProduct, memberSources, categoryScope }: ScopeRules): FilterProduct[] {
  let byScope = scopeCache.get(index);
  if (!byScope) scopeCache.set(index, byScope = new Map());
  const known = byScope.get(scope.handle);
  if (known) return known;
  const sets = new Map<string, Set<string> | null>();
  const membersOf: MembersOf = handle => {
    if (!handle) return null;
    if (!sets.has(handle)) { const ids = index.members[handle]; sets.set(handle, ids ? new Set(ids) : null); }
    return sets.get(handle) ?? null;
  };
  // Appartenance à une page : l'une de ses collections, puis ses règles propres.
  const belongs = (target: MemberScope | null): ((card: CatalogCard) => boolean) | null => {
    if (!target) return null;
    const sets = memberSources(target).map(membersOf);
    // Pages définies par des règles sur les fiches (catalogue, créateur, idées cadeaux, mots de tags, promotions) : pas de collection obligatoire.
    // Marques : leur collection Shopify, à défaut leur fournisseur (acceptProduct).
    const vendor = target.kind === 'collection' ? target.vendor : undefined;
    if (!['catalogue', 'designer', 'gifts', 'tagged', 'promotions'].includes(target.kind) && !vendor && !sets[0]) return null;
    const present = sets.filter((set): set is Set<string> => Boolean(set));
    return card => (!present.length || present.some(set => set.has(card.id))) && acceptProduct(target, card, membersOf);
  };
  const inScope = belongs(scope);
  if (!inScope) throw new Error('Collection absente de l\'index : ' + scope.handle);
  const categories = (scope.categories || []).flatMap((c): [string, (card: CatalogCard) => boolean][] => { const test = belongs(categoryScope(scope, c.value)); return test ? [[c.value, test]] : []; });
  let products = index.products.flatMap(p => {
    if (!inScope(p.card)) return [];
    return categories.length ? [{ ...p, category: categories.filter(([, test]) => test(p.card)).map(([value]) => value) }] : [p];
  });
  // Idées cadeaux : ordre « mélangé » (demande de Cyril du 13 octobre 2026 : « plein d'idées différentes »,
  // pas les meilleures ventes, qui alignent les petits prix en tête).
  if (scope.order === 'mix') {
    // Les remises d'abord (balises de raison, lib/promo-tags.js), mélangées entre elles, puis le reste.
    const seed = Math.floor(index.builtAt / 86_400_000);
    const promo = (p: FilterProduct): boolean => isPromoTagged(p.card.tags);
    products = [...mixOrder(products.filter(promo), seed), ...mixOrder(products.filter(p => !promo(p)), seed)];
  }
  // Catalogue : les familles en alternance (assise, table, luminaire, objet…), chacune dans l'ordre des ventes
  // (Cyril, 22 octobre 2026 : classé par ventes, « ce ne sont que des petits objets »).
  if (scope.order === 'families') {
    const queues = new Map((scope.categories || []).map((c): [string, FilterProduct[]] => [c.value, []])), rest: FilterProduct[] = [];
    for (const p of products) { const first = (p.category || [])[0]; const q = first === undefined ? undefined : queues.get(first); (q || rest).push(p); }
    const groups = [...queues.values(), rest].filter(g => g.length), out: FilterProduct[] = [];
    for (let round = 0; out.length < products.length; round++) for (const g of groups) { const p = g[round]; if (p) out.push(p); }
    products = out;
  }
  // Ordre choisi dans Shopify pour la collection (marques, Nouveautés…).
  if (scope.order === 'collection') {
    const position = new Map((scope.members ? index.members[scope.members] || [] : []).map((id, i) => [id, i]));
    products = products.sort((a, b) => (position.get(a.card.id) ?? 1e9) - (position.get(b.card.id) ?? 1e9));
  }
  byScope.set(scope.handle, products);
  return products;
}

// Transport vers le CDN, qui ne garde pas les réponses trop lourdes (26 Mo bruts ;
// essai du 24 septembre : 6 Mo gardés, 18 Mo refusés). L'index est donc allégé
// (variantes en double, galeries, mots de recherche recalculables, préfixe des
// images) puis découpé en parties d'environ 3 Mo. Les parties se recollent par
// identifiant, dans l'ordre des ventes porté par la partie « membres ».
const PARTS = 4;
const CDN_PREFIX = 'https://cdn.shopify.com/s/files/1/0958/8441/1209/files/';
const CDN_TOKEN = '@cdn/';
const partOf = (id: string): number => { let h = 0; for (const c of id) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h % PARTS; };
const DEFAULTS = { compareAtPrice: null, partialFinish: false, searchFacts: null, appearance: [] } as const satisfies Partial<FilterVariant>;
type DefaultKey = keyof typeof DEFAULTS;
const DEFAULT_KEYS = Object.keys(DEFAULTS).filter((key): key is DefaultKey => Object.hasOwn(DEFAULTS, key));
// Fiche empaquetée : variantes sans mots de recherche ni SKU, champs par défaut omis.
type PackedVariant = Omit<FilterVariant, 'searchWords' | 'sku' | DefaultKey> & Partial<Pick<FilterVariant, DefaultKey>>;
type PackedProduct = Omit<FilterProduct, 'card' | 'variants'> & { card: Omit<CatalogCard, 'variants'>; variants: PackedVariant[] };
function packProduct(p: FilterProduct): PackedProduct {
  const { variants: _duplicate, firstImageRaw: _raw, description: _text, ...card } = p.card;
  // Seule la vue de survol lit la galerie : garder ses premières candidates, hors
  // photos de finitions (mêmes règles que variantHoverImage).
  const variantImages = new Set(p.card.variants.map(v => imageIdentity(v.image)).filter(Boolean));
  card.images = (card.images || []).filter(url => { const id = imageIdentity(url); return id && !variantImages.has(id); }).slice(0, 3);
  const variants = p.variants.map(({ searchWords: _words, sku: _sku, ...v }): PackedVariant => {
    const packed: PackedVariant = v;
    for (const key of DEFAULT_KEYS) if (JSON.stringify(packed[key]) === JSON.stringify(DEFAULTS[key])) delete packed[key];
    return packed;
  });
  return { ...p, card, variants };
}
const encode = (value: unknown): string => JSON.stringify(value).replaceAll(CDN_PREFIX, CDN_TOKEN);
function packIndex(index: CatalogIndex): { membres: string; parts: string[] } {
  const parts = Array.from({ length: PARTS }, (): PackedProduct[] => []);
  for (const p of index.products) parts[partOf(p.card.id)]?.push(packProduct(p));
  const head = { version: index.version, builtAt: index.builtAt, buildMs: index.buildMs, parts: PARTS, order: index.products.map(p => p.card.id), members: index.members };
  return { membres: encode(head), parts: parts.map((products, part) => encode({ version: index.version, builtAt: index.builtAt, part, products })) };
}
// Contrôle de structure d'une fiche relue du CDN (écrite par packIndex) : carte identifiée, variantes en liste.
function isPackedProduct(value: unknown): value is PackedProduct {
  return isRecord(value) && isRecord(value.card) && typeof value.card.id === 'string' && typeof value.card.brand === 'string'
    && Array.isArray(value.variants) && value.variants.every(isRecord);
}
const isStringList = (value: unknown): value is string[] => Array.isArray(value) && value.every((id) => typeof id === 'string');
const isMembers = (value: unknown): value is Record<string, string[]> => isRecord(value) && Object.values(value).every(isStringList);
function unpackVariant(card: Omit<CatalogCard, 'variants'>, v: PackedVariant): FilterVariant {
  const full = { ...v, compareAtPrice: v.compareAtPrice ?? null, partialFinish: v.partialFinish ?? false, searchFacts: v.searchFacts ?? null, appearance: v.appearance ?? [] };
  return { ...full, searchWords: variantSearchWords(card, full) };
}
function unpackIndex(membres: string, parts: readonly string[]): CatalogIndex {
  const decode = (text: string): unknown => JSON.parse(text.replaceAll(CDN_TOKEN, CDN_PREFIX));
  const head = decode(membres);
  if (!isRecord(head) || head.version !== 1 || !isStringList(head.order) || !isMembers(head.members) || head.parts !== parts.length) throw new Error('Index invalide');
  const byId = new Map<string, FilterProduct>();
  for (const text of parts) {
    const part = decode(text);
    if (!isRecord(part) || part.version !== 1 || !Array.isArray(part.products)) throw new Error('Partie d\'index invalide');
    for (const p of part.products) {
      if (!isPackedProduct(p)) throw new Error('Fiche d\'index invalide');
      const variants = p.variants.map((v) => unpackVariant(p.card, v));
      // Délai recalculé à la lecture (règles du moment, dont l'allongement des fêtes) : jamais celui figé à la construction.
      const lt = leadTimeFor({ vendor: p.card.brand, collections: p.card.collections || [], tags: p.card.tags || [], leadTime: p.card.leadTime || '' });
      const card: CatalogCard = { ...p.card, variants, leadTimeLabel: lt.label, longDelay: lt.onRequest };
      byId.set(card.id, { ...p, card, variants });
    }
  }
  // Parties issues de constructions voisines : une fiche absente attend la suivante.
  return { version: 1, builtAt: Number(head.builtAt), members: head.members, products: head.order.flatMap(id => byId.get(id) ?? []) };
}

export { buildCatalogIndex, mixOrder, scopeProducts, packIndex, unpackIndex, PARTS };
