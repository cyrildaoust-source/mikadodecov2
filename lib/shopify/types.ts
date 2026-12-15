// Formes des réponses Storefront lues par le site. Chaque champ est optionnel quand au moins une
// requête de lib/shopify/queries.ts ne le demande pas : le schéma, c'est la requête.
import type { ShopifyImage } from '../dimension-media.ts';

export type { ShopifyImage };
export interface Money {
  amount: string;
  currencyCode?: string;
}
export interface ShopifySeo {
  title?: string | null;
  description?: string | null;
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
  seo?: ShopifySeo | null;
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
export interface Connection<T> extends Edges<T> {
  pageInfo: PageInfo;
}
// Collection de COLLECTIONS_QUERY (gammes, marques).
export interface CollectionNode {
  id: string;
  handle?: string | null;
  title: string;
  description?: string | null;
  seo?: ShopifySeo | null;
  updatedAt?: string | null;
  products?: { edges: unknown[] } | null;
  image?: { url?: string | null } | null;
  metafields?: (Metafield | null)[] | null;
}
// Produit de PREDICTIVE_QUERY : sans variantes ni métachamps.
export interface PredictiveProductNode {
  id?: string | null;
  handle?: string | null;
  title?: string | null;
  vendor?: string | null;
  productType?: string | null;
  featuredImage?: { url?: string | null } | null;
  priceRange?: { minVariantPrice?: Money | null } | null;
}
export interface PredictiveSearch {
  products?: PredictiveProductNode[] | null;
  collections?: { id?: string; handle: string; title?: string | null }[] | null;
}
export interface MenuItemNode {
  title?: string | null;
  url?: string | null;
  items?: MenuItemNode[] | null;
}
type References = { references?: { nodes?: (ProductRefNode | null)[] | null } | null } | null;
// Fiche de PRODUCT_QUERY : la fiche complète et ses recommandations Search & Discovery.
export type FullProductNode = ProductNode & { complementary?: References; related?: References };
type RefNodes = { nodes?: (ProductRefNode | null)[] | null } | null;
export interface RecommendationsResponse {
  complementary?: (ProductRefNode | null)[] | null;
  related?: (ProductRefNode | null)[] | null;
  rangeCollections?: ({ id?: string; products?: RefNodes } | null)[] | null;
  search?: RefNodes;
  sameType?: RefNodes;
  sameUniverse?: RefNodes;
  sceneSeating?: RefNodes;
  sceneDishware?: RefNodes;
  sceneDrinkware?: RefNodes;
  sceneTextiles?: RefNodes;
  sceneLighting?: RefNodes;
}
export type DiscountAllocation = { title?: string | null; code?: string | null; discountedAmount: Money };
type CartCost = { subtotalAmount: Money; totalAmount: Money };
export interface CartLineNode {
  id: string;
  quantity: number;
  cost: CartCost;
  discountAllocations?: DiscountAllocation[] | null;
  merchandise?: { id?: string; product?: { tags?: string[] } } | null;
}
export type UserError = { field?: string[] | null; message: string };
// Réponse de CART_PREVIEW_MUTATION (aperçu du panier et sonde des remises).
export interface CartPreviewResponse {
  cartCreate?: {
    cart?: {
      id: string;
      cost: CartCost;
      discountAllocations?: DiscountAllocation[] | null;
      lines?: { edges: { node: CartLineNode }[] } | null;
    } | null;
    userErrors?: UserError[] | null;
  } | null;
}
// Réponse de CART_CREATE_MUTATION.
export interface CartCreateResponse {
  cartCreate?: { cart?: { id: string; checkoutUrl: string } | null; userErrors?: UserError[] | null } | null;
}
