// Types du module partagé navigateur/serveur v3/product-specs.mjs, pour le code serveur TypeScript.
export type DimensionImage = { url: string; alt?: string | null };
export type SpecGroup =
  | { key: 'description'; label: string; text: string }
  | { key: 'dimensions'; label: string; images: DimensionImage[]; rows: [string, unknown][] }
  | { key: 'materiaux' | 'technique' | 'conception' | 'documents'; label: string; rows: [string, unknown][]; images?: undefined };
export function buildProductSpecGroups(product?: object): SpecGroup[];
export function buildProductEssentials(product?: object, max?: number): [string, string][];
export function renderDimensionImages(group: SpecGroup, escapeHtml: (value: unknown) => string): string;
