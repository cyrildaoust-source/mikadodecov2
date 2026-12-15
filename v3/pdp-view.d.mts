// Types du module partagé navigateur/serveur v3/pdp-view.mjs, pour le code serveur TypeScript.
// Le serveur lit seulement le balisage de la fiche ; le navigateur se sert du reste de la vue.
type Option = { name: string; value: string };
type OptionVariant = { options?: readonly Option[] | null; available?: boolean };
export function optionValue(variant: OptionVariant | null | undefined, name: string): string | undefined;
export function optionAxes(variants: readonly OptionVariant[] | null | undefined): { name: string; values: string[] }[];
export function variantForOption<V extends OptionVariant>(variants: readonly V[] | null | undefined, current: OptionVariant | null | undefined, name: string, value: string): V | null;
export function pdpView(product: object, options: {
  requestedVariant?: string | null;
  selectInitialVariant: unknown;
  brandHref?: string;
  designerSlug?: string;
}): { html: string };
