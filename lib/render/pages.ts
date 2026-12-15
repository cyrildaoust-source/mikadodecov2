// Composition SSR des pages : fiche produit, index marques/designers, rails accueil, nuancier, catalogue par portée, recherche.
// Extrait de server.js (phase 1 du plan d'architecture, octobre 2026) — code déplacé, pas réécrit.
import fs from 'node:fs';
import path from 'node:path';
import type { Request, Response } from 'express';
import productVariant from '../../v3/product-variant.js';   // module partagé avec le navigateur (UMD)
const { selectInitialVariant } = productVariant;
import { landing as catalogLanding, renderCatalogLanding } from '../catalog-landing.ts';
import { filterCatalog } from '../chair-catalog.ts';
import { markCatalogueSection, pageTitle, renderChairCatalog, renderFamilyCatalog, type CatalogData, type CatalogView } from '../chair-catalog-page.ts';
import type { FilterState } from '../catalog-filters.ts';
import type { PageScope } from '../filter-scopes.ts';
import type { Designer } from '../designers.ts';
import type { ActiveBrand, FullProduct } from '../services/catalog.ts';
import type { Product } from '../shopify/product-mapper.ts';
import { errorMessage, isRecord } from '../guards.ts';
import { brandHero as getBrandHero, collectionHero as getCollectionHero, injectCollectionHero } from '../editorial-media.ts';
import { families, renderFamilyPage, renderSeatingPage, seatingIcons } from '../family-pages.ts';
import { searchCatalog } from '../search-catalog.ts';
import { renderSearchPage } from '../search-page.ts';
import { seoMeta } from '../seo-meta.ts';
import { getSearchPage } from '../services/search.ts';
import { shopifyResize } from '../shopify/product-mapper.ts';
import { isOutdoor, isTable } from '../table-collections.ts';
import { getBrandEditorial } from '../services/brand-editorial.ts';
import { BRAND_HERO_REVIEW, FAMILLES_RICHES, OG_DEFAULT, ORIGIN } from '../config.ts';
import { renderPage } from './layout.ts';
import { pageTitle as siteTitle } from './seo.ts';   // ≠ pageTitle du catalogue (chair-catalog-page) : « Mobilier · HAY »
import { getDesigners } from '../designers.ts';
import { V3_DIR } from '../paths.ts';
import { getActiveBrands, getProductByHandle } from '../services/catalog.ts';
import { getCatalogIndex, getScopeBandCounts, getScopeDiscountCounts, getScopeFamilyTiles, getScopePage } from '../services/catalog-scope.ts';
import { BANDS as giftBands, renderGiftsPage } from './gifts.ts';
import { renderPromotionsPage } from './promotions.ts';
import { chromeReady, injectChrome } from './chrome.ts';
import { brandBanner, listingNavigation, nav, navigationReady, plpCardSsr } from './navigation.ts';
import { injectBrandAbout } from '../brand-texts.ts';
import { absUrl, ogDesc, ogEscape, renderWithOg } from './og.ts';

// Fiche rendue côté serveur : fiche complète, ou carte de liste.
type SsrProduct = Product;

const chairViewReady = import('../../v3/catalog-filters-view.mjs');
const searchViewReady = import('../../v3/search-view.mjs');
// product-specs.mjs (ESM pur) importé comme le chrome → rendu SSR de l'accordéon specs.
type SpecsModule = typeof import('../../v3/product-specs.mjs');
type SpecGroup = ReturnType<SpecsModule['buildProductSpecGroups']>[number];
let _specs: SpecsModule | null = null;
// Fiche produit complète : même balisage que le navigateur (pdp-view.mjs).
let _pdpView: (typeof import('../../v3/pdp-view.mjs'))['pdpView'] | null = null;
const _pdpViewReady = import('../../v3/pdp-view.mjs').then((m) => { _pdpView = m.pdpView; }).catch((e: unknown) => console.warn('[pdp-ssr] import échoué:', errorMessage(e)));
const _specsReady = import('../../v3/product-specs.mjs')
  .then((m) => { _specs = m; })
  .catch((e: unknown) => { console.warn('[specs-ssr] import échoué:', errorMessage(e)); _specs = null; });
// À attendre avant de rendre une fiche : sinon la première fiche après un démarrage à froid part sans
// balisage ni accordéon et reste en cache à l'edge (audit du 20 octobre 2026).
const pdpReady = Promise.all([_pdpViewReady, _specsReady]);
// Nuancier Fermob : page complète dès le serveur (première couleur ouverte) et
// couleurs dans la page ; auparavant la zone vide se remplissait après le JS (saut de 0,65).
type NuancierColor = { name: string };
function nuancierColors(): NuancierColor[] {
  const data: unknown = JSON.parse(fs.readFileSync(path.join(V3_DIR, 'nuancier-fermob.data.json'), 'utf8'));
  if (!Array.isArray(data) || !data.every((c): c is NuancierColor => isRecord(c) && typeof c.name === 'string')) throw new Error('nuancier-fermob.data.json : liste de couleurs attendue');
  return data;
}
const NUANCIER_COLORS = nuancierColors();
const _nuancierView = import('../../v3/nuancier-view.mjs');
async function injectNuancier(html: string): Promise<string> {
  const { nuancierHTML } = await _nuancierView;
  const { slugify } = await import('../../v3/format.mjs');
  const first = NUANCIER_COLORS[0];
  if (!first) return html;
  return html.replace('<div id="nf-root"></div>', () => `<div id="nf-root" class="nf-root" data-ssr="${ogEscape(slugify(first.name))}">${nuancierHTML(NUANCIER_COLORS, first)}</div>`
    + '<script type="application/json" id="nf-data">' + JSON.stringify(NUANCIER_COLORS).replace(/</g, '\\u003c') + '</script>');
}
// SEO/SSR · Contenu produit rendu CÔTÉ SERVEUR, injecté à la place du squelette
// (entre <!--PDP-SSR-START/END-->). Reprend les vraies classes (.pdp__brand/__name/
// __designer/__price) → 1er paint fidèle ; le module JS remplace ensuite tout
// [data-pdp] en innerHTML (même mécanisme que le squelette → aucun doublon). Donne aux
// crawlers marque+nom+créateur(lien)+prix SANS JS. La dispo et la description sont déjà
// dans le JSON-LD Product (on n'affiche PAS la dispo ici : son libellé exact — « À voir
// en boutique » / « Sur commande » / « Indisponible » — dépend de la variante côté JS).
// SEO/SSR · Accordéon caractéristiques (dimensions/matériaux/technique…) rendu serveur,
// miroir de produit.html. buildProductSpecGroups = source unique (product-specs.mjs).
// La Référence/SKU (par variante) est ajoutée par le JS, pas ici. Le module re-render l'accordéon.
function specAccordionSsr(p: SsrProduct): string {
  if (!_specs || !_specs.buildProductSpecGroups) return '';
  const esc = ogEscape;
  const groups = _specs.buildProductSpecGroups(p);
  const { renderDimensionImages } = _specs;
  const panelBody = (g: SpecGroup): string => g.key === 'description'
    ? '<p class="pdp-desc">' + esc(g.text) + '</p>'
    : '<dl class="pdp-specs">' + g.rows.map((r) => '<div><dt>' + esc(r[0]) + '</dt><dd>' + esc(String(r[1])) + '</dd></div>').join('') + '</dl>' + renderDimensionImages(g, esc);
  const shown = groups.filter((g) => g.key === 'description' ? !!g.text : (g.rows.length > 0 || (g.images?.length ?? 0) > 0));
  if (!shown.length) return '';
  return '<section class="section pdp-acc" data-accordion>' + shown.map((g, i) =>
    '<div class="pdp-acc__item"><h2 class="catalogue-head serif pdp-acc__head"><button type="button" class="pdp-acc__btn" id="pdp-acc-btn-' + g.key + '" aria-controls="pdp-acc-panel-' + g.key + '" aria-expanded="' + (i === 0 ? 'true' : 'false') + '"><span class="pdp-acc__label">' + esc(g.label) + '</span><span class="pdp-acc__chevron" aria-hidden="true">▾</span></button></h2>'
    + '<div class="pdp-acc__panel" id="pdp-acc-panel-' + g.key + '" role="region" aria-labelledby="pdp-acc-btn-' + g.key + '"' + (i === 0 ? '' : ' hidden') + '>' + panelBody(g) + '</div></div>'
  ).join('') + '</section>';
}
// Fiche complète (galerie, coloris, achat, disponibilité, garanties, caractéristiques),
// avec les données que le navigateur réutilise sans relecture (#product-initial).
function pdpServed(product: FullProduct, sourceURL: URL): { html: string; data: FullProduct & { designerSlug: string; brandHref: string } } | null {
  const designerSlug = nav.navigation.designerSlug(product.designer, getDesigners());
  const brandHref = product.brand ? nav.navigation.productBrandDestination(product, sourceURL, nav.navigationRules) : '';
  if (!_pdpView) return null;
  const view = _pdpView(product, { requestedVariant: sourceURL.searchParams.get('variant'), selectInitialVariant, brandHref, designerSlug });
  return { html: view.html, data: { ...product, designerSlug, brandHref } };
}
function pdpSsrBlock(p: SsrProduct, sourceURL: URL): string {
  const selected = selectInitialVariant(p.variants, { requestedId: sourceURL?.searchParams.get('variant'), coverUrl: p.image || p.firstImageRaw, fallback: false });
  if (selected) p = {...p, price: selected.price, priceMin: selected.price, priceMax: selected.price, compareAt: selected.compareAtPrice};
  const rawImg = selected?.image || p.firstImageRaw || (p.images && p.images[0]) || '';
  const img = shopifyResize(rawImg, 1000);
  // Lien créateur si le designer a une page (même règle que produit.html : slug connu)
  // → +maillage interne crawlable vers les 247 pages créateur (2ᵉ levier de l'audit).
  const dslug = nav.navigation.designerSlug(p.designer, getDesigners());
  const designerEl = !p.designer ? ''
    : dslug
      ? '<a class="pdp__designer pdp__designer--link" href="/produits.html?designer=' + encodeURIComponent(dslug) + '">' + ogEscape(p.designer) + '</a>'
      : '<span class="pdp__designer">' + ogEscape(p.designer) + '</span>';
  return '<div class="pdp">'
    + '<div class="pdp__gallery"><div class="pdp__main-wrap" style="aspect-ratio:1/1">'
    + (img ? '<img class="pdp__main" src="' + ogEscape(img) + '" alt="' + ogEscape(p.name || '') + '" width="1000" height="1000" fetchpriority="high" decoding="async" />' : '')
    + '</div></div>'
    + '<div class="pdp__info">'
    + (p.brand ? '<a class="pdp__brand" href="' + ogEscape(nav.navigation.productBrandDestination(p, sourceURL, nav.navigationRules)) + '">' + ogEscape(p.brand) + '</a>' : '')
    + '<h1 class="pdp__name">' + ogEscape(p.name || 'Produit') + '</h1>'
    + designerEl
    + '<div class="pdp__price">' + nav.priceLabelS(p) + '</div>'
    + '</div>'
    + specAccordionSsr(p)   // dans la grille : description et caractéristiques sous la photo, à gauche (19 novembre 2026)
    + '</div>';
}
// SEO/SSR · Hero créateur (nom + bio + portrait) injecté dans [data-designer-hero]
// (miroir de renderDesignerHero, hors bloc « Édité par »). Le module le remplace ensuite.
function designerHeroSsr(d: Designer): string {
  const photo = d.photo
    ? '<picture><source type="image/webp" srcset="' + ogEscape(String(d.photo).replace(/\.jpg$/, '-640.webp')) + '" /><img class="designer-hero__photo" src="' + ogEscape(d.photo) + '" width="640" height="800" alt="' + ogEscape(d.name || '') + '" fetchpriority="high" /></picture>'
    : '';
  const bio = d.bio ? '<p class="designer-hero__bio">' + ogEscape(d.bio) + '</p>' : '';
  return '<div class="designer-hero">' + photo
    + '<div class="designer-hero__body">'
    + '<h1 class="designer-hero__name serif">' + ogEscape(d.name || '') + '</h1>'
    + bio + '</div></div>';
}
// SEO/SSR · Index MARQUES crawlable : rend les vraies cartes marque (lien + logo + nom)
// dans [data-brandgrid] à la place des squelettes, avec les liens de getActiveBrands.
// Le navigateur conserve ces cartes sans les recréer.
async function injectBrandsIndex(html: string): Promise<string> {
  const [{ brandCardHTML }, { hasBrandLogo }] = await Promise.all([import('../../v3/brand-card.mjs'), import('../../v3/brand-logos.mjs')]);
  const active = await getActiveBrands();
  const brands = (active || []).slice().sort((a, b) => a.name.localeCompare(b.name, 'fr', { sensitivity: 'base' }));
  if (!brands.length) return html;
  const version = (process.env.VERCEL_GIT_COMMIT_SHA || '').slice(0, 7) || 'dev';
  // Logo absent du dépôt → la carte affiche le nom sans demander un fichier qui répondrait 404 (audit du 20 octobre 2026).
  const cards = brands.map(b => brandCardHTML(hasBrandLogo(b.slug) ? b : { ...b, logo: null }, { imageUrl: url => `${url}?v=${encodeURIComponent(version)}` })).join('');
  // Bloc squelette exact (4 lignes) → on remplace juste le contenu, on garde </div>.
  const skelBlock = '<div class="brandgrid" data-brandgrid>\n'
    + Array(4).fill('      <div class="brandcard"><div class="pcard__skel" style="aspect-ratio:1/1"></div></div>').join('\n');
  html = html.replace(skelBlock, () => '<div class="brandgrid" data-brandgrid data-ssr="1">\n      ' + cards);
  html = html.replace('<span class="plp-count" data-brand-count></span>', () => '<span class="plp-count" data-brand-count>' + brands.length + ' marques</span>');
  return html;
}
// Créateurs qui portent au moins un produit publié (tags de l'index commun du catalogue).
// null si l'index est indisponible : l'appelant garde alors la liste complète.
async function activeDesignerSlugs({ patient = false }: { patient?: boolean } = {}): Promise<Set<string> | null> {
  let tags: Set<string>;
  try { tags = new Set((await getCatalogIndex({ patient })).products.flatMap(p => p.card.tags || [])); }
  catch (e) { console.warn('[designers] index', errorMessage(e)); return null; }
  return new Set(getDesigners()
    .filter(d => d && d.slug && !d.hidden && (d.tags?.length ? d.tags : [d.slug]).some(t => tags.has(t)))
    .map(d => d.slug));
}
// SEO/SSR · Index DESIGNERS crawlable : featured + annuaire A-Z (noms + liens ?designer=).
// Seuls les créateurs qui ont des produits en ligne y figurent (décision du 1er octobre) ;
// une fiche réapparaît d'elle-même quand un de ses produits revient.
// `brands` (marques actives) : une marque retirée du site (Carl Hansen & Søn, Pastoe…) n'apparaît plus
// sous un créateur — son lien menait à un catalogue vide (audit mobile du 21 octobre 2026).
function injectDesignersIndex(html: string, active: ReadonlySet<string> | null, brands: readonly ActiveBrand[] | null = null): string {
  const shownBrand = brands ? new Set(brands.map((b) => b.name.toLowerCase())) : null;
  const esc = ogEscape;
  const ALPHA = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');
  const FOLD: Record<string, string> = { 'Ø':'O','Œ':'O','Æ':'A','Å':'A','Ł':'L','Đ':'D','Þ':'T','ẞ':'S' };
  const bucketOf = (d: Designer): string => {
    let ch = (d.sortKey || d.name || '').trim().charAt(0).toUpperCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
    ch = FOLD[ch] || ch;
    return /[A-Z]/.test(ch) ? ch : '#';
  };
  const brandsHTML = (d: Designer): string => (d.brands || []).filter(b => !shownBrand || shownBrand.has(String(b).toLowerCase())).map(b => '<a href="' + esc(nav.navigation.brandHref(b, nav.navigationRules)) + '">' + esc(b) + '</a>').join('<span class="designer-card__brand-sep" aria-hidden="true"> · </span>');
  const photoHTML = (d: Designer): string => d.photo
    ? '<picture><source type="image/webp" srcset="' + esc(String(d.photo).replace(/\.jpg$/, '-640.webp')) + '" /><img class="designer-card__photo" src="' + esc(d.photo) + '" width="640" height="800" alt="' + esc(d.name) + '" loading="lazy" /></picture>'
    : '<div class="designer-card__photo" aria-hidden="true"></div>';
  const featuredCardHTML = (d: Designer): string => '<article class="designer-card designer-card--lg" id="' + esc(d.slug) + '">'
    + photoHTML(d) + '<h3 class="designer-card__name">' + esc(d.name) + '</h3>'
    + '<div class="designer-card__brands">' + brandsHTML(d) + '</div>'
    + '<a class="designer-card__link" href="/produits.html?designer=' + encodeURIComponent(d.slug) + '" aria-label="Voir les pièces ' + (/^[aeiouyàâéèêîôû]/i.test(d.name) ? 'd’' : 'de ') + esc(d.name) + '"></a></article>';

  const all = getDesigners().filter((d) => !d.hidden && (!active || active.has(d.slug)));
  all.sort((a, b) => (a.sortKey || a.name).localeCompare(b.sortKey || b.name, 'fr', { sensitivity: 'base' }));
  if (!all.length) return html;
  const featured = all.filter((d) => d.featured);
  const featuredSlugs = new Set(featured.map((d) => d.slug));
  const featHtml = featured.map(featuredCardHTML).join('');

  // Deux créateurs de même nom de famille (Aino et Alvar Aalto) : nom complet pour les distinguer.
  const keyCount: Record<string, number> = {};
  for (const d of all) { const k = (d.sortKey || d.name).toLowerCase(); keyCount[k] = (keyCount[k] || 0) + 1; }
  const azLabel = (d: Designer): string => (keyCount[(d.sortKey || d.name).toLowerCase()] ?? 0) > 1 ? d.name : (d.sortKey || d.name);
  const groups: Record<string, Designer[]> = {};
  for (const d of all) { const k = bucketOf(d); (groups[k] = groups[k] || []).push(d); }
  const bar = ALPHA.map((L) => groups[L]
    ? '<a class="az-bar__letter" href="#letter-' + L + '">' + L + '</a>'
    : '<span class="az-bar__letter is-empty" aria-hidden="true">' + L + '</span>');
  if (groups['#']) bar.push('<a class="az-bar__letter" href="#letter-num">#</a>');
  const letters = Object.keys(groups).sort((a, b) => a === '#' ? 1 : b === '#' ? -1 : a.localeCompare(b, 'fr'));
  const idxHtml = letters.map((L) => {
    const anchor = L === '#' ? 'letter-num' : 'letter-' + L;
    const names = (groups[L] ?? []).map((d) => {
      const id = featuredSlugs.has(d.slug) ? '' : ' id="' + esc(d.slug) + '"';
      return '<li class="az-name"' + id + '><a href="/produits.html?designer=' + encodeURIComponent(d.slug) + '">' + esc(azLabel(d)) + '</a></li>';
    }).join('');
    return '<div class="az-group"><h3 class="az-letter" id="' + anchor + '">' + L + '</h3><ul class="az-names">' + names + '</ul></div>';
  }).join('');

  html = html.replace('<div class="designer-grid" data-featured-grid></div>', () => '<div class="designer-grid" data-featured-grid>' + featHtml + '</div>');
  html = html.replace('<nav class="az-bar" data-az-bar aria-label="Index alphabétique des designers"></nav>', () => '<nav class="az-bar" data-az-bar aria-label="Index alphabétique des designers">' + bar.join('') + '</nav>');
  html = html.replace('<div class="az-index" data-az-index></div>', () => '<div class="az-index" data-az-index>' + idxHtml + '</div>');
  html = html.replace('<span class="plp-count" data-designer-count></span>', () => '<span class="plp-count" data-designer-count>' + all.length + ' designers</span>');
  return html;
}
// SEO/SSR · Remplit les 2 rails produits de l'accueil (Nouveautés + Nos recommandations)
// à la place des squelettes. Miroir de loadRows (main.js) : même flux paginé, tranches
// séquentielles [0..4] puis [4..8], filtrées sur p.image. Réutilise plpCardSsr ; le module
// JS repeint ensuite (host.innerHTML) → hydratation, 0 doublon. Conteneurs distingués par
// data-sort="new" (Nouveautés) vs sans (Nos recommandations).
const HOME_SKEL = "<div class=\"pcard\"><div class=\"pcard__skel\"></div></div><div class=\"pcard\"><div class=\"pcard__skel\"></div></div><div class=\"pcard\"><div class=\"pcard__skel\"></div></div><div class=\"pcard\"><div class=\"pcard__skel\"></div></div>";
function injectHomeRails(html: string, { nouveautes, selection }: { nouveautes: readonly Product[]; selection: readonly Product[] }): string {
  const render = (arr: readonly Product[]): string => arr.map(p => plpCardSsr(p)).filter(Boolean).join('');
  const r1 = render(nouveautes), r2 = render(selection);
  if (r1) html = html.replace(
    '<div class="prow prow--4" data-products data-count="4" data-sort="new">\n      ' + HOME_SKEL,
    () => '<div class="prow prow--4" data-products data-count="4" data-sort="new">\n      ' + r1);
  if (r2) html = html.replace(
    '<div class="prow prow--4" data-products data-count="4">\n      ' + HOME_SKEL,
    () => '<div class="prow prow--4" data-products data-count="4">\n      ' + r2);
  return html;
}
async function sendSearchPage(req: Request, res: Response): Promise<Response> {
  const [,view]=await Promise.all([chromeReady,searchViewReady,navigationReady]);let data: Awaited<ReturnType<typeof getSearchPage>> & { error?: boolean };
  try {data=await getSearchPage(req.query);}
  catch(error) {console.warn('[search-page]',errorMessage(error));data={...searchCatalog([],req.query),error:true};res.status(503);}
  let html=renderSearchPage(renderPage('produits.html'),data,view,plpCardSsr);
  html=listingNavigation(html,req);
  html=renderWithOg(html,{title:siteTitle('Votre recherche'),description:'Trouvez votre pièce de design par finition, dimensions, capacité et budget.',url:ORIGIN+data.resultsUrl,image:OG_DEFAULT});
  html=html.replace('</head>','<meta name="robots" content="noindex,follow">\n</head>');
  return res.set('Cache-Control','no-store').send(injectChrome(html,'produits.html'));
}
// « Filtré » = hors de l'index : tout filtre, ou un tri autre que celui de la page (Promotions ouvre sur « plus forte remise »).
function isFilteredState(state: FilterState, scope: { defaultSort?: string } | null = null): boolean {
  return Boolean(state.q || state.category.length || state.brand.length > 1 || state.color.length || state.material.length || state.usage.length || state.feature.length || state.stock || state.tag || state.sort !== (scope?.defaultSort || 'pop') || state.discount || state.min !== null || state.max !== null || state.seat_min !== null || state.seat_max !== null);
}
async function familyScopeHTML(req: Request, scope: PageScope, data: CatalogData, view: CatalogView): Promise<{ html: string; page: string }> {
  const handle = scope.handle;
  const rich = FAMILLES_RICHES[handle];
  if (rich) {
    let html = renderPage(rich);
    if (handle === 'sieges') {
      const results = await Promise.allSettled(seatingIcons.handles.map(getProductByHandle));
      const items = results.flatMap(result => result.status === 'fulfilled' && result.value ? [result.value] : []);
      html = renderSeatingPage(html, items, items.map(p => plpCardSsr(p, req.originalUrl)).filter(Boolean).join(''));
    }
    return { html: renderFamilyCatalog(html, data, view, plpCardSsr), page: rich };
  }
  const featuredResults = await Promise.allSettled((families[handle]?.featured?.handles || []).map(getProductByHandle));
  const featuredItems = featuredResults.flatMap(result => result.status === 'fulfilled' && result.value && isTable(result.value) && !isOutdoor(result.value) ? [result.value] : []);
  // « Les icônes » : mêmes règles que le navigateur (family-policy.mjs), lues dans l'index.
  let iconCards: string | null = null;
  try {
    const [index, { isFamilyIcon }] = await Promise.all([getCatalogIndex(), import('../../v3/family-policy.mjs')]);
    const inFamily = new Set(index.members[handle] || []);
    iconCards = index.products.filter(p => inFamily.has(p.card.id) && isFamilyIcon(p.card)).slice(0, 30).map(p => plpCardSsr(p.card, req.originalUrl)).join('');
  } catch { /* le navigateur les chargera */ }
  const html = renderFamilyPage(renderPage('family-page.html'), handle, {
    featuredItems, featuredCards: featuredItems.map(p => plpCardSsr(p, req.originalUrl)).filter(Boolean).join(''), cards: ' ', iconCards,
  });
  return { html: renderFamilyCatalog(html, data, view, plpCardSsr), page: 'family-page.html' };
}
async function catalogueScopeHTML(req: Request, data: CatalogData, view: CatalogView): Promise<{ html: string; page: string }> {
  const results = await Promise.allSettled(catalogLanding.icons.handles.map(getProductByHandle));
  const iconItems = results.flatMap(result => result.status === 'fulfilled' && result.value ? [result.value] : []);
  let html = renderChairCatalog(renderPage('produits.html'), data, view, plpCardSsr);
  html = renderCatalogLanding(html, { iconItems, iconCards: iconItems.map(p => plpCardSsr(p, req.originalUrl)).filter(Boolean).join('') });
  // Même titre que le navigateur (« Mobilier · HAY » quand une marque est choisie).
  html = html.replace(/(<h1 class="fam-hero__title" id="catalogue-title" data-plp-title data-context>)[^<]*(<\/h1>)/, (_: string, open: string, close: string) => open + ogEscape(pageTitle(data)) + close);
  return { html: markCatalogueSection(html), page: 'produits.html' };
}
// Carte cadeau Shopify publiée (isGiftCard), si elle existe dans l'index : la page cadeaux la propose.
async function giftCardCard() {
  const index = await getCatalogIndex();
  return index.products.find(p => p.card.giftCard)?.card || null;
}
// Données structurées CollectionPage : nom, description, marque éventuelle et premières pièces de la grille.
function injectCollectionPageLd(html: string, { scope, data, url, title, description }: { scope: PageScope; data: CatalogData; url: string; title: string; description: string }): string {
  const name = String(title || scope.label || '').replace(/\s*[·|—-]\s*Mikado Deco\s*$/, '');
  const items = (data.items || []).filter(p => p && p.handle).slice(0, 24);
  const ld = {
    '@context': 'https://schema.org',
    '@type': 'CollectionPage',
    name,
    description,
    url,
    inLanguage: 'fr-BE',
    isPartOf: { '@type': 'WebSite', name: 'Mikado Deco', url: ORIGIN + '/' },
    ...(scope.kind === 'collection' && scope.collectionKind === 'brand' ? { about: { '@type': 'Brand', name: scope.label || name } } : {}),
    ...(items.length ? { mainEntity: { '@type': 'ItemList', numberOfItems: data.total, itemListElement: items.map((p, i) => ({ '@type': 'ListItem', position: i + 1, url: ORIGIN + '/produit.html?handle=' + encodeURIComponent(p.handle), name: p.name })) } } : {}),
  };
  const json = JSON.stringify(ld).replace(/</g, '\\u003c');
  return html.replace('</head>', () => '<script type="application/ld+json" id="collection-page">' + json + '</script>\n</head>');
}
// Retourne false quand la page doit reprendre sa liste d'origine (index indisponible).
async function sendScopeCatalog(req: Request, res: Response, scope: PageScope): Promise<boolean> {
  await Promise.all([chromeReady,navigationReady]);
  const view: CatalogView = await chairViewReady;
  let data: CatalogData;
  try { data = await getScopePage(scope, req.query); }
  catch(error) {
    console.warn('[catalog]',scope.handle,errorMessage(error));
    if (scope.fallback === 'legacy') return false;
    data = {scope,...filterCatalog([],req.query),error:true};
  }
  // Catalogue filtré sur une seule marque : la page de la marque est l'URL à indexer.
  const [onlyBrand] = data.state.brand;
  const brandPage = scope.kind === 'catalogue' && onlyBrand !== undefined && data.state.brand.length === 1 && data.state.page === 1 && !isFilteredState(data.state, scope)
    && nav.navigationRules.collections[onlyBrand]?.kind === 'brand' ? '/collections/' + onlyBrand : null;
  const url = ORIGIN + (brandPage || view.scopeURL(scope,data.state));
  const brandName = data.state.brand.length===1 ? data.facets.brand.find(b=>b.value===data.state.brand[0])?.label : '';
  let html: string, page = 'produits.html', photo: { img: string } | null = null;
  if (scope.kind === 'family') ({ html, page } = await familyScopeHTML(req, scope, data, view));
  else if (scope.kind === 'catalogue') ({ html, page } = await catalogueScopeHTML(req, data, view));
  else if (scope.kind === 'designer') {
    // Même présentation que la page créateur d'origine : portrait et biographie.
    const fixed = scope.fixed.designer;
    const designer = getDesigners().find(d => d.slug === fixed);
    html = renderChairCatalog(renderPage('produits.html'),data,view,plpCardSsr)
      .replace('<html lang="fr" class="plp-collection"', '<html lang="fr" class="plp-designer"')
      // Le bandeau générique est masqué sur une page créateur : son titre ne doit pas doubler le H1 du portrait.
      .replace(/<h1 data-plp-title data-context>([^<]*)<\/h1>/, '<p data-plp-title data-context>$1</p>')
      // Le portrait porte le nom sur chaque page : pas de titre compact (vide et doublon dès la page 2).
      .replace(/<div class="chair-catalog__compact wrap">[\s\S]*?<\/div>/, '')
      .replace('<div class="wrap" data-designer-hero></div>', () => '<div class="wrap" data-designer-hero>' + (designer ? designerHeroSsr(designer) : '') + '</div>');
    photo = designer?.photo ? { img: designer.photo } : null;
  }
  else if (scope.kind === 'gifts') {
    // Idées cadeaux (ADR 0016) : grille filtrable + tranches de budget, rubriques et repères de saison.
    const hero = getCollectionHero(scope.handle);
    photo = hero;
    // Les tuiles (tranches, rubriques) comptent la page SANS filtre : elles restent visibles quand un filtre est actif.
    const [counts, giftCard, base] = await Promise.all([
      getScopeBandCounts(scope, giftBands).catch(() => []),
      giftCardCard().catch(() => null),
      isFilteredState(data.state, scope) ? getScopePage(scope, {}).catch(() => null) : null,
    ]);
    html = renderGiftsPage(injectCollectionHero(renderChairCatalog(renderPage('produits.html'),data,view,plpCardSsr),hero), data, { counts, giftCard, rubrics: (base || data).facets?.category });
  }
  else if (scope.kind === 'promotions') {
    // Promotions (ADR 0018) : familles en promotion et tranches de remise au-dessus de la grille, comptes réels.
    const hero = getCollectionHero(scope.handle);
    photo = hero;
    const bands = scope.discountBands || [];
    const [tiles, counts] = await Promise.all([getScopeFamilyTiles(scope).catch(() => []), getScopeDiscountCounts(scope, bands).catch(() => [])]);
    html = renderPromotionsPage(injectCollectionHero(renderChairCatalog(renderPage('produits.html'),data,view,plpCardSsr),hero), data, { tiles, bands, counts });
  }
  else {
    const hero = getBrandHero(scope.handle, { includeCandidates: BRAND_HERO_REVIEW }) || getCollectionHero(scope.handle);
    photo = hero;
    html = brandBanner(injectCollectionHero(renderChairCatalog(renderPage('produits.html'),data,view,plpCardSsr),hero), scope.handle);
    if (scope.kind === 'collection' && scope.collectionKind === 'brand' && data.state.page === 1 && !isFilteredState(data.state, scope) && !data.error) html = injectBrandAbout(html, scope.handle, (await getBrandEditorial())[scope.handle]);
  }
  const image = scope.kind === 'family' ? absUrl(families[scope.handle]?.hero || (scope.handle === 'sieges' ? '/images/familles/assises/hero.webp' : '/images/familles/jardin/1.webp'))
    : scope.kind === 'catalogue' ? catalogLanding.hero.image
    : photo?.img ? absUrl(photo.img) : OG_DEFAULT;
  // Marques, gammes et sélections : description Shopify de la collection, comme avant.
  const editorial = scope.kind === 'collection' ? data.collection?.description : scope.kind === 'designer' ? scope.ogDescription : '';
  const { title, description } = seoMeta(scope, data, { brandName, editorial: editorial ? ogDesc(editorial) : '' });
  html = renderWithOg(html,{title,description,image,url});
  html = listingNavigation(html,req,{title:['catalogue','designer'].includes(scope.kind) ? undefined : scope.label,brandName});
  // CollectionPage (session marketing, 25 novembre 2026) : page de collection ou de marque, 1re page sans filtre.
  if (!data.error && data.total && !isFilteredState(data.state, scope) && scope.kind !== 'catalogue') html = injectCollectionPageLd(html, { scope, data, url, title, description });
  if (data.error) {
    html = html.replace(view.emptyState(scope),`<p class="plp-empty">${ogEscape(scope.unavailable)} <a href="${ogEscape(req.originalUrl)}">Réessayer</a>.</p>`);
    res.status(503).set({'Cache-Control':'no-store','Retry-After':'60'});
  } else {
    // Filtres, ou sélection sans aucun modèle (créateur ou collection vide) : hors de l'index.
    if(isFilteredState(data.state, scope) || !data.total) { res.set('X-Robots-Tag','noindex, follow'); html = html.replace('</head>','<meta name="robots" content="noindex,follow">\n</head>'); }
    // Page cachable à l'edge : 2 min servies telles quelles, puis l'ancienne page reste servie
    // pendant que l'edge la régénère en arrière-plan (jusqu'à 24 h). Le prix et le stock sont
    // reconfirmés au panier (/api/cart/preview, no-store) : la fraîcheur à la seconde ici ne
    // protégeait de rien et coûtait 1 à 2 s de rendu à chaque visite. Pages filtrées : 1 min.
    res.set('Cache-Control', isFilteredState(data.state, scope)
      ? 'public, s-maxage=60, stale-while-revalidate=3600'
      : 'public, s-maxage=120, stale-while-revalidate=86400');
  }
  res.set('Content-Type', 'text/html; charset=utf-8');
  res.send(injectChrome(html,page));
  return true;
}

export { activeDesignerSlugs, designerHeroSsr, injectBrandsIndex, injectDesignersIndex, injectHomeRails, injectNuancier, pdpReady, pdpServed, pdpSsrBlock, sendScopeCatalog, sendSearchPage };
