// Lectures Shopify mises en cache : produits, marques, collections, menu, promotions, recherche prédictive.
// Extrait de server.js (phase 1 du plan d'architecture, octobre 2026) — code déplacé, pas réécrit.
import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR } from '../paths.ts';
import { brandCollectionPage, type CollectionPage } from '../collection-brand.ts';
import { pickNewArrivals, pickSelection, rotateSelection } from '../home-rails.ts';
import homeSelection from '../../data/recommandations-accueil.json' with { type: 'json' };
import { designerPieces, modelPieces, similarPieces, recommendationSearchTerm, sceneSearchQueries, selectProductRecommendations, selectRangeCollections, universeSearchQueries, type RecommendationInput } from '../product-recommendations.ts';
import type { CatalogCard } from '../catalog-filters.ts';
import { promotionVariantCard } from '../promotion-variants.ts';
import { parseSearch } from '../search-intent.ts';
import { shopifyFetch } from '../shopify/client.ts';
import { mapProduct, mapProductRef, type Product, type ProductRef } from '../shopify/product-mapper.ts';
import type { CartPreviewResponse, CollectionNode, Connection, FullProductNode, MenuItemNode, PageInfo, PredictiveProductNode, PredictiveSearch, ProductNode, ProductRefNode, RecommendationsResponse } from '../shopify/types.ts';
import { CART_PREVIEW_MUTATION, COLLECTIONS_QUERY, COLLECTION_PRODUCTS_QUERY, MENU_QUERY, PREDICTIVE_QUERY, PRODUCTS_QUERY, PRODUCT_QUERY, PRODUCT_RECOMMENDATIONS_QUERY, SEARCH_FALLBACK_QUERY, SEARCH_QUERY, VENDORS_QUERY } from '../shopify/queries.ts';
import { tablePage, tableSources } from '../table-collections.ts';
import { getSearchPage } from './search.ts';
import { bucket } from '../cache.ts';
import { errorMessage, isRecord } from '../guards.ts';
import { HOME_STORIES_PROMOTION, homeStoriesPromotionActive, isOwnVendor } from '../config.ts';
import { nav, navigationReady } from '../render/navigation.ts';
import { getCatalogIndex } from './catalog-scope.ts';
import { designerPageFor } from '../filter-scopes.ts';

// Page de fiches lue dans Shopify (liste, recherche, collection).
type ProductsPage = { items: Product[]; pageInfo: PageInfo };
type CollectionHeader = { handle: string; title: string; description: string; image: string | null };
type CollectionChunk = CollectionPage & { collection: CollectionHeader; pageInfo: PageInfo; edges: { cursor?: string; product: Product }[] };
type CollectionProducts = { collection: CollectionPage['collection']; items: Product[]; pageInfo: PageInfo };
export type ActiveBrand = { name: string; slug: string; href: string; productCount: number };
type HomeRails = { nouveautes: Product[]; selection: Product[] };
// Fiche complète : la fiche et ses rubriques de ventes associées.
type RecommendationCard = ReturnType<typeof selectProductRecommendations<RecoCandidate>>['related'][number];
export type FullProduct = Product & {
  complementary: RecommendationCard[]; sameRange: RecommendationCard[]; related: RecommendationCard[];
  byDesigner: ReturnType<typeof designerPieces>;
};
type RefCandidate = ProductRef & { recommendationCollectionIds?: string[] };
type IndexCandidate = ReturnType<typeof similarPieces<CatalogCard>>[number];
type RecoCandidate = RefCandidate | IndexCandidate;
type MenuItem = { title: string; url: string | null | undefined; items: MenuItem[] };
export type Menu = { ok: true; items: MenuItem[] };
type NavEntry = { kind?: string; parent?: string; label?: string };
type Predictive = { products: ReturnType<typeof mapPredictiveProduct>[]; brands: { name: string; slug: string; href: string }[]; categories: { handle: string; name?: string | null; href?: string }[] };
export type Collection = ReturnType<typeof mapCollection>;

const homeRailsCache = bucket<HomeRails>('home-rails-v2:');
const productsCache = bucket<Product[]>('products');
const searchCache = bucket<ProductsPage>('search:');
const productsPageCache = bucket<ProductsPage>('products:page:');
const activeBrandsCache = bucket<ActiveBrand[]>('brands:active');
const collectionsCache = bucket<Collection[]>('collections');
const predictiveCache = bucket<Predictive>('predictive:');
const menuCache = bucket<Menu>('menu');
const chunkCache = bucket<CollectionChunk | null>('collection:');
const tableScopeCache = bucket<CollectionProducts | null>('table-scope-v1:');
const productCache = bucket<FullProduct | null>('product:');
const promosCache = bucket<Record<string, string>>('promos');

// Mêmes produits pour le rendu serveur et /api/home-rails (le navigateur ne change rien).
async function getHomeRails(): Promise<HomeRails> {
  const day = Math.floor(Date.now() / 86_400_000);
  return homeRailsCache.cached(String(day), async () => {
    const [arrivals, chosen] = await Promise.all([
      (async () => {
        // Toute la collection (≈ 230 produits, lots de 100) : un import massif d'une marque
        // ne doit pas masquer les autres nouveautés plus anciennes de quelques jours.
        const all: Product[] = [];
        let after: string | null = null;
        for (let i = 0; i < 5; i++) {
          const page = await getCollectionProducts('nouveautes', 100, after);
          all.push(...(page?.items || []));
          if (!page?.pageInfo?.hasNextPage) break;
          after = page.pageInfo.endCursor ?? null;
        }
        return { items: all };
      })().catch(() => null),
      // Recommandations du jour : toute la liste dans l'ordre du jour, les 4 premières fiches montrables gagnent.
      Promise.allSettled(rotateSelection(homeSelection.handles, day).map(getProductByHandle))
        .then(results => results.flatMap(r => (r.status === 'fulfilled' && r.value ? [r.value] : []))),
    ]);
    const nouveautes = pickNewArrivals(arrivals?.items || []);
    return { nouveautes, selection: pickSelection(chosen, nouveautes) };
  });
}
// Liste plate (≤ 250 produits) : mode historique de /api/products et sonde des promotions (getPromos).
// Le mode paginé vit dans getProductsPage.
async function getProducts(): Promise<Product[]> {
  return productsCache.cached('', async () => {
    const data = await shopifyFetch<{ products: Connection<ProductNode> }>(PRODUCTS_QUERY, { first: 250, after: null, query: null });
    return data.products.edges.map(({ node }) => mapProduct(node));
  });
}
// Paginated catalog used by the PLP. Cached per (first, after, tags)
// so each "Voir plus" click is sub-5ms after the first warm-up.
// `tags` (comma-separated) becomes a Shopify GraphQL query string
// `tag:foo OR tag:bar OR ...` — used by /produits.html?designer=<slug>
// to filter on a list of historical tag variants.
// Filtres catégorie : data/category-filters.json (source unique, voir sa _note) ; `cats` = OR des clauses.
function readCategoryFilters(): Record<string, string> {
  const doc: unknown = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'category-filters.json'), 'utf8'));
  const filters = isRecord(doc) ? doc.filters : null;
  if (!isRecord(filters)) throw new Error('data/category-filters.json : champ « filters » absent');
  return Object.fromEntries(Object.entries(filters).flatMap(([handle, clause]) => (typeof clause === 'string' ? [[handle, clause]] : [])));
}
const CATEGORY_FILTERS = readCategoryFilters();
const listOf = (value: unknown): string[] => Array.isArray(value)
  ? value.map(String)
  : (value ? String(value).split(',').map((s) => s.trim()).filter(Boolean) : []);
async function getProductsPage(first: unknown, after: string | null | undefined, tags: unknown, cats: unknown, brand: unknown, q: unknown): Promise<ProductsPage | CollectionPage | null> {
  const f   = Math.max(1, Math.min(100, parseInt(String(first)) || 50));
  const a   = after || null;
  const tagList = listOf(tags);
  const catList = listOf(cats);
  // Map category handles → their hardcoded clause; drop unknown handles.
  const catClauses = catList.flatMap((h) => CATEGORY_FILTERS[h] || []);
  const sortedTags = [...tagList].sort();
  const sortedCats = catList.filter((h) => CATEGORY_FILTERS[h]).sort();
  const tagQuery = tagList.length ? tagList.map((t) => `tag:${t}`).join(' OR ') : '';
  const catQuery = catClauses.length ? catClauses.join(' OR ') : '';
  // Filtre MARQUE : slug (?brand=<slug>) → vendor exact via getActiveBrands (déjà en cache)
  // → clause vendor:"…". Rend la page marque rapide (le serveur ne renvoie QUE la marque).
  const brandSlug = brand ? String(brand).trim() : '';
  let vendorClause = '';
  if (brandSlug) {
    const match = (await getActiveBrands()).find((b) => b.slug === brandSlug);
    if (!match) return { items: [], pageInfo: { hasNextPage: false, endCursor: null } };
    vendorClause = `vendor:"${match.name.replace(/["\\]/g, '')}"`;
  }
  // tags (designer), cats (catalog panel) et vendor (marque) — indépendants ;
  // s'ils coexistent, on les intersecte (AND).
  const parts: string[] = [];
  if (tagQuery)     parts.push(`(${tagQuery})`);
  if (catQuery)     parts.push(`(${catQuery})`);
  if (vendorClause) parts.push(vendorClause);
  // ── RECHERCHE (native Shopify `search`, plein-texte, tolérante aux fautes) ──
  // Remplace l'ancien moteur maison (tokenizer/re-rank/fenêtre) : la recherche
  // native gère préfixes courts, fautes de frappe et pertinence. `after` = curseur
  // Shopify opaque (repassé par le front en ?cursor=). Cache par (terme, curseur,
  // taille de page) — chaque chunk du walk front est mémorisé séparément.
  const term = q ? String(q).replace(/["\\]/g, ' ').trim().slice(0, 120) : '';
  if (term) {
    if (brandSlug) {
      return brandCollectionPage({ handle: '', first: f, after: a, brand: brandSlug, tag: term }, async (size, cursor) => {
        const page = await getProductsPage(size, cursor, tags, cats, null, term);
        return page && { collection: {}, ...page };
      });
    }
    return searchCache.cached(`${term.toLowerCase()}:${a || 'first'}:${f}`, async () => {
      const data = await shopifyFetch<{ search: Connection<ProductNode> }>(SEARCH_QUERY, { q: term, first: f, after: a });
      let items = (data.search.edges || []).map(({ node }) => mapProduct(node));
      let pageInfo: PageInfo = data.search.pageInfo;
      // 1re page vide ? → filet predictive (cf. SEARCH_FALLBACK_QUERY) : on récupère
      // par ID exact les produits que l'overlay a su matcher (faute que `search`
      // ne corrige pas, ex. « fermbo »). Predictive n'est pas paginable → 1 page.
      if (!a && items.length === 0) {
        const ps = (await shopifyFetch<{ predictiveSearch: PredictiveSearch }>(PREDICTIVE_QUERY, { q: term })).predictiveSearch;
        const ids = [...new Set((ps.products || []).flatMap((p) => p.id || []))];
        if (ids.length) {
          const fb = await shopifyFetch<{ nodes?: (ProductNode | null)[] | null }>(SEARCH_FALLBACK_QUERY, { ids });
          items = (fb.nodes || []).flatMap((node) => (node ? [mapProduct(node)] : []));
          pageInfo = { hasNextPage: false, endCursor: null };
        }
      }
      return { items, pageInfo };
    });
  }

  // ── CATALOGUE (best-selling, curseur Shopify) ─────────────────────────────
  const query = parts.length ? parts.join(' AND ') : null;
  const key = `products:page:${f}:${a || 'first'}`
            + (sortedTags.length ? ':tags-' + sortedTags.join(',') : '')
            + (sortedCats.length ? ':cats-' + sortedCats.join(',') : '')
            + (vendorClause ? ':brand-' + brandSlug : '');
  return productsPageCache.cached(key.slice('products:page:'.length), async () => {
    const data  = await shopifyFetch<{ products: Connection<ProductNode> }>(PRODUCTS_QUERY, { first: f, after: a, query, sortKey: 'BEST_SELLING' });
    const items = data.products.edges.map(({ node }) => mapProduct(node));
    return { items, pageInfo: data.products.pageInfo };
  });
}
// ─── MARQUES DYNAMIQUES ────────────────────────────────
// Liste dérivée du vendor de TOUS les produits publiés (le Storefront ne renvoie
// que les produits publiés online). Requête LÉGÈRE (vendor seul) → contourne le
// plafond 250 de getProducts(). Une marque apparaît dès qu'elle a des produits
// publiés, disparaît sinon. Cache 30 min (le walk = ~24 requêtes légères).


async function getActiveBrands(): Promise<ActiveBrand[]> {
  return activeBrandsCache.cached('', async () => {
    const counts = new Map<string, number>();
    let after: string | null = null;
    for (let guard = 0; guard < 80; guard++) {          // borne dure (80×250 = 20000 produits max)
      const data: { products?: Connection<{ vendor?: string | null }> | null } | null = await shopifyFetch(VENDORS_QUERY, { first: 250, after });
      for (const { node } of (data?.products?.edges || [])) {
        const v = (node.vendor || '').trim();
        if (v && !isOwnVendor(v)) counts.set(v, (counts.get(v) || 0) + 1);   // jamais « Mikado Deco » (carte cadeau)
      }
      if (!data?.products?.pageInfo?.hasNextPage) break;
      after = data.products.pageInfo.endCursor ?? null;
    }
    await navigationReady;
    return [...counts.entries()]
      .map(([name, productCount]) => ({
        name,
        slug: nav.navigation.navigationSlug(name),
        href: nav.navigation.brandHref(name, nav.navigationRules),
        productCount,
      }))
      .sort((a, b) => a.name.localeCompare(b.name, 'fr', { sensitivity: 'base' }));
  }, 1_800_000);   // TTL 30 min — les marques changent rarement
}
// ─── COLLECTIONS SHOPIFY (gammes : Palissade, Bistro, Luxembourg…) ─────────
function mapCollection(node: CollectionNode, index: number) {
  const meta: Record<string, string> = {};
  (node.metafields || []).filter(Boolean).forEach(m => { if (m) meta[m.key] = m.value; });
  const slug = (node.id.split('/').pop() ?? '').toLowerCase();
  return {
    id:          node.id,
    handle:      node.handle || '',
    slug,
    key:         node.title,
    name:        node.title,
    country:     meta.country   || '',
    city:        meta.city      || '',
    founded:     meta.founded   ? parseInt(meta.founded) : null,
    tagline:     meta.tagline   || '',
    description: node.description?.trim() || '',
    seo:         node.seo,
    updatedAt:   node.updatedAt || null,
    hasProducts: node.products ? node.products.edges.length > 0 : null,
    website:     meta.website   || '',
    image:       node.image?.url || null,
    color:       meta.color     || '#d4c5b0',
    featured:    meta.featured  === 'true',
    order:       index,
  };
}
async function getCollections(): Promise<Collection[]> {
  return collectionsCache.cached('', async () => {
    const edges: Connection<CollectionNode>['edges'] = [], seen = new Set<string>();
    let after: string | null = null;
    do {
      const data: { collections: Connection<CollectionNode> } = await shopifyFetch(COLLECTIONS_QUERY, { first: 250, after });
      edges.push(...data.collections.edges);
      if (!data.collections.pageInfo?.hasNextPage) break;
      after = data.collections.pageInfo.endCursor ?? null;
      if (!after || seen.has(after)) throw new Error('Curseur collections Shopify invalide');
      seen.add(after);
    } while (true);
    return edges
      .map(({ node }, i) => mapCollection(node, i))
      // Exclude Shopify's built-in "All" / "Home page" collections
      .filter(c => !['all', 'frontpage'].includes(c.handle));
  });
}
// ─── SHOPIFY: PREDICTIVE SEARCH (overlay instantané, dès la 1re lettre) ──
// searchableFields laissé PAR DÉFAUT (TITLE, PRODUCT_TYPE, VARIANT_TITLE,
// VENDOR) — ne pas le passer explicitement (sinon on écrase le set par défaut →
// vendor/product_type cassent). Pas de `types` sur products/collections (aucune
// suggestion « QUERY » côté store). Produits + collections en 1 appel.


// Les nœuds predictiveSearch.products n'ont PAS la forme de PRODUCTS_QUERY (pas
// de variants/metafields) → mapper léger dédié (ne PAS réutiliser mapProduct).
// price = priceMin = priceMax → priceLabel() n'affiche jamais « À partir de ».
function mapPredictiveProduct(n: PredictiveProductNode) {
  const amt = parseFloat(n.priceRange?.minVariantPrice?.amount || '0');
  return {
    handle: n.handle || '', name: n.title || '', brand: n.vendor || '',
    productType: (n.productType || '').toLowerCase(),
    image: n.featuredImage?.url || '',
    price: amt, priceMin: amt, priceMax: amt, compareAt: null,
  };
}
async function getPredictive(q: unknown) {
  // Les débuts de mots et les noms seuls gardent l'autocomplétion native légère.
  // Dès qu'une demande comporte des critères, toute la sélection est vérifiée.
  if (typeof q === 'string' && q.trim().length >= 2 && parseSearch(q).criteria.some(c=>!['text','brand'].includes(c.kind))) {
    const {items,...data}=await getSearchPage({q});
    return {...data,products:items.slice(0,8),brands:[],categories:[],resultsUrl:data.resultsUrl+'#grille'};
  }
  const term = String(q || '').replace(/["\\]/g, ' ').trim().slice(0, 80);
  if (!term) return { products: [], brands: [], categories: [] };
  return predictiveCache.cached(term.toLowerCase(), async () => {
    const ps = (await shopifyFetch<{ predictiveSearch: PredictiveSearch }>(PREDICTIVE_QUERY, { q: term })).predictiveSearch;
    // Une collection est une MARQUE si son handle/titre matche un vendor actif.
    // On renvoie alors l'objet MARQUE canonique {name, slug, href} de getActiveBrands
    // (pas le handle brut : le store publie p.ex. 2 collections « Fermob »
    // fermob + fermob-1) + on DÉDUPLIQUE par slug → une seule chip par marque.
    const brandsRef = await getActiveBrands();                 // [{name, slug, href, productCount}]
    const bySlug = new Map(brandsRef.map((b) => [b.slug, b]));
    const byName = new Map(brandsRef.map((b) => [b.name.toLowerCase(), b]));
    const seen = new Set<string>();
    const brands: Predictive['brands'] = [], categories: Predictive['categories'] = [];
    for (const c of (ps.collections || [])) {
      const b = bySlug.get(c.handle) || byName.get((c.title || '').toLowerCase());
      if (b) { if (!seen.has(b.slug)) { seen.add(b.slug); brands.push({ name: b.name, slug: b.slug, href: b.href }); } }
      else   { const href = designerPageFor(c.handle); categories.push({ handle: c.handle, name: c.title, ...(href ? { href } : {}) }); }   // créateur : sa page fait foi
    }
    return { products: (ps.products || []).map(mapPredictiveProduct), brands, categories };
  }, 120_000);   // TTL court (2 min)
}
// ─── SHOPIFY: MAIN MENU QUERY ──────────────────────────
// Drives the site nav top-level + the Mobilier mega menu sub-items
// + the Marques dropdown. Handle "main-menu" is the default Shopify
// "Menu principal" (Online Store → Navigation). Cyril edits libellés
// / ordre / sub-items from the Shopify admin; the site picks it up
// at the next /api/menu cache refresh (5 min TTL).


// Shopify returns absolute URLs on the *primary* domain
// (shop.mikadodeco.be/...). Rewrite to bare paths so the front
// uses them directly and the JSON works on any environment.
function rewriteMenuUrl(url: string | null | undefined): string | null | undefined {
  if (!url) return url;
  try {
    const u = new URL(url);
    return u.pathname + u.search + u.hash;
  } catch { return url; }
}
function mapMenuItems(items: MenuItemNode[] | null | undefined): MenuItem[] {
  if (!Array.isArray(items)) return [];
  return items.map((it) => ({
    title: it.title || '',
    url:   rewriteMenuUrl(it.url),
    items: mapMenuItems(it.items),
  }));
}
// Le menu Shopify reste la source de l'ordre ; le registre du site ajoute à chaque
// famille les sous-catégories qui n'y figurent pas encore (ex. Poufs sous Assises).
function completeMenu(items: MenuItem[], nav: { collections: Record<string, NavEntry | undefined> }): MenuItem[] {
  const handleOf = (url: unknown): string | undefined => String(url || '').match(/^\/collections\/([a-z0-9-]+)$/)?.[1];
  return items.map(item => {
    const family = handleOf(item.url);
    const children = item.items || [];
    const present = new Set(children.map(child => handleOf(child.url)));
    const missing = family && nav.collections[family]?.kind === 'family'
      ? Object.entries(nav.collections).flatMap(([handle, entry]): MenuItem[] => entry?.kind === 'subcategory' && entry.parent === family && !present.has(handle)
        ? [{ title: entry.label ?? '', url: '/collections/' + handle, items: [] }] : [])
      : [];
    return { ...item, items: completeMenu([...children, ...missing], nav) };
  });
}
async function getMenu(): Promise<Menu> {
  return menuCache.cached('', async () => {
    const data = await shopifyFetch<{ menu?: { items?: MenuItemNode[] | null } | null } | null>(MENU_QUERY);
    await navigationReady;
    const items = completeMenu(mapMenuItems(data?.menu?.items || []), nav.navigationRules);
    return { ok: true, items };
  });
}
// ─── PRODUITS D'UNE COLLECTION (/collections/<handle>) : filtrés côté Shopify, par handle ─────
async function getCollectionChunk(handle: string, first: unknown, after?: string | null, tag?: string | null): Promise<CollectionChunk | null> {
  const f   = Math.max(1, Math.min(100, parseInt(String(first)) || 50));
  const a   = after || null;
  const t   = (tag || '').trim() || null;
  return chunkCache.cached(`${handle}:${t ? `tag-${t}:` : ''}${f}:${a || 'first'}`, async () => {
    // Shopify's ProductFilter list — empty = no filter, [{ tag }] =
    // server-side tag filtering. Caching by tag prevents the V2 issue
    // where "Voir plus" on a tag had to scroll past unrelated products.
    const filters = t ? [{ tag: t }] : [];
    const data = await shopifyFetch<{ collection?: { title?: string | null; description?: string | null; image?: { url?: string | null } | null; products: Connection<ProductNode> } | null }>(COLLECTION_PRODUCTS_QUERY, { handle, first: f, after: a, filters });
    const c = data.collection;
    if (!c) return null;
    const items = c.products.edges.map(({ node }) => mapProduct(node));
    return {
      collection: {
        handle,
        title:       c.title || '',
        description: c.description || '',
        image:       c.image?.url || null,
      },
      items,
      edges: c.products.edges.flatMap((edge, index) => { const product = items[index]; return product ? [{ cursor: edge.cursor, product }] : []; }),
      pageInfo: c.products.pageInfo,
    };
  });
}
async function getCollectionProducts(handle: string, first?: unknown, after?: string | null, tag?: string | null): Promise<CollectionProducts | null> {
  if (tableSources(handle)) {
    const limit = Math.max(1, Math.min(100, parseInt(String(first)) || 50));
    return tableScopeCache.cached(`${handle}:${limit}:${after || ''}:${tag || ''}`, () =>
      tablePage({ handle, first: limit, after }, (source, size, cursor) => getCollectionChunk(source, size, cursor, tag)));
  }
  const chunk = await getCollectionChunk(handle, first, after, tag);
  if (!chunk) return null;
  const { edges: _edges, ...payload } = chunk;
  return payload;
}
// ─── UNE FICHE PAR HANDLE (fiche produit) ─────────────────
async function getProductByHandle(handle: unknown): Promise<FullProduct | null> {
  const h = String(handle || '').trim();
  if (!h) return null;
  return productCache.cached(h, async () => {
    const data = await shopifyFetch<{ product?: FullProductNode | null }>(PRODUCT_QUERY, { handle: h });
    const node = data.product;
    if (!node) return null;
    const product = mapProduct(node, { full: true });
    const toCards = (nodes: readonly (ProductRefNode | null)[] | null | undefined): RefCandidate[] => (nodes || []).flatMap(n => mapProductRef(n) ?? []);
    const curatedComplementary = toCards(node.complementary?.references?.nodes);
    const curatedRelated = toCards(node.related?.references?.nodes);
    const recommendationProduct = {
      ...product,
      collectionRefs: (node.collections?.edges || []).flatMap(edge => edge?.node ?? []),
    };
    let candidates: RecommendationInput<RecoCandidate> = {};
    try {
      const ranges = selectRangeCollections(recommendationProduct);
      const sceneQueries = sceneSearchQueries(recommendationProduct);
      const universeQueries = universeSearchQueries(recommendationProduct);
      const recos = await shopifyFetch<RecommendationsResponse>(PRODUCT_RECOMMENDATIONS_QUERY, {
        id: node.id,
        query: recommendationSearchTerm(recommendationProduct) || '__mikado_aucune_gamme__',
        collectionIds: ranges.map(collection => collection.id),
        sameTypeQuery: universeQueries.sameType,
        sameUniverseQuery: universeQueries.sameUniverse,
        ...sceneQueries,
      });
      candidates = {
        automaticComplementary: toCards(recos.complementary),
        automaticRelated: toCards(recos.related),
        range: (recos.rangeCollections || []).flatMap(collection =>
          toCards(collection?.products?.nodes).map(card => ({
            ...card,
            recommendationCollectionIds: collection?.id ? [collection.id] : [],
          }))),
        searched: toCards(recos.search?.nodes),
        universe: toCards([...(recos.sameType?.nodes || []), ...(recos.sameUniverse?.nodes || [])]),
        scene: {
          seating: toCards(recos.sceneSeating?.nodes),
          dishware: toCards(recos.sceneDishware?.nodes),
          drinkware: toCards(recos.sceneDrinkware?.nodes),
          textiles: toCards(recos.sceneTextiles?.nodes),
          lighting: toCards(recos.sceneLighting?.nodes),
        },
      };
    } catch (error) {
      // La fiche et les choix manuels restent disponibles si le moteur de repli
      // Shopify est momentanément indisponible ou non pris en charge.
      console.warn('[product-recommendations]', h, errorMessage(error));
    }
    // Index du catalogue déjà en mémoire (aucun appel Shopify de plus) : alternatives proches
    // pour « Vous aimerez aussi » et « Autres créations de … ». Sans index, le repli Shopify suffit.
    let indexCards: CatalogCard[] | null = null;
    try {
      indexCards = (await getCatalogIndex()).products.map(p => p.card);
    } catch (error) {
      if (!/Index en préparation/.test(errorMessage(error))) console.warn('[product-recommendations] index', h, errorMessage(error));
    }
    const similar = indexCards ? similarPieces(recommendationProduct, indexCards) : [];
    const { complementary, sameRange, related } = selectProductRecommendations<RecoCandidate>({
      product: recommendationProduct,
      curatedComplementary,
      curatedRelated,
      ...candidates,
      universe: [...similar, ...(candidates.universe || [])],
      searched: [...(candidates.searched || []), ...(indexCards ? modelPieces(recommendationProduct, indexCards) : [])],
    });
    // « Autres créations de … »
    let byDesigner: FullProduct['byDesigner'] = [];
    if (product.designer && indexCards) {
      const shown = new Set([...complementary, ...sameRange, ...related].map(card => card.id));
      byDesigner = designerPieces(product, indexCards, shown);
    }
    return { ...product, complementary, sameRange, related, byDesigner };
  });
}
// Page « Promotions » vivante : fusionne la collection Shopify « promotions »
// (curation manuelle, prioritaire) avec les produits portant une remise
// automatique ACTIVE (sonde getPromos). Chaque produit est estampillé du handle
// « promotions » (le PLP re-filtre par p.collections côté client). Pagination :
// la fusion ne concerne que la 1re page (les offres actives sont peu nombreuses).
async function getPromotionsProducts(first: unknown, after?: string | null): Promise<CollectionProducts | null> {
  const base = await getCollectionProducts('promotions', first, after);
  const stamp = (p: Product): Product => ({ ...promotionVariantCard(p), collections: [...new Set([...(p.collections || []), 'promotions'])] });
  if (after) return base && { ...base, items: base.items.map(stamp) };
  let promoItems: Product[] = [];
  let campaignItems: Product[] = [];
  try {
    // Sonde bornée : à froid elle peut prendre ~10 s (un panier-test par
    // variante) — on sert la page vite et on la laisse finir en arrière-plan.
    const promosBounded = Promise.race([getPromos(), new Promise<null>((r) => setTimeout(r, 2500, null))]);
    const [promos, products] = await Promise.all([promosBounded, getProducts()]);
    if (promos) promoItems = products.filter((p) => p.variantId && promos[p.variantId]);
    else console.warn('[promotions-page] sonde froide — page servie sans fusion (cache en chauffe)');
  } catch (e) { console.warn('[promotions-page]', errorMessage(e)); }
  const homeStories = homeStoriesPromotionActive() ? HOME_STORIES_PROMOTION : null;
  if (homeStories) {
    try {
      campaignItems = (await getCollectionProducts(homeStories.handle, 100))?.items || [];
    } catch (e) { console.warn('[promotions-page] Home Stories:', errorMessage(e)); }
  }
  const items = (base?.items || []).map(stamp);
  const seen = new Set(items.map((p) => p.id));
  for (const p of [...promoItems, ...campaignItems]) if (!seen.has(p.id)) { seen.add(p.id); items.push(stamp(p)); }
  return {
    collection: base?.collection || { handle: 'promotions', title: 'Promotions', description: '', image: null },
    items,
    pageInfo: base && base.items.length ? base.pageInfo : { hasNextPage: false, endCursor: null },
  };
}
const collectionProductsFor = (handle: string, first: unknown, after?: string | null, tag?: string | null, brand?: unknown) => {
  const fetchPage = (size: unknown, cursor?: string | null, source = handle): Promise<CollectionProducts | null> => source === 'promotions'
    ? getPromotionsProducts(size, cursor) : getCollectionProducts(source, size, cursor, tag);
  const slug = typeof brand === 'string' ? brand.trim().toLowerCase() : '';
  return slug ? brandCollectionPage({ handle, first, after, brand: slug, tag: tag || '' }, fetchPage) : fetchPage(first, after);
};
// ─── PROMO DISCOVERY ────────────────────────────────────
// Probes each variant with a "test cart" of qty=100 to surface any Shopify
// automatic discount that applies. Used by /api/promos to drive the red
// promo badge on product cards and on the PDP.
async function fetchPromoForVariant(variantId: string): Promise<string | null> {
  try {
    const data = await shopifyFetch<CartPreviewResponse>(CART_PREVIEW_MUTATION, {
      lines: [{ merchandiseId: variantId, quantity: 100 }],
    });
    const cart = data.cartCreate?.cart;
    if (!cart) return null;
    const titleOf = (d: { title?: string | null; code?: string | null }) => d.title || d.code;
    const cartLevel = (cart.discountAllocations || []).map(titleOf);
    const lineLevel = (cart.lines?.edges || []).flatMap((e) =>
      (e.node.discountAllocations || []).map(titleOf)
    );
    return [...cartLevel, ...lineLevel].find(Boolean) || null;
  } catch (e) {
    console.warn('[promo] probe failed for', variantId, errorMessage(e));
    return null;
  }
}
// Sonde parallèle à concurrence bornée. 4 requêtes en vol (12 jusqu'au 13 octobre 2026) : la sonde
// crée ~350 paniers Shopify d'un coup et consommait le budget de débit du Storefront, ce qui faisait
// échouer en « Throttled » les aperçus de panier des visiteurs (alerte Vercel du 12 octobre). Résultat
// gardé 30 min (les promotions changent rarement ; /api/revalidate vide le cache).
const PROMOS_TTL = 30 * 60_000;
async function getPromos(): Promise<Record<string, string>> {
  return promosCache.cached('', async () => {
    const products = await getProducts();
    // La sonde couvre le top ~250 (getProducts) — un produit remisé hors de ce
    // cap n'aurait JAMAIS de badge (constaté 02/09 : les −10 % Junior/Classic/
    // Amoebe/Visiona). On sonde donc AUSSI la collection « promotions »
    // (curation par tag neutre offre-en-cours) : y taguer un produit lui donne
    // badge + place dans l'onglet, même hors meilleures ventes.
    let curated: Product[] = [];
    try { curated = ((await getCollectionProducts('promotions', 100)) || {}).items || []; }
    catch (e) { /* collection absente → sonde standard seule */ }
    let campaign: Product[] = [];
    const homeStories = homeStoriesPromotionActive() ? HOME_STORIES_PROMOTION : null;
    if (homeStories) {
      try { campaign = (await getCollectionProducts(homeStories.handle, 100))?.items || []; }
      catch (e) { /* campagne indisponible → sonde standard seule */ }
    }
    const variantIds = [...new Set([...products, ...curated, ...campaign].flatMap((p) => p.variantId || []))];
    const map: Record<string, string> = {};
    let i = 0;
    const concurrency = 4;
    async function worker() {
      while (i < variantIds.length) {
        const vid = variantIds[i++];
        if (!vid) break;
        const title = await fetchPromoForVariant(vid);
        if (title) map[vid] = title;
      }
    }
    await Promise.all(Array(Math.min(concurrency, variantIds.length)).fill(0).map(worker));
    return map;
  }, PROMOS_TTL);
}

export { activeBrandsCache, menuCache, promosCache };
export { collectionProductsFor, fetchPromoForVariant, getActiveBrands, getCollectionProducts, getCollections, getHomeRails, getMenu, getPredictive, getProductByHandle, getProducts, getProductsPage, getPromos };
