// Collections de tables composées : une page Shopify peut réunir plusieurs collections sources.
import { isRecord } from './guards.ts';
const INDOOR_COLLECTIONS = new Set(['tables', 'tables-de-salle-a-manger', 'tables-basses-et-tables-dappoint']);
const PREFIX = 'tables-v1.';

// En-tête de la collection lue (titre, description, image…).
export type CollectionInfo = { title?: string; [field: string]: unknown };
export interface TableProduct {
  tags?: string[];
  collections?: string[];
  productType?: string;
}

export interface TableSource {
  handle: string;
  accept: (product: TableProduct) => boolean;
}

interface Edge<P> {
  cursor?: string | null;
  product: P;
}

export interface TableChunk<P extends TableProduct> {
  collection: CollectionInfo;
  edges: Edge<P>[];
  pageInfo: { hasNextPage: boolean; endCursor?: string | null };
}

export type FetchChunk<P extends TableProduct> = (handle: string, first: number, after: string | null) => Promise<TableChunk<P> | null | undefined>;

export interface TablePage<P extends TableProduct> {
  collection: CollectionInfo;
  items: P[];
  pageInfo: { hasNextPage: boolean; endCursor: string | null };
}

interface Position {
  source: number;
  after: string | null;
}

export function isOutdoor(product: TableProduct): boolean {
  const tags = product.tags || [];
  const collections = product.collections || [];
  return ['exterieur', 'mobilier-exterieur', 'mobilier-de-jardin'].some(tag => tags.includes(tag))
    || collections.includes('outdoor') || collections.includes('tables-outdoor');
}

export function isTable(product: TableProduct): boolean {
  return /^tables?(?:\b|-)/i.test(product.productType || '');
}

export function tableSources(handle: string): TableSource[] | null {
  if (INDOOR_COLLECTIONS.has(handle)) return [{ handle, accept: product => isTable(product) && !isOutdoor(product) }];
  // Tables de café : tables de bistro et de terrasse, d'intérieur comme d'extérieur ;
  // les chaises, bancs et accessoires « Bistro » de la collection restent exclus.
  if (handle === 'tables-de-cafe') return [{ handle, accept: isTable }];
  if (handle === 'tables-outdoor') return [
    { handle, accept: product => isTable(product) },
    // Complète la collection outdoor existante, sans répéter ses membres.
    { handle: 'tables', accept: product => isTable(product) && isOutdoor(product) && !(product.collections || []).includes('tables-outdoor') },
  ];
  return null;
}

function isPosition(value: unknown, handle: string, sourceCount: number): value is Position & { handle: string } {
  if (!isRecord(value)) return false;
  const v = value;
  return v.handle === handle
    && typeof v.source === 'number' && Number.isInteger(v.source) && v.source >= 0 && v.source < sourceCount
    && (v.after === null || typeof v.after === 'string');
}

// Parcourt seulement ce qui est nécessaire pour remplir une page + un produit
// de contrôle. Le curseur reprend après le dernier élément réellement consommé.
export async function tablePage<P extends TableProduct>(
  { handle, first, after }: { handle: string; first: number; after?: string | null },
  fetchChunk: FetchChunk<P>,
): Promise<TablePage<P> | null> {
  const sources = tableSources(handle);
  if (!sources) throw new Error('Unknown table scope');
  let position: Position = { source: 0, after: after || null };
  if (after?.startsWith(PREFIX)) {
    const decoded: unknown = JSON.parse(Buffer.from(after.slice(PREFIX.length), 'base64url').toString());
    if (!isPosition(decoded, handle, sources.length)) throw new Error('Invalid table cursor');
    position = decoded;
  }
  const encode = () => PREFIX + Buffer.from(JSON.stringify({ handle, source: position.source, after: position.after })).toString('base64url');
  const items: P[] = [];
  let collection: CollectionInfo | null = null;
  const visited = new Set<string>();
  for (let source = sources[position.source]; source; source = sources[position.source]) {
    const key = position.source + ':' + (position.after || '');
    if (visited.has(key)) throw new Error('Table cursor did not advance');
    visited.add(key);
    const chunk = await fetchChunk(source.handle, Math.min(100, first + 1), position.after);
    if (!chunk) {
      if (sources.length === 1) return null;
      position = { source: position.source + 1, after: null };
      continue;
    }
    collection ||= { ...chunk.collection, handle, ...(handle === 'tables-outdoor' ? { title: 'Tables outdoor' } : {}) };
    for (const edge of chunk.edges) {
      if (!edge.cursor) throw new Error('Missing table cursor');
      if (source.accept(edge.product)) {
        if (items.length === first) return { collection, items, pageInfo: { hasNextPage: true, endCursor: encode() } };
        items.push({ ...edge.product, collections: [...new Set([...(edge.product.collections || []), handle])] });
      }
      position.after = edge.cursor;
    }
    if (chunk.pageInfo.hasNextPage) {
      if (!chunk.pageInfo.endCursor) throw new Error('Missing table continuation');
      position.after = chunk.pageInfo.endCursor;
    } else position = { source: position.source + 1, after: null };
  }
  return collection ? { collection, items, pageInfo: { hasNextPage: false, endCursor: null } } : null;
}
