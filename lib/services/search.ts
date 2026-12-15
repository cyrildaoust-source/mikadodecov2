import { parseSearch, type ParsedSearch } from '../search-intent.ts';
import { searchQuery, scopedSearchQuery, readSearchCatalog, searchCatalog, searchURL, prepareSearchProduct, type SearchInput, type SearchProduct } from '../search-catalog.ts';
import type { CatalogPage, CatalogNode } from '../chair-catalog.ts';
import type { CatalogIndex } from '../catalog-index.ts';
import type { FilterProduct } from '../catalog-filters.ts';
import type { PageInfo } from '../shopify/types.ts';
import { VARIANT_QUERY as CHAIR_VARIANT_QUERY } from '../chair-catalog.ts';
import { PRODUCT_CARD_FIELDS } from '../shopify/queries.ts';
import { shopifyFetch } from '../shopify/client.ts';
import { mapProduct, shopifyResize, CARD_IMAGE_WIDTH } from '../shopify/product-mapper.ts';
import { getCatalogIndex } from './catalog-scope.ts';
import { errorMessage } from '../guards.ts';

// Périmètre d'une recherche Shopify : la phrase entière, ou la requête de catégorie et de marque.
type SearchScope = { core: string; scopeQuery: string | null; maxHits?: number };
type Hit = { id: string; description?: string | null };
type HitPage = { nodes?: (Hit | null)[] | null; pageInfo?: PageInfo | null };
type SearchPage = ReturnType<typeof searchCatalog>;

const GLOBAL_SEARCH_QUERY = searchQuery(PRODUCT_CARD_FIELDS);
const SCOPED_SEARCH_QUERY = scopedSearchQuery(PRODUCT_CARD_FIELDS);
const searchIndexes = new Map<string, { products: SearchProduct[]; expires: number }>(), searchLoading = new Map<string, Promise<SearchProduct[]>>();
let searchEpoch = 0;
// Recherche rapide (31 octobre 2026 : 5 à 19 s par recherche) : Shopify ne renvoie que les fiches pertinentes
// (identifiant et description, dans son ordre), les variantes viennent de l'index commun du catalogue déjà en
// mémoire. Sans index (construction en cours), lecture complète d'origine ci-dessous.
const SEARCH_IDS_QUERY = `query SearchIds($q: String!, $after: String) { search(query: $q, first: 250, after: $after, types: [PRODUCT], prefix: LAST, unavailableProducts: HIDE) { nodes { ... on Product { id description } } pageInfo { hasNextPage endCursor } } }`;
const SCOPED_IDS_QUERY = `query ScopedSearchIds($q: String!, $after: String) { search: products(query: $q, first: 250, after: $after, sortKey: BEST_SELLING) { nodes { id description } pageInfo { hasNextPage endCursor } } }`;
const preparedByIndex = new WeakMap<CatalogIndex, { products: Map<string, FilterProduct>; prepared: Map<string, SearchProduct> }>();
async function searchHits(intent: SearchScope, core: string): Promise<Hit[]> {
  const hits: Hit[] = [], cursors = new Set<string | null>(), limit = intent.maxHits || Infinity;
  let after: string | null = null;
  do {
    if (cursors.has(after) || cursors.size >= 40) throw new Error('Search cursor did not advance');
    cursors.add(after);
    const page: HitPage | null | undefined = (await shopifyFetch<{ search?: HitPage | null }>(intent.scopeQuery ? SCOPED_IDS_QUERY : SEARCH_IDS_QUERY, { q: core, after })).search;
    if (!page?.nodes || !page.pageInfo) throw new Error('Search unavailable');
    hits.push(...page.nodes.filter((n): n is Hit => Boolean(n?.id)));
    after = page.pageInfo.hasNextPage && hits.length < limit ? page.pageInfo.endCursor ?? null : null;
  } while (after);
  return hits;
}
async function indexedSearch(intent: SearchScope, core: string): Promise<SearchProduct[]> {
  const [index, hits] = await Promise.all([getCatalogIndex(), searchHits(intent, core)]);
  return joinIndexHits(index, hits);
}
// Fiches de l'index dans l'ordre de Shopify, préparées une fois par construction de l'index (copies : l'index
// commun des listes n'est jamais modifié).
function joinIndexHits(index: CatalogIndex, hits: readonly Hit[]): SearchProduct[] {
  let byId = preparedByIndex.get(index);
  if (!byId) preparedByIndex.set(index, byId = { products: new Map(index.products.map(p => [p.card.id, p])), prepared: new Map() });
  return hits.flatMap(({ id, description }) => {
    if (!byId.prepared.has(id)) {
      const product = byId.products.get(id);
      if (!product) return [];   // fiche publiée depuis la dernière construction de l'index (≤ 20 min)
      const copy = structuredClone(product);
      copy.card.description = description || '';
      byId.prepared.set(id, prepareSearchProduct(copy));
    }
    return byId.prepared.get(id) ?? [];
  });
}
async function getSearchIndex(intent: SearchScope): Promise<SearchProduct[]> {
  const core=intent.scopeQuery||intent.core;
  const key=(intent.scopeQuery?'scope:':intent.maxHits?'phrase:':'text:')+core.toLowerCase(), previous=searchIndexes.get(key);
  if(previous&&previous.expires>Date.now())return previous.products;
  const loading=searchLoading.get(key);
  if(loading)return loading;
  const epoch=searchEpoch;
  const pending=indexedSearch(intent,core).catch(error=>{
    if(!/Index en préparation/.test(errorMessage(error)))console.warn('[search] index',errorMessage(error));
    return readSearchCatalog(
    async after=>(await shopifyFetch<{ search: CatalogPage['products'] }>(intent.scopeQuery?SCOPED_SEARCH_QUERY:GLOBAL_SEARCH_QUERY,{q:core,after})).search,
    (node: CatalogNode)=>{const card=mapProduct(node);card.variants.forEach(v=>{v.image=shopifyResize(v.image,CARD_IMAGE_WIDTH);});return card;},
    async(handle,after)=>(await shopifyFetch<{ product?: { variants: CatalogNode['variants'] } | null }>(CHAIR_VARIANT_QUERY,{handle,after})).product?.variants,
  );}).then(products=>{
    if(epoch===searchEpoch) {
      // Borné : les anciennes recherches ne s'accumulent pas dans la fonction.
      searchIndexes.delete(key);for(const old of searchIndexes.keys()){if(searchIndexes.size<12)break;searchIndexes.delete(old);}
      searchIndexes.set(key,{products,expires:Date.now()+300000});
    }
    return products;
  }).finally(()=>{if(searchLoading.get(key)===pending)searchLoading.delete(key);});
  searchLoading.set(key,pending);return pending;
}
async function getSearchPage(input: SearchInput) {
  const intent=parseSearch(input.q,input.omit);
  // Un seul mot de matière ou de couleur (« verre », « noir », « cuir ») : les fiches qui le portent, avec le
  // critère quand il trouve quelque chose, sans lui sinon (jamais plus « 0 modèle, précisez »).
  const wordOnly=intent.needsCategory&&!intent.issues.length&&!intent.omitted.length;
  const [{DISPLAY_PAGE_SIZE},products]=await Promise.all([import('../../v3/catalog-pagination.mjs'),intent.issues.length||intent.needsCategory&&!wordOnly?[]:getSearchIndex(wordOnly?{...intent,core:intent.q,scopeQuery:null}:intent)]);
  if(!wordOnly) {
    const data=searchCatalog(products,input,DISPLAY_PAGE_SIZE);
    if(!phraseNeeded(intent,data))return data;
    // Phrase courante (« fauteuil confortable pour le salon », « lampe pour lire au lit ») : la recherche de
    // Shopify comprend le sens de la phrase entière. Ses résultats, dans son ordre, passent par les critères
    // compris par le site (famille, budget, extérieur…) ; seuls les mots libres ne filtrent plus.
    const phrase=await getSearchIndex({core:intent.q,scopeQuery:null,maxHits:250}).catch(error=>{console.warn('[search] phrase',error.message);return [];});
    return phrasePage(data,phrase,input,intent,DISPLAY_PAGE_SIZE);
  }
  let data=searchCatalog(products,input,DISPLAY_PAGE_SIZE);
  if(!data.total) {
    const wide=searchCatalog(products,{...input,omit:intent.criteria.map(c=>c.id).join(',')},DISPLAY_PAGE_SIZE),state={...wide.state,omit:data.state.omit};
    data={...wide,state,criteria:data.criteria,resultsUrl:searchURL(intent.q,state)};
  }
  return {...data,needsCategory:false,suggestions:[]};
}

// Les mots libres n'ont rien trouvé de précis (page vide ou élargie à toute la famille).
const phraseNeeded=(intent: ParsedSearch, data: SearchPage): boolean=>!intent.issues.length&&intent.criteria.some(c=>c.kind==='text')&&(!data.total||Boolean(data.widened));
function phrasePage(data: SearchPage, phrase: readonly SearchProduct[], input: SearchInput, intent: ParsedSearch, pageSize: number): SearchPage {
  if(!phrase.length)return data;
  const found=searchCatalog(phrase,{...input,omit:[...intent.omitted,'text'].join(',')},pageSize);
  if(!found.total)return data;
  const state={...found.state,omit:data.state.omit};
  return {...found,state,widened:'',needsCategory:false,suggestions:[],resultsUrl:searchURL(intent.q,state)};
}
function clearSearchCache() { searchEpoch++; searchIndexes.clear(); searchLoading.clear(); }
export { getSearchPage, clearSearchCache, joinIndexHits, phraseNeeded, phrasePage };
