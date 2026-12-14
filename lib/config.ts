// Constantes et réglages du site (origine, gabarits, familles riches, campagnes, pages SSR).
// Extrait de server.js (phase 1 du plan d'architecture, octobre 2026) — code déplacé, pas réécrit.
import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR, V3_DIR } from './paths.ts';

// Inventaire des pages HTML (une seule source, aussi lue par scripts/build.mjs pour savoir
// quoi publier en statique) : rôle, servie avec le chrome ou non, header solide, nav active.
// Champs documentés dans `_fields` du manifeste.
export interface ManifestPage {
  file: string;
  role: 'page' | 'template' | 'stub';
  ssr?: boolean;
  hero?: boolean;
  active?: string;
  priority?: number | string;
  next?: boolean;
  index?: boolean;
  generated?: 'legal';
  dir?: 'templates';
}
export interface PagesManifest {
  pages: ManifestPage[];
  aliases: Record<string, string>;
}
const PAGES_MANIFEST: PagesManifest = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'pages.manifest.json'), 'utf8'));
const PAGES = new Map(PAGES_MANIFEST.pages.map((p) => [p.file, p]));

const PORT = process.env.PORT || 4000;
// ─── SSR OPEN GRAPH (FICHES PRODUIT · COLLECTIONS/MARQUES · CRÉATEURS) ──
// Les robots d'aperçu social (WhatsApp/iMessage/Messenger/FB…) n'exécutent
// PAS le JS — un lien partagé doit donc déjà porter, dans le <head>, le bon
// titre + la bonne image. On enrichit ici le <head> côté serveur (title,
// description, Open Graph, Twitter, canonical) à partir des données Shopify /
// designers-data.json ; le corps de la page continue de s'hydrater en JS à
// l'identique (galerie, grille, fiche créateur, panier, JSON-LD client).
// Cache edge (s-maxage) → quasi-CDN après le 1er hit ; toute URL arrive à la fonction (ADR 0009).
const ORIGIN = 'https://www.mikadodeco.be';
const OG_DEFAULT = ORIGIN + '/images/og-default.jpg';
// Familles « Mobilier » qui ont une page catégorie riche dédiée (hero + sections).
// Jardin et Assises conservent leurs compositions éditoriales validées.
const FAMILLES_RICHES: Record<string, string> = { outdoor: 'famille.html', sieges: 'famille-assises.html' };
// Les bandeaux de marque proviennent uniquement de data/brand-heroes.json.
// BRAND_HERO_REVIEW=1 rend aussi les candidats dans une preview locale ; ils
// restent invisibles en production tant que le gate éditorial ne les qualifie pas.
const BRAND_HERO_REVIEW = process.env.BRAND_HERO_REVIEW === '1';
// Campaign collections are created in Shopify before their products are made
// public. Storefront API omits a collection while every member is still a
// draft, so keep the standard collection shell available during that handoff.
// As soon as Shopify publishes the products, the regular query below replaces
// this empty state with the usual product cards and configurators.
// Source unique : data/campaigns.json (voir sa _note).
export interface CampaignCollection {
  name: string;
  heroDescription?: string;
  description?: string;
  [field: string]: unknown;
}
export interface CollectionText {
  heroDescription?: string;
  description?: string;
  [field: string]: unknown;
}
interface Campaigns {
  collections: Record<string, CampaignCollection>;
  collectionTexts: Record<string, CollectionText>;
  promotions?: { handle: string; startsAt: string; endsAt: string }[];
}
const CAMPAIGNS: Campaigns = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'campaigns.json'), 'utf8'));
const CAMPAIGN_COLLECTIONS = CAMPAIGNS.collections;
// Textes de page tenus par le site, quel que soit le texte de la collection Shopify.
// Promotions (demande du 4 octobre) : une phrase générale qui ne met aucune offre
// en avant ; le détail de chaque offre figure sur ses cartes et ses fiches.
const COLLECTION_TEXTS = CAMPAIGNS.collectionTexts;
// Shopify schedules the actual Home Stories discounts. The storefront uses
// the same dates to expose the campaign in the generic Promotions catalogue,
// without tagging the products early (which would advertise a discount before
// Shopify starts applying it) or leaving an expired offer there afterwards.
// Première promotion programmée de campaigns.json ; aucune = rien à exposer (le serveur démarre quand même).
const scheduledPromotion = Array.isArray(CAMPAIGNS.promotions) && CAMPAIGNS.promotions[0] ? CAMPAIGNS.promotions[0] : null;
const HOME_STORIES_PROMOTION = scheduledPromotion ? {
  handle: scheduledPromotion.handle,
  startsAt: Date.parse(scheduledPromotion.startsAt),
  endsAt: Date.parse(scheduledPromotion.endsAt),
} : null;
const homeStoriesPromotionActive = (now = Date.now()): boolean =>
  HOME_STORIES_PROMOTION !== null && now >= HOME_STORIES_PROMOTION.startsAt && now < HOME_STORIES_PROMOTION.endsAt;
// Pages sans bandeau plein écran (`hero: false` dans le manifeste) : le contenu reçoit le dégagement
// `has-topnav` dès le serveur. Toute page inconnue est traitée comme page à bandeau. L'en-tête est
// opaque partout (Cyril, 20 octobre 2026).
function isNonHero(rel: string | null | undefined): boolean {
  if (!rel) return false;
  const page = PAGES.get(rel);
  return page ? page.hero === false : false;
}
// Entrée de nav active pour le SSR du chrome (libellé NAV_TOP) : le soulignement est
// déjà posé au 1er paint. produit/produits laissés vides (contexte résolu côté client).
function activeForRel(rel: string | null | undefined): string {
  if (!rel) return '';
  return PAGES.get(rel)?.active || '';
}
// Alias de collection VOLONTAIRES (pas des miss) → catalogue complet, jamais 404.
const COLLECTION_ALIASES = new Set(['all', 'frontpage']);
// Collections de marque publiées en double dans Shopify : une seule adresse par marque.
const BRAND_COLLECTION_ALIASES: Record<string, string> = { 'fermob-1': 'fermob', volta: 'volta-mobiles' };
// Collections de travail publiées par erreur dans Shopify : jamais servies au public.
const INTERNAL_COLLECTION = /^claude-/;
// Le magasin lui-même n'est pas une marque : « Mikado Deco » est le fournisseur de la carte cadeau
// (et de tout produit maison). Il ne figure ni dans la liste des marques, ni dans le filtre « Marque »
// (Cyril, 20 octobre 2026 : « supprime Mikado Deco en marque, ce ne sont que des bons cadeaux »).
const OWN_VENDORS = new Set(['Mikado Deco']);
const isOwnVendor = (vendor: unknown): boolean => OWN_VENDORS.has(String(vendor || '').trim());
// ─── SSR CHROME pour les pages HTML statiques ──────────
// Pages servies par la route générique avec le chrome (`ssr: true` dans le manifeste).
// Aucune page HTML n'est publiée en statique (sauf les stubs) : toute URL .html arrive ici.
const SSR_PAGES = new Set(PAGES_MANIFEST.pages.filter((p) => p.ssr).map((p) => p.file));
// Pages servies par Next.js (ADR 0020) : plus de fragment dans v3/, Express ne les rend plus.
const NEXT_PAGES = new Set(PAGES_MANIFEST.pages.filter((p) => p.next).map((p) => p.file));
// Sitemap des pages (routes/seo.js) : toute page du manifeste qui porte une `priority` et n'est pas
// `index: false` ; l'accueil s'écrit « / ».
const SITEMAP_PAGES = PAGES_MANIFEST.pages
  .filter((p) => p.priority && p.index !== false)
  .map((p) => ({ loc: p.file === 'index.html' ? '/' : '/' + p.file, priority: String(p.priority) }));
// Page déclarée non indexable dans le manifeste (`index: false`) : robots noindex,follow, pas de canonical, hors sitemap.
const isNoindex = (rel: string): boolean => PAGES.get(rel)?.index === false;
// Alias « pages de confiance » attendus par les agents IA (/about, /privacy) :
// servis en 200 (pas de saut de redirection) avec le contenu des pages
// existantes, qui portent leur propre <link rel="canonical"> → pas de doublon.
const AGENT_ALIASES = Object.fromEntries(Object.entries(PAGES_MANIFEST.aliases).filter(([k]) => k.startsWith('/')));
function resolveSsrRel(p: string): string | null {
  if (AGENT_ALIASES[p]) return AGENT_ALIASES[p];
  if (p === '/') return 'index.html';
  if (p.endsWith('.html')) {
    const rel = p.slice(1);
    if (SSR_PAGES.has(rel)) return rel;
  }
  return null;
}

export { PAGES_MANIFEST, isOwnVendor, NEXT_PAGES, SITEMAP_PAGES, SSR_PAGES, isNoindex, BRAND_COLLECTION_ALIASES, BRAND_HERO_REVIEW, CAMPAIGN_COLLECTIONS, COLLECTION_ALIASES, COLLECTION_TEXTS, FAMILLES_RICHES, HOME_STORIES_PROMOTION, INTERNAL_COLLECTION, OG_DEFAULT, ORIGIN, PORT, activeForRel, homeStoriesPromotionActive, isNonHero, resolveSsrRel };
