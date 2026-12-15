// Types du module partagé navigateur/serveur v3/product-variant.js (UMD), pour le code serveur TypeScript.
type VariantImage = string | { url?: string | null } | null | undefined;
interface SelectableVariant {
  id?: string | null;
  image?: VariantImage;
  available?: boolean | null;
  availableForSale?: boolean | null;
}
interface SelectOptions {
  requestedId?: string | number | null;
  coverUrl?: string | null;
  defaultId?: string | null;
  fallback?: boolean;
}
declare const productVariant: {
  imageIdentity(image: VariantImage): string;
  selectInitialVariant<V extends SelectableVariant>(variants: readonly (V | null | undefined)[] | null | undefined, options?: SelectOptions): V | null;
  latestVariantSelection<V extends { id?: string | null }>(prepare: (variant: V) => Promise<unknown>, commit: (variant: V) => void): (variant: V | null | undefined) => Promise<boolean>;
};
export default productVariant;
