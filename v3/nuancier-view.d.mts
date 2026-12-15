// Types du module partagé navigateur/serveur v3/nuancier-view.mjs, pour le code serveur TypeScript.
// Une couleur de v3/nuancier-fermob.data.json : le nom est garanti, le reste est lu par la vue.
export type NuancierColor = { name: string; [field: string]: unknown };
export function luminance(hex: string): number;
export function swatchesHTML(colors: readonly NuancierColor[], activeSlug?: string): string;
export function harmoniesHTML(color: NuancierColor): string;
export function ambianceThumbs(color: NuancierColor): unknown[];
export function ambiancesHTML(color: NuancierColor): string;
export function nuancierHTML(colors?: readonly NuancierColor[], color?: NuancierColor | null): string;
