// Pont typé vers le code serveur historique (lib/, CommonJS).
// Les pages Next.js réutilisent les mêmes règles qu'Express : chrome, CSP, assets hachés,
// fil d'Ariane, conversion markdown pour les agents. Chaque fonction reprise ici reçoit un
// type explicite : le reste de src/ ne manipule jamais le module JavaScript directement.
import * as assets from '../../lib/assets.ts';
import * as config from '../../lib/config.ts';
import { storeJsonLd as storeScript } from '../../lib/store.ts';
import * as agents from '../../lib/render/agents.ts';
import { legalView, type LegalView } from '../../lib/render/legal.ts';
import * as listings from '../../lib/render/pages.ts';
import type { BrandsIndex, DesignersIndex, NuancierView } from '../../lib/render/pages.ts';
import { getActiveBrands } from '../../lib/services/catalog.ts';
import { errorMessage } from '../../lib/guards.ts';
import * as chrome from '../../lib/render/chrome.ts';
import * as navigation from '../../lib/render/navigation.ts';

export type SiteRel = `${string}.html`;

export type ChromeParts = {
  readonly header: string;
  readonly footer: string;
  readonly nonHero: boolean;
  readonly siteDataJson: string;
};

export type TrailStep = { readonly label: string; readonly href?: string };

type NavigationModule = {
  breadcrumbHTML(trail: readonly TrailStep[]): string;
  breadcrumbData(trail: readonly TrailStep[], currentURL: string): unknown;
};

function isNavigationModule(value: unknown): value is NavigationModule {
  return typeof value === 'object' && value !== null
    && 'breadcrumbHTML' in value && typeof value.breadcrumbHTML === 'function'
    && 'breadcrumbData' in value && typeof value.breadcrumbData === 'function';
}

export const ORIGIN: string = config.ORIGIN;

export async function chromeFor(rel: SiteRel): Promise<ChromeParts | null> {
  await chrome.chromeReady;
  const parts: ChromeParts | null = chrome.chromeParts(rel);
  return parts;
}

// Référence d'une source front de v3/ (« /styles.css », « /pages/contact.js ») : nom haché de
// dist/assets quand un build est présent, la source elle-même sinon (même règle qu'Express).
export function assetHref(source: `/${string}`): string {
  return assets.hashedAssetsEnabled() ? assets.assetUrl(source) : source;
}

const JSON_LD_SCRIPT = /^\s*<script type="application\/ld\+json">([\s\S]*)<\/script>\s*$/;

// Données structurées de la page : le magasin seul, ou le magasin et le service Mikado Studio.
export type StoreGraph = 'store' | 'studio';

// Données structurées du magasin (data/store.json), sans la balise <script> qui les entoure.
export function storeJsonLd(graph: StoreGraph): string {
  const match = JSON_LD_SCRIPT.exec(storeScript({ studio: graph === 'studio' }));
  if (!match?.[1]) throw new Error('store : JSON-LD du magasin introuvable');
  return match[1];
}

export async function breadcrumb(trail: readonly TrailStep[], currentURL: string): Promise<{ html: string; jsonLd: string }> {
  await navigation.navigationReady;
  const nav: unknown = navigation.nav.navigation;
  if (!isNavigationModule(nav)) throw new Error('navigation : module v3/navigation.mjs non chargé');
  return {
    html: nav.breadcrumbHTML(trail),
    jsonLd: JSON.stringify(nav.breadcrumbData(trail, currentURL)).replace(/</g, '\\u003c'),
  };
}

export function contentTrail(rel: SiteRel): readonly TrailStep[] | null {
  const trail: readonly TrailStep[] | null = navigation.contentPageTrail(rel);
  return trail;
}

export function htmlToMarkdown(html: string, url: string): string {
  return agents.htmlToMarkdown(html, url);
}

// Contenu d'une page légale (docs/legal/*.md mis en forme par lib/render/legal.ts).
export function legalContent(rel: SiteRel): LegalView {
  return legalView(rel);
}
export type { LegalView };

// Grille de la page Marques ; null si Shopify ne répond pas (v3/pages/marques.js prend le relais).
export async function brandsIndex(): Promise<BrandsIndex | null> {
  try { return await listings.brandsIndex(); }
  catch (error) { console.warn('[brands-index]', errorMessage(error)); return null; }
}

// Grandes cartes et annuaire de la page Designers : seuls les créateurs qui ont des produits en ligne,
// et sous eux les seules marques actives ; null en cas d'erreur (v3/pages/designers.js prend le relais).
export async function designersIndex(): Promise<DesignersIndex | null> {
  try {
    await navigation.navigationReady;
    return listings.designersIndex(await listings.activeDesignerSlugs(), await getActiveBrands().catch(() => null));
  }
  catch (error) { console.warn('[designers-index]', errorMessage(error)); return null; }
}
export type { BrandsIndex, DesignersIndex };

// Nuancier Fermob complet dès le serveur ; null en cas d'erreur (v3/pages/nuancier-fermob.js lit
// alors /nuancier-fermob.data.json et dessine le nuancier dans le navigateur).
export async function nuancier(): Promise<NuancierView | null> {
  try { return await listings.nuancierView(); }
  catch (error) { console.warn('[nuancier]', errorMessage(error)); return null; }
}
export type { NuancierView };
