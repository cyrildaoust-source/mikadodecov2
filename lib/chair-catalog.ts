import { buildFilterProduct, filterCatalog, type CatalogCard, type FilterNode, type FilterProduct } from './catalog-filters.ts';
import type { PageInfo, ProductNode, VariantNode } from './shopify/types.ts';
import type { FilterVariantNode } from './catalog-filters.ts';

// Fiche lue par la requête du catalogue : champs de carte et champs de filtre.
type VariantEdges = { pageInfo?: PageInfo | null; edges: { node: VariantNode & FilterVariantNode }[] };
export type CatalogNode = Omit<ProductNode, 'variants'> & Omit<FilterNode, 'variants'> & { handle: string; variants: VariantEdges };
export interface CatalogPage {
  handle?: string;
  title?: string;
  description?: string;
  products?: { pageInfo?: PageInfo | null; edges?: { node: CatalogNode }[] } | null;
}
export type FetchPage = (after: string | null) => Promise<CatalogPage | null | undefined>;
export type FetchVariants = (handle: string, after: string) => Promise<VariantEdges | null | undefined>;
export type MapCard = (node: CatalogNode) => CatalogCard;

const FILTER_FIELDS = [
  'custom.material','custom.materiaux','custom.dimensions','custom.usage',
  'custom.width_cm','custom.depth_cm','custom.height_cm','custom.seat_height_cm','custom.search_facts',
  'custom.has_armrests','custom.stackable','custom.foldable',
  'shopify.furniture-fixture-material','shopify.material','shopify.chair-features',
];
const identifiers = (fields: readonly string[]): string => fields.map(field=>{const [namespace,key]=field.split('.');return `{ namespace: "${namespace}", key: "${key}" }`;}).join('\n');
const variantExtra = `pageInfo { hasNextPage endCursor }
  edges { node { quantityAvailable
    filterMetafields: metafields(identifiers: [${identifiers(['custom.color_family','custom.material_family','custom.search_facts'])}]) {
      namespace key type value
    }
  } }`;

const productNode = `
            ...ProductCardFields
            variants(first: 100) { ${variantExtra} }
            filterMetafields: metafields(identifiers: [${identifiers(FILTER_FIELDS)}]) {
              namespace key type value references(first: 30) { nodes { ... on Metaobject { handle fields { key value } } } }
            }`;
// Requête générique : toute collection filtrable (Chaises, puis les sous-catégories).
function scopeQuery(cardFragment: string): string {
  return `${cardFragment.replace('variants(first: 250)', 'variants(first: 100)')}
    query CollectionCatalog($handle: String!, $after: String) {
      collection(handle: $handle) {
        handle title description
        products(first: 50, after: $after, sortKey: BEST_SELLING) {
          pageInfo { hasNextPage endCursor }
          edges { node {${productNode}
          } }
        }
      }
    }`;
}
// Tout le catalogue publié, dans l'ordre des ventes : source de l'index commun.
function catalogueQuery(cardFragment: string): string {
  return `${cardFragment.replace('variants(first: 250)', 'variants(first: 100)')}
    query CatalogueIndex($after: String) {
      products(first: 100, after: $after, sortKey: BEST_SELLING) {
        pageInfo { hasNextPage endCursor }
        edges { node {${productNode}
        } }
      }
    }`;
}
const VARIANT_QUERY = `query ChairVariants($handle: String!, $after: String) {
  product(handle: $handle) { variants(first: 250, after: $after) {
    ${variantExtra}
    edges { node { id title price { amount currencyCode } compareAtPrice { amount }
      availableForSale selectedOptions { name value } image { url altText }
    } }
  } }
}`;

const chairQuery = scopeQuery;

async function readChairCatalog(fetchPage: FetchPage, mapProduct: MapCard, fetchVariants?: FetchVariants) {
  const products: FilterProduct[] = [], seenProducts = new Set<string>(), cursors = new Set<string | null>();
  let after: string | null = null, collection: { handle?: string; title?: string; description?: string } | undefined;
  do {
    if(cursors.has(after)) throw new Error('Collection cursor did not advance');
    cursors.add(after);
    const data = await fetchPage(after);
    const page = data?.products;
    if(!data || !page?.edges || !page.pageInfo) throw new Error('Collection unavailable');
    collection = {handle:data.handle,title:data.title,description:data.description};
    for(const {node} of page.edges) {
      if(seenProducts.has(node.id)) continue;
      const vc = new Set<string>();
      while(node.variants.pageInfo?.hasNextPage) {
        const cursor = node.variants.pageInfo.endCursor;
        if(!cursor || vc.has(cursor) || !fetchVariants) throw new Error('Incomplete variants');
        vc.add(cursor);
        const more = await fetchVariants(node.handle,cursor);
        if(!more?.edges || !more.pageInfo) throw new Error('Variants unavailable');
        node.variants.edges.push(...more.edges);node.variants.pageInfo=more.pageInfo;
      }
      seenProducts.add(node.id);
      const card = mapProduct(node);
      if(card.image && card.variants.length) products.push(buildFilterProduct(node,card));
    }
    if(!page.pageInfo.hasNextPage) break;
    after=page.pageInfo.endCursor ?? null;
    if(!after) throw new Error('Missing collection cursor');
  } while(true);
  return {collection,products};
}

export { scopeQuery, catalogueQuery, chairQuery, VARIANT_QUERY, readChairCatalog, readChairCatalog as readScopeCatalog, filterCatalog };
