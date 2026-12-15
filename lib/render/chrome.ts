// Chrome SSR (header/footer) : injection dans une page, données site embarquées, gabarits de repli.
// Extrait de server.js (phase 1 du plan d'architecture, octobre 2026) — code déplacé, pas réécrit.
import fs from 'node:fs';
import path from 'node:path';
import type { Response } from 'express';
import type { CacheEntry } from '../cache.ts';
import { errorMessage, isRecord } from '../guards.ts';
import { activeForRel, isNonHero } from '../config.ts';
import { renderPage } from './layout.ts';
import { DATA_DIR, V3_DIR } from '../paths.ts';
import { activeBrandsCache, getActiveBrands, getMenu, getPromos, menuCache, promosCache, type ActiveBrand, type Menu } from '../services/catalog.ts';
import { acceptsHtmlExplicitly, markdown404, markdown410, sendMarkdown } from './agents.ts';
import { CACHE_CONTROL as REDIRECT_CACHE_CONTROL } from '../redirections.ts';
import { addNonce } from '../csp.ts';
import { rewriteAssets } from '../assets.ts';
import { requestNonce } from '../request-log.ts';
import { navLinksHTML } from './gifts.ts';
import { trackingConfig, type TrackingConfig } from '../tracking.ts';
import { active as blackMonthActive, config as blackMonthConfig } from '../black-month.ts';
import { announceHTML as blackMonthAnnounce, navLinks as blackMonthNav } from './black-month.ts';

// ─── CHROME SSR ────────────────────────────────────────
// chrome-template.js est ESM + pur → importable en Node via import() dynamique.
// Chargé une seule fois, mémorisé. Repli gracieux si non prêt (cold start très tôt).
type ChromeModule = typeof import('../../v3/chrome-template.js');
let _chrome: ChromeModule | null = null;
const chromeReady = import('../../v3/chrome-template.js')
  .then((m) => { _chrome = m; })
  .catch((e: unknown) => { console.warn('[chrome-ssr] import échoué:', errorMessage(e)); _chrome = null; });
// ─── Données du site écrites dans chaque page ──────────
// Menu, marques actives, promotions, réglages du méga menu et version : le navigateur
// les lit dans la page au lieu de 5 appels réseau à chaque chargement. Seules les
// valeurs déjà en cache serveur sont écrites ; sur Vercel, une valeur absente est
// préparée pour la page suivante. Le navigateur garde son appel réseau en secours.
// Fichiers recopiés tels quels dans la page : le serveur ne les lit pas.
const readJson = (file: string): unknown => JSON.parse(fs.readFileSync(file, 'utf8'));
const newsletterFile = readJson(path.join(DATA_DIR, 'newsletter.json'));
const SITE_STATIC = {
  config: readJson(path.join(V3_DIR, 'mega-menu-config.json')),
  brandsFile: readJson(path.join(V3_DIR, 'mega-menu-brands.json')),
  // Popup newsletter (ADR 0017) : réglages lus par le navigateur dans #site-data, sans appel réseau.
  newsletter: isRecord(newsletterFile) ? newsletterFile.popup : undefined,
};
type SiteData = typeof SITE_STATIC & {
  build: string;
  offer?: { title: string; minimum: number };
  tracking?: TrackingConfig;
  menu?: Menu;
  brands?: ActiveBrand[];
  promos?: Record<string, string>;
};
const siteWarmAt: Record<string, number> = {};
// Valeur en cache encore servable, sinon préparée pour la page suivante (sur Vercel).
function cachedForPage<T>(key: string, entry: CacheEntry<T> | undefined, load: () => Promise<unknown>, now: number, usable: (data: T) => boolean = () => true): T | undefined {
  // Au plus 10 min après expiration (les pages elles-mêmes restent 10 min au CDN).
  if (entry && entry.expiry + 10 * 60_000 > now && usable(entry.data)) return entry.data;
  if (process.env.VERCEL && now - (siteWarmAt[key] || 0) > 60_000) { siteWarmAt[key] = now; load().catch(() => {}); }
  return undefined;
}
function siteData(): SiteData {
  const raw = process.env.VERCEL_GIT_COMMIT_SHA || '';
  const data: SiteData = { build: raw ? raw.slice(0, 7) : 'dev', ...SITE_STATIC };
  // Offre du moment lue par la fiche produit (prix remisé à partir du minimum d'achat) : Black Month seulement.
  if (blackMonthActive()) data.offer = { title: blackMonthConfig.discountTitle, minimum: blackMonthConfig.minimum };
  // Mesure (bandeau de consentement + balises Google/Meta) : seulement si un identifiant est configuré.
  { const tracking = trackingConfig(); if (tracking.enabled) data.tracking = tracking; }
  const now = Date.now();
  const menu = cachedForPage('menu', menuCache.peek(''), getMenu, now, m => m.ok);
  if (menu) data.menu = menu;
  const brands = cachedForPage('brands', activeBrandsCache.peek(''), getActiveBrands, now);
  if (brands) data.brands = brands;
  const promos = cachedForPage('promos', promosCache.peek(''), getPromos, now);
  if (promos) data.promos = promos;
  return data;
}
// Morceaux du chrome d'une page : en-tête (barre d'annonce, menu, tiroir mobile), pied de page,
// classe du <body> et données du site. injectChrome les pose dans le HTML d'Express ; les pages
// Next.js (src/app) les rendent dans leur layout React. null tant que le module n'est pas prêt.
type ChromeParts = { header: string; footer: string; nonHero: boolean; siteDataJson: string };
function chromeParts(rel: string): ChromeParts | null {
  if (!_chrome) return null;
  const active = activeForRel(rel);          // nav active en SSR (anti-glissement du soulignement)
  // En-tête opaque partout (Cyril, 20 octobre 2026).
  // La barre d'annonce garde ses messages permanents toute l'année, saison de Noël comprise (ADR 0016,
  // révision du 20 octobre 2026 : Cyril a retiré le message « Idées cadeaux · emballage offert »).
  // Entrée « Idées cadeaux » avant Promotions, barre et tiroir mobile, toute l'année (ADR 0016).
  const links = navLinksHTML();
  let header = _chrome.chromeHTML(active)
    .replace('<a href="/collections/promotions" class="nlink nlink--promo"', () => links.top + '<a href="/collections/promotions" class="nlink nlink--promo"')
    .replace('<a class="drawer__link drawer__link--promo" href="/collections/promotions">', () => links.drawer + '<a class="drawer__link drawer__link--promo" href="/collections/promotions">');
  // Black Month (lib/black-month.js), du 9 novembre au `lastDay` : barre d'annonce fixe, et l'entrée « Promotions » du menu
  // devient « Black Month » (une seule enseigne, Cyril, 9 novembre 2026) ; la page de l'offre renvoie aux autres promotions.
  if (blackMonthActive()) {
    const bm = blackMonthNav();
    header = header.replace(/<div class="announce" data-announce tabindex="0">[\s\S]*?<\/div>/, () => blackMonthAnnounce())
      .replace(/<a href="\/collections\/promotions" class="nlink nlink--promo([^"]*)"([^>]*)>Promotions<\/a>/, (_m: string, cls: string, rest: string) => bm.top(cls, rest))
      .replace('<a class="drawer__link drawer__link--promo" href="/collections/promotions">Promotions</a>', () => bm.drawer);
  }
  return {
    header,
    footer: _chrome.footerHTML(),
    // Pages sans bandeau plein écran : `has-topnav` sur le <body> DÈS le SSR, sinon initShell
    // (shell.mjs) l'ajoute trop tard et le contenu `.page` saute de +116px au 1er paint.
    nonHero: isNonHero(rel),
    // Données du site (menu, marques, promotions, version) écrites dans la page : le navigateur
    // les lit sans appel réseau (siteData() de site-data.mjs).
    siteDataJson: JSON.stringify(siteData()).replace(/</g, '\\u003c'),
  };
}
function injectChrome(html: string, rel: string): string {
  const parts = chromeParts(rel);
  if (!parts) return html;                   // module pas prêt → repli (page sans chrome SSR, hydratée client)
  let out = html
    .replace(/(<div id="site-header"[^>]*>)\s*(<\/div>)/i,
             (_m: string, open: string, close: string) => `${open}${parts.header}${close}`)
    .replace(/(<div id="site-footer"[^>]*>)\s*(<\/div>)/i,
             (_m: string, open: string, close: string) => `${open}${parts.footer}${close}`);
  // Tous les templates non-hero ont un <body> nu (vérifié) ; le classList.add côté client devient un no-op idempotent.
  if (parts.nonHero) out = out.replace(/<body(\s*)>/i, '<body class="has-topnav">');
  // Idempotent.
  if (!out.includes('id="site-data"')) {
    out = out.replace(/<\/body>/i, () => '<script type="application/json" id="site-data">' + parts.siteDataJson + '</script>\n</body>');
  }
  // Références aux sources front → noms hachés de dist/assets (ADR 0010 ; inactif sans build).
  out = rewriteAssets(out);
  // Nonce de la requête sur chaque script inline exécutable (CSP sans 'unsafe-inline').
  return addNonce(out, requestNonce());
}
function sendTemplate(res: Response, rel: string): Response {
  // Gabarit générique (pas de paramètre / introuvable / erreur), rendu par le layout unique puis
  // habillé du chrome. Jamais 500 : en cas d'échec de rendu, un texte brut.
  try {
    res.set('Content-Type', 'text/html; charset=utf-8');
    return res.send(injectChrome(renderPage(rel), rel));
  } catch (e) {
    console.warn('[template]', rel, errorMessage(e));
    return res.status(500).type('text/plain').send('Page momentanément indisponible.');
  }
}
const sendProduitTemplate  = (res: Response): Response => sendTemplate(res, 'produit.html');
const sendProduitsTemplate = (res: Response): Response => sendTemplate(res, 'produits.html');
// Soft-404 → vraie 404 : produit/collection/designer inexistant renvoie le shell avec
// <meta robots noindex> + statut 404 (fini l'indexation Google de pages mortes/dupliquées).
// Agents (pas de text/html annoncé) : corps markdown court au lieu du shell HTML.
function sendStatusShell(res: Response, status: number, rel: string, cacheControl: string, markdown: (reqPath: string) => string, fallback: string): Response {
  res.status(status);
  res.vary('Accept');
  res.set('Cache-Control', cacheControl);
  if (res.req && !acceptsHtmlExplicitly(res.req)) return sendMarkdown(res, markdown(res.req.originalUrl || res.req.path));   // avec la query (?handle=…)
  res.set('Content-Type', 'text/html; charset=utf-8');
  try {
    return res.send(injectChrome(renderPage(rel, { robots: 'noindex,follow' }), rel));
  } catch { return res.status(status).send(fallback); }
}
// Court : une fiche remise en ligne (ou une collection republiée) réapparaît en une minute
// — l'edge Vercel n'offre pas de purge par URL, et les 404 ne pèsent rien en trafic.
const send404Shell = (res: Response, rel: string): Response => sendStatusShell(res, 404, rel, 'public, s-maxage=60, stale-while-revalidate=600', markdown404, 'Not found');
// Fiche retirée pour de bon (entrée 410 de la table des redirections, ADR 0014) : même shell
// (noindex, chrome, markdown pour les agents) sur le gabarit 410.html, cache de la table.
const sendGoneShell = (res: Response): Response => sendStatusShell(res, 410, '410.html', REDIRECT_CACHE_CONTROL, markdown410, 'Gone');
// Page retirée pour de bon (le journal, depuis le 20 octobre 2026) : même mécanique, gabarit 410-page.html.
const sendGonePageShell = (res: Response): Response => sendStatusShell(res, 410, '410-page.html', REDIRECT_CACHE_CONTROL, markdown410, 'Gone');

export { chromeParts, chromeReady, injectChrome, send404Shell, sendGonePageShell, sendGoneShell, sendProduitTemplate, sendProduitsTemplate };
