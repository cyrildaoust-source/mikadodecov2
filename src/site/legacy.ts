// Pont typé vers le code serveur historique (lib/, CommonJS).
// Les pages Next.js réutilisent les mêmes règles qu'Express : chrome, CSP, assets hachés,
// fil d'Ariane, conversion markdown pour les agents. Chaque fonction reprise ici reçoit un
// type explicite : le reste de src/ ne manipule jamais le module JavaScript directement.
import assets from '../../lib/assets.js';
import config from '../../lib/config.js';
import { storeJsonLd as storeScript } from '../../lib/store.ts';
import agents from '../../lib/render/agents.js';
import chrome from '../../lib/render/chrome.js';
import navigation from '../../lib/render/navigation.js';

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

// Données structurées du magasin (data/store.json), sans la balise <script> qui les entoure.
export function storeJsonLd(): string {
  const match = JSON_LD_SCRIPT.exec(storeScript({ studio: false }));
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
