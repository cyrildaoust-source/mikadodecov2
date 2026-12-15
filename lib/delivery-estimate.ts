// Estimate availability before checkout; availableForSale also includes backorders.
// Hors stock, le délai de chaque ligne vient des règles par marque et famille (lib/lead-time.js,
// ADR 0015) ; l'envoi groupé prend le plus long.
import { isRecord } from './guards.ts';
import { IN_STOCK, leadTimeFor, longest, longestPickup, pickupFor, type LeadTime, type Pickup } from './lead-time.ts';   // IN_STOCK = « 2–3 jours » (Cyril, 12 oct. 2026)
const VARIANT_STOCK_QUERY = `query CartStock($ids: [ID!]!) {
  nodes(ids: $ids) {
    ... on ProductVariant {
      id quantityAvailable requiresShipping
      product { vendor tags collections(first: 20) { nodes { handle } } metafield(namespace: "custom", key: "lead_time") { value } }
    }
  }
}`;

// Une erreur de validation du corps est une faute du client (400), pas une panne (500) :
// la route lit `status` pour répondre juste (un moniteur ne doit pas voir un 500 ici).
export type HttpError = Error & { status: number };
const invalid = (message: string): HttpError => Object.assign(new Error(message), { status: 400 });

export interface CartItem {
  variantId: string;
  qty: number;
  [field: string]: unknown;
}
function normalizeItems(items: unknown): CartItem[] {
  if (!Array.isArray(items) || !items.length || items.length > 50) {
    throw invalid('Le panier doit contenir entre 1 et 50 lignes.');
  }
  return items.map((item: unknown): CartItem => {
    const fields = isRecord(item) ? item : {};
    const qty = Number(fields.qty ?? 1);
    const variantId = fields.variantId;
    if (typeof variantId !== 'string' || !/^gid:\/\/shopify\/ProductVariant\/\d+$/.test(variantId) || !Number.isInteger(qty) || qty < 1 || qty > 99) {
      throw invalid('Article ou quantité invalide dans le panier.');
    }
    return { ...fields, variantId, qty };
  });
}

export interface StockVariant {
  id: string;
  quantityAvailable?: number | null;
  requiresShipping?: boolean;
  product?: {
    vendor?: string | null;
    tags?: string[];
    collections?: { nodes?: ({ handle?: string } | null)[] } | null;
    metafield?: { value?: string | null } | null;
  } | null;
}
interface DeliveryLine {
  variantId: string;
  quantity: number;
  physical: boolean;
  inStock: boolean;
  leadTime: LeadTime | null;
  label: string | null;
  pickup: string | null;
  pickupStatus: Pickup['status'] | null;
}
function estimateDelivery(items: readonly Pick<CartItem, 'variantId' | 'qty'>[], variants: readonly (StockVariant | null | undefined)[]) {
  const stock = new Map(variants.flatMap(v => (v ? [[v.id, v] as const] : [])));
  const quantities = new Map<string, number>();
  for (const i of items) quantities.set(i.variantId, (quantities.get(i.variantId) || 0) + i.qty);
  const pickups: (Pickup | null)[] = [];
  const lines = [...quantities].map(([variantId, quantity]): DeliveryLine => {
    const variant = stock.get(variantId);
    if (!variant) throw new Error('Impossible de vérifier la disponibilité de cet article.');
    const physical = variant.requiresShipping !== false;
    const available = variant.quantityAvailable;
    const inStock = !physical || (typeof available === 'number' && Number.isFinite(available) && available >= quantity);
    const p = variant.product || {};
    const leadTime = physical && !inStock
      ? leadTimeFor({ vendor: p.vendor, collections: (p.collections?.nodes || []).flatMap(c => (c?.handle ? [c.handle] : [])), tags: p.tags || [], leadTime: p.metafield?.value || '' })
      : null;
    // Retrait en boutique : le stock décide ; à commander, le même délai que la livraison (Cyril, 17 oct.).
    const pickupInfo = physical ? pickupFor({ inStock, leadTime }) : null;
    if (physical) pickups.push(pickupInfo);
    return { variantId, quantity, physical, inStock, leadTime, label: physical ? (inStock ? IN_STOCK : leadTime?.label ?? null) : null, pickup: pickupInfo?.label || null, pickupStatus: pickupInfo?.status || null };
  });
  const physical = lines.filter(l => l.physical);
  const onOrder = physical.some(l => !l.inStock);
  const slowest = onOrder ? longest(physical.filter(l => !l.inStock).map(l => l.leadTime)) : null;
  const pickup = longestPickup(pickups);
  return { label: physical.length ? (onOrder ? slowest?.label ?? null : IN_STOCK) : null, onOrder, pickup: pickup?.label || null, pickupStatus: pickup?.status || null, lines };
}

type StockFetch = (query: string, variables: Record<string, unknown>) => Promise<{ nodes?: (StockVariant | null)[] | null }>;
async function getDeliveryEstimate(items: readonly Pick<CartItem, 'variantId' | 'qty'>[], fetchShopify: StockFetch) {
  const ids = [...new Set(items.map(i => i.variantId))];
  const data = await fetchShopify(VARIANT_STOCK_QUERY, { ids });
  return estimateDelivery(items, data.nodes || []);
}

function realProject(value: unknown): string {
  if (typeof value !== 'string') return '';
  // Ignore the placeholder sent by older cached storefront pages.
  return /^Livraison:\s*À confirmer au paiement\s*$/i.test(value.trim()) ? '' : value.slice(0, 500);
}
export { IN_STOCK, VARIANT_STOCK_QUERY, normalizeItems, estimateDelivery, getDeliveryEstimate, realProject };
