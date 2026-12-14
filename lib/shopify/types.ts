// Formes des réponses Storefront lues par le site. Chaque champ est optionnel quand au moins une
// requête de lib/shopify/queries.ts ne le demande pas : le schéma, c'est la requête.
import type { ShopifyImage } from '../dimension-media.ts';

export type { ShopifyImage };
export interface Money {
  amount: string;
  currencyCode?: string;
}
export interface PageInfo {
  hasNextPage: boolean;
  endCursor?: string | null;
}
export interface Edges<T> {
  edges: { cursor?: string; node: T }[];
}
export interface Metafield {
  key: string;
  value: string;
}
export interface VariantNode {
  id: string;
  title: string;
  sku?: string | null;
  barcode?: string | null;
  price?: Money | null;
  compareAtPrice?: Money | null;
  availableForSale: boolean;
  quantityAvailable?: number | null;
  selectedOptions?: { name: string; value: string }[];
  image?: ShopifyImage | null;
}
export interface ProductNode {
  id: string;
  handle?: string | null;
  title: string;
  vendor?: string | null;
  productType?: string | null;
  description?: string;
  descriptionHtml?: string;
  seo?: { title?: string | null; description?: string | null } | null;
  tags: string[];
  availableForSale: boolean;
  totalInventory?: number | null;
  isGiftCard?: boolean;
  collections?: Edges<{ id?: string; handle: string; title?: string } | null> | null;
  featuredImage?: ShopifyImage | null;
  images?: Edges<ShopifyImage> | null;
  priceRange: { minVariantPrice: Money; maxVariantPrice?: Money | null };
  compareAtPriceRange?: { minVariantPrice?: Money | null } | null;
  variants?: Edges<VariantNode | null> | null;
  metafields?: (Metafield | null)[] | null;
}
// Référence légère (fragment RecoCard) : cartes de recommandations.
export interface ProductRefNode {
  id: string;
  handle?: string | null;
  title: string;
  vendor?: string | null;
  productType?: string | null;
  availableForSale?: boolean;
  totalInventory?: number | null;
  isGiftCard?: boolean;
  tags?: string[];
  leadTime?: { value?: string | null } | null;
  featuredImage?: ShopifyImage | null;
  images?: { nodes: ({ url?: string | null } | null)[] } | null;
  priceRange?: { minVariantPrice?: Money | null; maxVariantPrice?: Money | null } | null;
  compareAtPriceRange?: { minVariantPrice?: Money | null } | null;
  selectedOrFirstAvailableVariant?: RefVariant | null;
  variants?: { nodes: (RefVariant | null)[] } | null;
  collections?: Edges<{ handle: string } | null> | null;
}
export interface RefVariant {
  id: string;
  availableForSale?: boolean;
  price?: Money | null;
}
