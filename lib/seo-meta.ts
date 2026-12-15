// Titre et description SEO des listes filtrables (catégories, familles, marques, gammes).
// Les champs SEO Shopify complètent les textes propres à chaque liste.
// En leur absence, la description reprend les marques, familles et quantités de la page.
import { listingTitle } from './render/seo.ts';
import type { ShopifySeo } from './shopify/types.ts';

const SHOP = 'Conseil en boutique à Uccle, livraison en Belgique.';
const MAX = 160;

export type FacetValue = { readonly value: string; readonly label: string; readonly count: number };

export type ListingScope = {
  readonly label: string;
  readonly ogTitle?: string;
  readonly ogDescription?: string;
  readonly collectionKind?: string;
};

export type ListingData = {
  readonly total?: number;
  readonly facets?: { readonly category?: readonly FacetValue[]; readonly brand?: readonly FacetValue[] };
};

const pieces = (n: number): string => `${n} pièce${n > 1 ? 's' : ''}`;
const listFr = (items: readonly string[]): string => items.length < 2 ? items.join('') : items.slice(0, -1).join(', ') + ' et ' + items.at(-1);
const top = (facet: readonly FacetValue[] = [], n: number): string[] => facet.filter((f) => f.count > 0 && f.value !== 'inconnu').sort((a, b) => b.count - a.count).slice(0, n).map((f) => f.label);
const clip = (text: string): string => text.length <= MAX ? text : text.slice(0, MAX - 1).replace(/\s+\S*$/, '') + '…';

// Les deux champs sont facultatifs dans Shopify. Le texte du bandeau reste indépendant.
export function collectionMeta(seo: ShopifySeo | null | undefined, fallback: { title: string; description: string }) {
  const title = seo?.title?.replace(/\s+/g, ' ').trim();
  const description = seo?.description?.replace(/\s+/g, ' ').trim();
  return { title: title || fallback.title, description: description ? clip(description) : fallback.description };
}

export function seoMeta(scope: ListingScope, data: ListingData, { brandName = '', editorial = '' }: { brandName?: string; editorial?: string } = {}): { title: string; description: string } {
  const label = scope.label, total = data.total || 0;
  if (brandName) return {
    title: `${label} ${brandName} · Mikado Deco`,
    description: clip(`${label} ${brandName} : ${pieces(total)} de design chez Mikado Deco. ${SHOP}`),
  };
  const title = scope.ogTitle || listingTitle(label, scope.collectionKind === 'brand' ? 'brand' : 'family');
  if (editorial || scope.ogDescription) return { title, description: clip(editorial || scope.ogDescription || '') };
  if (scope.collectionKind === 'brand') {
    const families = top(data.facets?.category, 3).map((f) => f.toLowerCase());
    return { title, description: clip(`${label} chez Mikado Deco : ${pieces(total)}${families.length ? ', ' + listFr(families) : ''}. ${SHOP}`) };
  }
  const brands = top(data.facets?.brand, 4);
  return { title, description: clip(`${label} : ${pieces(total)} de design${brands.length ? ' signées ' + listFr(brands) : ''}. ${SHOP}`) };
}
