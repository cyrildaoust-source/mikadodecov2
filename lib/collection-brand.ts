import megaMenuBrands from '../v3/mega-menu-brands.json' with { type: 'json' };
const { brands } = megaMenuBrands;
import families from '../data/family-pages.json' with { type: 'json' };
import { isTable, isOutdoor } from './table-collections.ts';
import { isRecord } from './guards.ts';
import type { Product } from './shopify/product-mapper.ts';
import type { PageInfo } from './shopify/types.ts';

const FAMILIES: Record<string, { title?: string; categories: { handle: string }[] } | undefined> = families;
export interface CollectionPage {
  collection: { title?: string; [field: string]: unknown };
  items: Product[];
  pageInfo?: PageInfo | null;
}
type FetchPage = (first: number, after: string | null, handle: string) => Promise<CollectionPage | null | undefined>;
interface CursorState {
  handle: string;
  brand: string;
  tag: string;
  source: number;
  cursor: string | null;
  offset: number;
}
const slugify = (value: unknown): string => String(value ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ø/g, 'o').replace(/æ/g, 'ae').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const brandName = (slug: string, active: readonly { name: string }[] = []): string => brands.find(brand => slugify(brand.name) === slug)?.name
  || active.find(brand => slugify(brand.name) === slug)?.name
  || slug.split('-').map(word => word.charAt(0).toUpperCase() + word.slice(1)).join(' ');
const EXTRA_FAMILIES: Record<string, string[]> = {
  sieges: ['chaises', 'fauteuils', 'canapes', 'sieges-de-bureau', 'chaises-longues', 'tabourets-et-bancs', 'poufs'],
  outdoor: ['chaises-outdoor', 'tables-outdoor', 'bancs-outdoor', 'bains-de-soleil-transats', 'parasols-ombrages', 'brasero-barbecue', 'accessoires-jardin'],
};
const PREFIX = 'family-brand-v1.';
function collectionSources(handle: string): string[] {
  const children = FAMILIES[handle]?.categories.map(item => item.handle) ?? EXTRA_FAMILIES[handle] ?? [];
  return [handle, ...children.filter(child => handle !== 'tables' || child !== 'tables-outdoor')];
}
const inFamily = (handle: string, product: Product): boolean => handle !== 'tables' || isTable(product) && !isOutdoor(product);

// Intersection après les règles de collection (notamment tables intérieur / extérieur).
// Remplit le lot en suivant les curseurs, même si les premiers produits sont
// d'autres marques. Ne dépend pas des filtres activés dans Search & Discovery.
const isCursorState = (value: unknown, sourceCount: number): value is CursorState => isRecord(value)
  && typeof value.source === 'number' && Number.isInteger(value.source) && value.source >= 0 && value.source < sourceCount
  && typeof value.offset === 'number' && Number.isInteger(value.offset) && value.offset >= 0 && value.offset <= 100
  && (value.cursor === null || typeof value.cursor === 'string');
interface BrandPageQuery {
  handle: string;
  first: unknown;
  after?: string | null;
  brand: string;
  tag?: string;
}
async function brandCollectionPage({ handle, first, after, brand, tag = '' }: BrandPageQuery, fetchPage: FetchPage) {
  const limit = Math.max(1, Math.min(100, parseInt(String(first)) || 50));
  const sources = collectionSources(handle);
  const items: Product[] = [];
  const visited = new Set<string>();
  let cursor: string | null = after || null;
  let source = 0;
  let offset = 0;
  if (after?.startsWith(PREFIX)) {
    const state: unknown = JSON.parse(Buffer.from(after.slice(PREFIX.length), 'base64url').toString());
    if (!isCursorState(state, sources.length) || state.handle !== handle || state.brand !== brand || state.tag !== tag) throw new Error('Invalid family brand cursor');
    ({ source, cursor, offset } = state);
  }
  let collection: CollectionPage['collection'] | undefined;
  const result = (hasNextPage: boolean) => ({ collection, items, pageInfo: { hasNextPage,
    endCursor: hasNextPage ? PREFIX + Buffer.from(JSON.stringify({ handle, brand, tag, source, cursor, offset })).toString('base64url') : null },
    brand: { slug: brand, name: brandName(brand, items.map(product => ({ name: product.brand }))) } });
  do {
    const key = source + ':' + (cursor || '');
    if (visited.has(key)) throw new Error('Collection cursor did not advance');
    visited.add(key);
    // Même lot de 100 pour SSR et API : cache partagé et moins d'allers-retours
    // pour les marques rares. L'offset conserve la place exacte dans ce lot.
    const page = await fetchPage(100, cursor, sources[source] ?? '');
    if (!page) {
      source++; cursor = null; offset = 0;
      continue;
    }
    const familyTitles: Record<string, string> = { sieges: 'Assises', outdoor: 'Jardin' };
    collection ||= { ...page.collection, ...(handle ? { handle, title: FAMILIES[handle]?.title || familyTitles[handle] || page.collection.title } : {}) };
    for (; offset < page.items.length; offset++) {
      const product = page.items[offset];
      if (product && slugify(product.brand) === brand
      && inFamily(handle, product)
      // Une fiche peut appartenir à sa famille et à plusieurs enfants. La
      // première collection dans cet ordre en est l'unique source.
      && !sources.slice(0, source).some(previous => (product.collections || []).includes(previous))) {
        if (items.length === limit) return result(true);
        items.push(handle ? { ...product, collections: [...new Set([...(product.collections || []), handle])] } : product);
      }
    }
    const pageInfo = page.pageInfo;
    if (pageInfo?.hasNextPage && !pageInfo.endCursor) throw new Error('Missing collection cursor');
    cursor = pageInfo?.hasNextPage ? pageInfo.endCursor ?? null : null;
    offset = 0;
    if (!cursor) source++;
  } while (source < sources.length);
  return collection ? result(false) : null;
}

export { brandCollectionPage, brandName };
