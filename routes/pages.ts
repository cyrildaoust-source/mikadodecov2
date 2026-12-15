// Routes HTML : fiche produit, collections, catalogue, pages statiques servies avec le chrome.
// Extrait de server.js (phase 1 du plan d'architecture, octobre 2026) — code déplacé, pas réécrit.
import express, { type Request, type Response } from 'express';
const router = express.Router();
import fs from 'node:fs';
import path from 'node:path';
import { isCatalogLanding, landing as catalogLanding, renderCatalogLanding } from '../lib/catalog-landing.ts';
import { brandName } from '../lib/collection-brand.ts';
import { brandHero as getBrandHero, collectionHero as getCollectionHero, imageAtWidth, injectCollectionHero, photoStyle } from '../lib/editorial-media.ts';
import { PAGE_SIZE as FAMILY_PAGE_SIZE, families, renderFamilyPage, renderSeatingPage, seatingIcons } from '../lib/family-pages.ts';
import { CATALOGUE as CATALOGUE_SCOPE, designerPageFor, filterScope } from '../lib/filter-scopes.ts';
import { productJsonLd } from '../lib/product-jsonld.ts';
import { shopifyFetch } from '../lib/shopify/client.ts';
import { isOutdoor, isTable } from '../lib/table-collections.ts';
import productVariant from '../v3/product-variant.js';   // module partagé avec le navigateur (UMD)
const { selectInitialVariant } = productVariant;
import { bucket } from '../lib/cache.ts';
import { errorMessage, isRecord, queryText } from '../lib/guards.ts';
import type { Product } from '../lib/shopify/product-mapper.ts';
import type { PageInfo } from '../lib/shopify/types.ts';
import type { Redirect } from '../lib/redirections.ts';
import type { Family } from '../lib/family-pages.ts';
import type { HeroView } from '../lib/editorial-media.ts';
import { isPageScope } from '../lib/filter-scopes.ts';
import { BRAND_COLLECTION_ALIASES, BRAND_HERO_REVIEW, CAMPAIGN_COLLECTIONS, COLLECTION_ALIASES, COLLECTION_TEXTS, FAMILLES_RICHES, INTERNAL_COLLECTION, NEXT_PAGES, OG_DEFAULT, ORIGIN, resolveSsrRel } from '../lib/config.ts';
import { renderPage } from '../lib/render/layout.ts';
import { listingTitle, pageTitle, productTitle } from '../lib/render/seo.ts';
import { brandText, injectBrandAbout } from '../lib/brand-texts.ts';
import { getDesigners } from '../lib/designers.ts';
import { V3_DIR } from '../lib/paths.ts';
import { htmlToMarkdown, sendMarkdown, wantsMarkdown } from '../lib/render/agents.ts';
import { chromeReady, injectChrome, send404Shell, sendGonePageShell, sendGoneShell, sendProduitTemplate, sendProduitsTemplate } from '../lib/render/chrome.ts';
import { CACHE_CONTROL as REDIRECT_CACHE_CONTROL, lookupRedirect, redirectTarget } from '../lib/redirections.ts';
import { brandBanner, canRenderInitialGrid, contentPageTrail, injectNavigation, listingNavigation, listingPagination, nav, navigationReady, plpCardSsr } from '../lib/render/navigation.ts';
import { absUrl, ogCache, ogDesc, ogEscape, renderWithOg, temporaryUnavailable } from '../lib/render/og.ts';
import { activeDesignerSlugs, designerHeroSsr, injectBrandsIndex, injectDesignersIndex, injectHomeRails, injectNuancier, pdpReady, pdpServed, pdpSsrBlock, sendScopeCatalog, sendSearchPage } from '../lib/render/pages.ts';
import { homeGiftsHTML } from '../lib/render/gifts.ts';
import * as blackMonth from '../lib/black-month.ts';
import { heroHTML as blackMonthHero, pageMainHTML as blackMonthMain, piecesHTML as blackMonthPieces } from '../lib/render/black-month.ts';
import { blackMonthHomeCache, getBlackMonth, getBlackMonthHome } from '../lib/services/black-month.ts';
import { collectionProductsFor, getActiveBrands, getCollectionProducts, getCollections, getHomeRails, getProductByHandle, getProductsPage } from '../lib/services/catalog.ts';

// ─── SEO · 301 /products/<handle> → /produit.html?handle=<handle> ─────────────
// Les pages de l'online store Shopify (shop.mikadodeco.be) canonisent vers le domaine
// primaire en gardant LEUR structure d'URL Shopify : www.mikadodeco.be/products/<handle>.
// Or ce site headless sert les fiches sur /produit.html?handle=<handle> → sans cette
// redirection, la canonique tombe sur un 404 = cul-de-sac SEO (le shop est noindex ET sa
// cible canonique est morte). On redirige en UN SEUL saut vers la vraie fiche, handle
// préservé. Un handle inexistant → 301 → /produit.html qui renvoie un VRAI 404
// (send404Shell), donc pas de soft-404. Redirect RELATIF (fonctionne sur www + Preview).
// Placé AVANT le catch-all app.get(/.*/). Les collections Shopify canonisent déjà vers
// /collections/<handle> qui EXISTE ici (route ci-dessous) → rien à faire pour elles.
// Table des redirections des anciennes fiches (ADR 0014) : 301 vers la fiche publiée (ou le chemin
// indiqué), 410 pour une fiche retirée. Ne s'applique JAMAIS à un handle qui a une fiche publiée.
// Fiche dont seul le handle est demandé (ancien lien par identifiant).
type ProductHandleResponse = { node: { handle?: string | null } | null };
const productHandleCache = bucket<ProductHandleResponse>('product-handle:');
// Liste lue dans Shopify pour une collection ; la page d'une marque porte aussi son nom.
type CollectionListing = { items: Product[]; pageInfo?: PageInfo | null; brand?: { slug: string; name: string } };
// Ce que la page reprend d'une collection Shopify, d'une campagne ou d'une famille.
type ListingSource = { name: string; description?: string; image?: string | null; hasProducts?: boolean | null };
type ListingFamily = Pick<Family, 'title' | 'hero'> & Partial<Pick<Family, 'description' | 'brands' | 'heroAlt' | 'heroPosition' | 'heroMobilePosition'>>;
// Paramètres texte de la requête, dans leur ordre (les tableaux et objets sont laissés de côté).
const textParams = (query: Request['query']): [string, string][] => Object.entries(query).filter((entry): entry is [string, string] => typeof entry[1] === 'string');
// Une promesse, ou null passé le délai.
const within = <T>(promise: Promise<T>, ms: number): Promise<T | null> => Promise.race([promise, new Promise<null>(resolve => setTimeout(resolve, ms, null))]);
function applyRedirect(res: Response, entry: Redirect) {
  if (entry.status === 410) return sendGoneShell(res);
  res.set('Cache-Control', REDIRECT_CACHE_CONTROL);
  return res.redirect(301, redirectTarget(entry));
}
router.get('/products/:handle', async (req, res) => {
  await navigationReady;
  const handle = String(req.params.handle || '');
  // Ancien handle de la table : un seul saut vers sa cible, à condition qu'aucune fiche publiée ne
  // porte ce handle (on ne consulte Shopify que pour les handles de la table). Au moindre doute
  // (Shopify indisponible) : le saut d'avant, et /produit.html tranche.
  const entry = lookupRedirect(handle);
  if (entry) {
    let published = true;
    try { published = Boolean(await getProductByHandle(handle)); } catch { /* doute → pas de redirection de table */ }
    if (!published) return applyRedirect(res, entry);
  }
  res.redirect(301, nav.navigation.productHref({ handle }, nav.navigation.sourceSelection(new URL(req.originalUrl, ORIGIN)), queryText(req.query.variant)) || '/produits.html');
});
// ─── Fiche produit : /produit.html?handle=<handle> (B7) ─
router.get('/produit.html', async (req, res) => {
  const handle = queryText(req.query.handle);
  if (!handle && req.query.id) {
    await navigationReady;
    const id = String(req.query.id).match(/^(?:gid:\/\/shopify\/Product\/)?([0-9]+)$/)?.[1];
    if (!id) return send404Shell(res, 'produit.html');
    try {
      const data = await productHandleCache.cached(id, () => shopifyFetch<ProductHandleResponse>(
        'query ProductHandle($id: ID!) { node(id: $id) { ... on Product { handle } } }',
        { id: 'gid://shopify/Product/' + id }
      ));
      if (!data.node?.handle) return send404Shell(res, 'produit.html');
      return res.redirect(301, nav.navigation.productHref({ handle: data.node.handle }, nav.navigation.sourceSelection(new URL(req.originalUrl, ORIGIN)), queryText(req.query.variant)));
    } catch { return temporaryUnavailable(res).send('Cette fiche est momentanément indisponible. Veuillez réessayer.'); }
  }
  if (!handle) return send404Shell(res, 'produit.html');   // aucune fiche demandée
  try {
    await Promise.all([chromeReady, navigationReady, pdpReady]);
    const product = await getProductByHandle(handle);
    // Miss stable (produit inexistant/dépublié) : on cache aussi le repli pour
    // ne pas ré-invoquer la fonction à chaque bot. (Les erreurs Shopify partent
    // dans le catch ci-dessous, sans cache.)
    if (!product) {                                        // aucune fiche publiée → la table décide (ADR 0014), sinon 404
      const entry = lookupRedirect(handle);
      return entry ? applyRedirect(res, entry) : send404Shell(res, 'produit.html');
    }

    const name     = product.name || 'Produit';
    const brand    = product.brand || '';
    const designer = product.designer || '';
    const title = productTitle(product);                      // title_tag Shopify, sinon « Nom — Marque | Mikado Deco »
    const description = ogDesc(product.seoDescription || product.description ||
      `${name}${brand ? ' — ' + brand : ''}. `
      + (designer ? `Dessiné par ${designer}. ` : '')
      + 'Pièce design à voir en boutique à Uccle, livraison en Belgique.');
    // Aperçu de partage (WhatsApp, Messenger, Facebook…) : première image produit au format
    // 1200×630, posée sur un fond blanc (pad_color). Les packshots détourés sont des PNG
    // transparents, que plusieurs messageries affichent sur fond noir. Repli og-default.
    // Un lien partagé avec ?variant= montre la photo de CE coloris (même règle que la fiche).
    const ldVariant = selectInitialVariant(product.variants, { requestedId: new URL(req.originalUrl, ORIGIN).searchParams.get('variant'), coverUrl: product.image || product.firstImageRaw, fallback: false });
    const raw = String(ldVariant?.image || '').replace(/[?&]width=\d+&format=webp$/, '') || product.firstImageRaw || '';
    const image = raw ? raw + (raw.includes('?') ? '&' : '?') + 'width=1200&height=630&pad_color=ffffff' : OG_DEFAULT;
    const url = ORIGIN + '/produit.html?handle=' + encodeURIComponent(handle);

    const html = renderPage('produit.html', { title, description, image, url, ogType: 'product', imageSize: raw ? [1200, 630] : null, imageAlt: brand ? `${name} — ${brand}` : name });
    // SEO · Product JSON-LD en SSR (remplace l'IIFE JS de produit.html) — un seul
    // schéma, visible des crawlers sans exécution JS. Prix/dispo depuis le produit.
    // L'offre décrit la variante affichée (URL ?variant= ou photo de couverture),
    // comme le bloc SSR : même prix, même prix barré et même disponibilité.
    // Données structurées : la photo carrée d'origine (Google Shopping), pas l'aperçu 1200×630.
    const ld = productJsonLd(product, ldVariant, { url, image: raw ? raw + (raw.includes('?') ? '&' : '?') + 'width=1200' : OG_DEFAULT, seller: 'Mikado Deco' });
    // Prix de l'aperçu de partage (og:type product), celui des données structurées.
    const sharePrice = ld.offers.price ? `<meta property="product:price:amount" content="${ogEscape(ld.offers.price)}" />\n<meta property="product:price:currency" content="EUR" />\n` : '';
    const ldTag = `<script type="application/ld+json">` + JSON.stringify(ld).replace(/</g, '\\u003c') + `</script>`
      ;
    let out = html.replace('</head>', () => sharePrice + ldTag + '\n</head>');
    out = injectNavigation(out, nav.navigation.productTrail(product, new URL(req.originalUrl, ORIGIN), nav.navigationRules), url, nav.navigation.sourceSelection(new URL(req.originalUrl, ORIGIN)));
    // SSR lot 1 · contenu produit (nom/prix/dispo) à la place du squelette → crawlable sans JS.
    const sourceURL = new URL(req.originalUrl, ORIGIN);
    const served = pdpServed(product, sourceURL);
    if (served) {
      const ssrKey = handle + '|' + (sourceURL.searchParams.get('variant') || '');
      out = out.replace('<div data-pdp>', () => `<div data-pdp data-ssr="${ogEscape(ssrKey)}">`)
        .replace(/<!--PDP-SSR-START-->[\s\S]*?<!--PDP-SSR-END-->/, () => served.html)
        .replace('</body>', () => '<script type="application/json" id="product-initial">' + JSON.stringify(served.data).replace(/</g, '\\u003c') + '</script>\n</body>');
    } else {
      out = out.replace(/<!--PDP-SSR-START-->[\s\S]*?<!--PDP-SSR-END-->/, () => pdpSsrBlock(product, sourceURL));
    }
    // SSR chantier 5 · recos « Complétez avec » / « Vous aimerez aussi » crawlables
    // (maillage interne ; piloté par les métafields Search & Discovery — jamais hardcodé).
    const recoSsr = (list: readonly Parameters<typeof plpCardSsr>[0][], grid: string, wrap: string) => {
      const cards = list.map(card => plpCardSsr(card)).filter(Boolean).join('');
      if (!cards) return;
      out = out.replace('<div class="pgrid" ' + grid + '></div>', () => '<div class="pgrid" ' + grid + '>' + cards + '</div>');
      out = out.replace('<section class="section" ' + wrap + ' style="display:none">', () => '<section class="section" ' + wrap + '>');
    };
    recoSsr(product.complementary, 'data-complementary', 'data-complementary-wrap');
    recoSsr(product.sameRange, 'data-range', 'data-range-wrap');
    recoSsr(product.byDesigner, 'data-designer', 'data-designer-wrap');
    if (product.byDesigner?.length && product.designer) out = out.replace('<h2 class="catalogue-head serif" data-designer-title>Du même créateur</h2>', () => '<h2 class="catalogue-head serif" data-designer-title>Autres créations de ' + ogEscape(product.designer) + '</h2>');
    recoSsr(product.related, 'data-related', 'data-related-wrap');
    out = injectChrome(out, 'produit.html');
    ogCache(res);
    return res.send(out);
  } catch (err) {
    console.warn('[og-produit]', errorMessage(err));
    return sendProduitTemplate(temporaryUnavailable(res));
  }
});
// ─── Collection / marque : /collections/<handle> ───────
// Nom + description + image via getCollections() (caché). Image par priorité :
// bandeau de marque qualifié → image Shopify de la collection →
// og-default. Collection inconnue → template générique inchangé (jamais 500).
// Page de l'offre Black Month (lib/black-month.js) : bandeau, grandes pièces et grille de toutes les pièces remisées,
// rendus par le serveur. Les pièces se lisent dans Shopify (15 min de cache) ; au premier appel, 12 s au plus.
async function sendBlackMonthPage(res: Response) {
  await Promise.all([chromeReady, navigationReady]);
  let offer = null;
  try { offer = await within(getBlackMonth(), 12_000); }
  catch (error) { console.warn('[black-month]', errorMessage(error)); }
  const url = ORIGIN + blackMonth.PAGE;
  let html = renderPage('produits.html', { title: pageTitle('Black Month : −20 % sur le mobilier en stock'), description: `Du 10 au ${blackMonth.lastDayLong} 2026, −20 % sur le mobilier de design en stock dès 200 € de mobilier, en boutique à Uccle et en ligne.`, image: blackMonth.config.pageImage + '?width=1200', url });
  html = html.replace('<body>', '<body class="has-topnav">')
    .replace(/<script>[\s\S]*?<\/script>/g, '')
    .replace(/<main id="contenu">[\s\S]*?<\/main>/, () => blackMonthMain(offer))
    .replace(/<script type="module"(?: src="\/pages\/produits\.js")?>[\s\S]*?<\/script>/, '<script type="module" src="/black-month-page.js"></script>');
  res.set('Content-Type', 'text/html; charset=utf-8');
  if (!offer?.pieces?.length) res.set('Cache-Control', 'no-store'); else ogCache(res);
  return res.send(injectChrome(html, 'produits.html'));
}
router.get('/collections/:handle', async (req, res) => {
  const handle = String(req.params.handle || '').toLowerCase();
  if (INTERNAL_COLLECTION.test(handle)) return send404Shell(res, 'produits.html');
  if (handle === blackMonth.config.collection && blackMonth.active()) return sendBlackMonthPage(res);
  if (handle === blackMonth.config.collection && blackMonth.ended()) return res.set('Cache-Control', 'public, s-maxage=3600').redirect(301, '/collections/promotions');
  const designerPage = designerPageFor(handle);
  if (designerPage) return res.set('Cache-Control', 'public, s-maxage=3600').redirect(301, designerPage);
  if (Object.hasOwn(BRAND_COLLECTION_ALIASES, handle)) {
    const query = req.originalUrl.indexOf('?');
    return res.redirect(301, '/collections/' + BRAND_COLLECTION_ALIASES[handle] + (query < 0 ? '' : req.originalUrl.slice(query)));
  }
  if (!req.query.coll) {
    await navigationReady;
    const scope = filterScope(handle);
    // Sans index disponible, familles, Canapés et tables reprennent leur liste d'origine.
    if (scope && isPageScope(scope) && scope.basePath === '/collections/' + handle) {
      if (await sendScopeCatalog(req, res, scope)) return;
      res.locals.scopeFallback = true;
    }
  }
  if (COLLECTION_ALIASES.has(handle)) {
    await navigationReady;
    return res.redirect(301, nav.navigation.selectionURL(req.originalUrl) || '/produits.html');
  }
  const brand = typeof req.query.brand === 'string' ? req.query.brand.trim().toLowerCase() : '';
  // Page famille riche (Jardin/Outdoor…) : sert le template dédié + chrome SSR.
  if (FAMILLES_RICHES[handle] && !brand) {
    try {
      await Promise.all([chromeReady, navigationReady]);
      res.set('Content-Type', 'text/html; charset=utf-8');
      let html = renderPage(FAMILLES_RICHES[handle]);
      if (handle === 'sieges') {
        // Une fiche dépubliée ou en panne ne bloque pas la sélection restante.
        const results = await Promise.allSettled(seatingIcons.handles.map(getProductByHandle));
        const items = results.flatMap(result => result.status === 'fulfilled' && result.value ? [result.value] : []);
        html = renderSeatingPage(html, items, items.map(p => plpCardSsr(p, req.originalUrl)).filter(Boolean).join(''));
        if (results.some(result => result.status === 'rejected')) res.set('Cache-Control', 'no-store');
        else ogCache(res);
      }
      return res.send(injectChrome(listingNavigation(html, req), FAMILLES_RICHES[handle]));
    } catch (e) {
      // Repli sur le gabarit générique ci-dessous, tracé et jamais mis en cache (audit du 20 octobre 2026).
      console.warn('[famille-riche]', handle, errorMessage(e));
      res.set('Cache-Control', 'no-store');
    }
  }
  const familyPage = Object.hasOwn(families, handle) ? families[handle] : undefined;
  if (familyPage && !brand) {
    await Promise.all([chromeReady, navigationReady]);
    const cursor = typeof req.query.cursor === 'string' ? req.query.cursor : '';
    const featuredPromise = Promise.allSettled((familyPage.featured?.handles || []).map(getProductByHandle));
    let payload = null;
    let failed = false;
    try {
      payload = await getCollectionProducts(handle, FAMILY_PAGE_SIZE, cursor || null);
      failed = !payload;
    } catch (error) {
      failed = true;
      console.warn('[family-products]', handle, errorMessage(error));
    }
    const items = payload?.items || [];
    const featuredResults = await featuredPromise;
    const featuredItems = featuredResults.flatMap(result => result.status === 'fulfilled' && result.value && isTable(result.value) && !isOutdoor(result.value) ? [result.value] : []);
    let html = renderFamilyPage(renderPage('family-page.html'), handle, {
      items, pageInfo: payload?.pageInfo || {}, cursor, failed,
      cards: items.map(p => plpCardSsr(p, req.originalUrl)).filter(Boolean).join(''),
      featuredItems, featuredCards: featuredItems.map(p => plpCardSsr(p, req.originalUrl)).filter(Boolean).join(''),
    });
    html = listingNavigation(html, req);
    res.set('Content-Type', 'text/html; charset=utf-8');
    // Ne pas conserver une panne de Shopify dans le cache de la page.
    if (failed) temporaryUnavailable(res);
    else if (featuredResults.some(result => result.status === 'rejected')) res.set('Cache-Control', 'no-store');
    else ogCache(res);
    return res.send(injectChrome(html, 'family-page.html'));
  }
  try {
    await Promise.all([chromeReady, navigationReady]);
    const richFamilies: Record<string, ListingFamily | undefined> = {
      sieges: { title: 'Assises', hero: '/images/familles/assises/hero.webp' },
      outdoor: { title: 'Jardin', hero: '/images/familles/jardin/1.webp' },
    };
    const campaign = CAMPAIGN_COLLECTIONS[handle] || null;
    const pageText = campaign || (Object.hasOwn(COLLECTION_TEXTS, handle) ? COLLECTION_TEXTS[handle] : null) || null;
    const family: ListingFamily | null = (Object.hasOwn(families, handle) ? families[handle] : Object.hasOwn(richFamilies, handle) ? richFamilies[handle] : null) || null;
    const col: ListingSource | null = family ? { name: family.title, description: family.description } : (await getCollections()).find(c => c.handle === handle) || campaign;
    const handleScope = filterScope(handle);
    const collectionScope = handleScope?.kind === 'collection' ? handleScope : null;
    // Marque sans collection Shopify, index indisponible : le catalogue filtré sur la marque, le temps qu'il revienne.
    if (!col && collectionScope?.vendor) return res.set('Cache-Control', 'no-store').redirect(302, '/produits.html?brand=' + encodeURIComponent(handle));
    // Miss stable (handle hors catalogue, ex. /collections/all) : repli cachable.
    if (!col) return send404Shell(res, 'produits.html');

    const tag = typeof req.query.tag === 'string' ? req.query.tag : null;
    const cursor = typeof req.query.cursor === 'string' ? req.query.cursor : null;
    let cp: CollectionListing | null = null, failed = false;
    try { cp = await collectionProductsFor(handle, 24, cursor, tag, brand); }
    catch (error) { failed = true; console.warn('[collection-selection]', errorMessage(error)); }
    if (!cp && campaign && !brand && !tag && !cursor) cp = { items: [], pageInfo: { hasNextPage: false, endCursor: null } };
    const brandLabel = cp?.brand?.name || brandName(brand);
    const brandPhoto = family?.brands?.find(item => item.slug === brand);
    // Le bandeau Luminaires montre déjà une scène Artek large, adaptée à ce format.
    const useFamilyPhoto = handle === 'luminaires' && brand === 'artek';
    const legacyPhotos: Record<string, Record<string, string | undefined> | undefined> = {
      sieges: { tradition: 'assises/brand-tradition', artek: 'assises/brand-artek', vitra: 'assises/brand-vitra', hay: 'assises/brand-hay' },
      outdoor: { fermob: 'jardin/20', hay: 'jardin/21', fatboy: 'jardin/22', tradition: 'jardin/23' },
    };
    const legacyFamily = Object.hasOwn(legacyPhotos, handle) ? legacyPhotos[handle] : undefined;
    const legacyBrandPhoto = legacyFamily && Object.hasOwn(legacyFamily, brand) ? legacyFamily[brand] || null : null;
    const familyImage = family ? imageAtWidth((useFamilyPhoto ? family.hero : brandPhoto?.image) || (legacyBrandPhoto ? '/images/familles/' + legacyBrandPhoto + '.webp' : family.hero), 2000) : '';
    const collectionHero: HeroView | null = family ? {
      brand: false, editorial: true, img: familyImage, srcset: familyImage,
      alt: brandPhoto || legacyBrandPhoto ? family.title + ' · ' + brandLabel : family.heroAlt || family.title,
      style: photoStyle(!useFamilyPhoto && brandPhoto ? { position: brandPhoto.heroPosition || brandPhoto.position, mobilePosition: brandPhoto.mobilePosition } : legacyBrandPhoto ? {} : { position: family.heroPosition, mobilePosition: family.heroMobilePosition }),
    } : campaign ? {
      brand: false, editorial: true, img: campaign.image, srcset: campaign.image,
      alt: campaign.imageAlt, style: '',
    } : getBrandHero(handle, { includeCandidates: BRAND_HERO_REVIEW }) || getCollectionHero(handle);
    const collectionName = nav.navigationRules.collections[handle]?.label || col.name || 'Catalogue';
    const name = collectionName + (brand ? ' · ' + brandLabel : '');
    // Même titre que la page servie par l'index (lib/seo-meta.js), même quand on retombe ici.
    const collectionKind = family ? 'family' : nav.navigationRules.collections[handle]?.kind || collectionScope?.collectionKind;
    const title = brand || campaign || !collectionKind ? pageTitle(name) : listingTitle(collectionName, collectionKind === 'brand' ? 'brand' : 'family');
    const description = ogDesc(
      brand ? `Les créations ${brandLabel} de notre sélection « ${collectionName} ».` : pageText ? pageText.description : col.description && col.description.trim()
        ? col.description
        : collectionKind === 'brand' && brandText(handle) ? brandText(handle)?.intro
        : `${name} chez Mikado Deco — sélection design. Retrait à Uccle, livraison en Belgique.`
    );
    const bodyDescription = pageText && !brand ? pageText.heroDescription : description;
    const image = collectionHero ? absUrl(collectionHero.img) : (col.image ? absUrl(col.image) : OG_DEFAULT);
    const collectionUrl = '/collections/' + encodeURIComponent(handle);
    const url = ORIGIN + collectionUrl + (brand ? '?brand=' + encodeURIComponent(brand) : '');

    let html = renderPage('produits.html', { title, description, image, url });
    html = brandBanner(injectCollectionHero(html, collectionHero), handle);
    if (collectionKind === 'brand' && !brand && !tag && !cursor) html = injectBrandAbout(html, handle);
    if (campaign) html = html.replace('<section class="subhero subhero--editorial"', '<section class="subhero subhero--editorial subhero--campaign"');
    html = listingNavigation(html, req, { title: collectionName, brandName: brandLabel });
    if (campaign) {
      // Les produits d'abord ; les conditions suivent la grille.
      const terms = `<section class="section wrap" aria-labelledby="campaign-terms-title"><h2 class="serif catalogue-head" id="campaign-terms-title">Conditions de l’offre</h2><ul class="campaign-terms">${campaign.terms.map(term => `<li>${ogEscape(term)}</li>`).join('')}</ul></section>`;
      html = html.replace('<nav class="plp-pagination" data-pagination aria-label="Pagination" hidden></nav>\n  </section>', match => match + terms);
    }
    if (brand || pageText) {
      const context: { handle: string; collectionName: string; title: string; description: string; brand?: { slug: string; name: string }; gridTitle?: string; pendingMessage?: string } = { handle, collectionName, title: name, description: bodyDescription };
      if (brand) context.brand = { slug: brand, name: brandLabel };
      if (pageText?.gridTitle) context.gridTitle = pageText.gridTitle;
      if (campaign) context.pendingMessage = 'Les configurations seront disponibles ici dès leur publication pour le lancement de l’offre.';
      html = html.replace('id="collection-context-initial">null</script>', () => 'id="collection-context-initial">' + JSON.stringify(context).replace(/</g, '\\u003c') + '</script>');

    }
    // SSR lot 2 · H1 + sous-titre = nom/description de la collection (crawlable sans JS ;
    // le script inline vide ces génériques pour les users → zéro régression de flash).
    html = html.replace('<h1 data-plp-title>Le catalogue</h1>', () => '<h1 data-plp-title' + (brand || pageText ? ' data-context' : '') + '>' + ogEscape(name) + '</h1>');
    html = html.replace('<p data-plp-sub>Mobilier de design, choisi pièce par pièce.</p>', () => '<p data-plp-sub>' + ogEscape(bodyDescription) + '</p>');
    // SSR chantier 3 · grille de la collection (catégorie OU marque = collection Shopify) crawlable.
    try {
      if (!cp) throw new Error('Collection unavailable');
      const gi = (cp && cp.items) || [];
      if (gi.length && canRenderInitialGrid(req)) {
        const cards = gi.map(product => plpCardSsr(product, req.originalUrl)).filter(Boolean).join('');
        html = html.replace('<div class="pgrid" data-grid></div>', () => '<div class="pgrid" data-grid data-ssr="1">' + cards + '</div>');
      }
      if (brand) {
        if (!gi.length) html = html.replace('<div class="pgrid" data-grid></div>', () => `<div class="pgrid" data-grid data-ssr="1"><p class="plp-empty">Aucun produit pour cette marque dans cette catégorie. <a href="${collectionUrl}">Revenir à ${ogEscape(collectionName)}</a>.</p></div>`);
      }
      if (campaign && !gi.length) {
        html = html.replace('<div class="pgrid" data-grid></div>', '<div class="pgrid" data-grid data-ssr="1"><p class="plp-empty">Les configurations seront disponibles ici dès leur publication pour le lancement de l’offre.</p></div>');
      }
      html = listingPagination(html, req, cp.pageInfo ?? undefined);
      // Une collection vide reste accessible au client, mais hors de l’index.
      // Une panne ne doit jamais déclencher ce signal : elle passe en 503.
      if (!gi.length && !cursor && !brand && !tag && col.hasProducts === false) {
        res.set('X-Robots-Tag', 'noindex, follow');
        html = html.replace('</head>', '<meta name="robots" content="noindex,follow" />\n</head>');
      }
    } catch (e) {
      failed = true;
      html = html.replace('<div class="pgrid" data-grid></div>', '<div class="pgrid" data-grid><p class="plp-empty">Impossible de charger cette sélection. Veuillez réessayer.</p></div>');
      console.warn('[coll-grid-ssr]', errorMessage(e));
    }
    html = injectChrome(html, 'produits.html');
    if (failed) temporaryUnavailable(res);
    else ogCache(res);
    return res.send(html);
  } catch (err) {
    console.warn('[og-collection]', errorMessage(err));
    return sendProduitsTemplate(temporaryUnavailable(res));
  }
});
// ─── Créateur : /produits.html?designer=<slug> ─────────
// Nom + bio + portrait via designers-data.json (caché). Sans ?designer (ou
// modes catalogue / ?cats= / ?brand=) → template générique. Designer inconnu →
// template générique. ~29 créateurs sans photo → repli og-default.
router.get('/produits.html', async (req, res) => {
  if (typeof req.query.q === 'string' && req.query.q.trim() && Object.keys(req.query).every(key => ['q','omit','page','sort'].includes(key))) return sendSearchPage(req,res);
  if (typeof req.query.coll === 'string' && /^[a-z0-9-]+$/.test(req.query.coll) && req.query.coll !== 'all') {
    const query = new URLSearchParams(textParams(req.query).filter(([key]) => key !== 'coll'));
    return res.redirect(302, '/collections/' + req.query.coll + (query.size ? '?' + query : ''));
  }
  const slug = req.query.designer ? String(req.query.designer).toLowerCase() : '';
  // Ancienne écriture d'un créateur (doublon unifié, duo inversé) : un seul saut vers sa fiche.
  if (slug) {
    await navigationReady;
    const canonical = nav.navigation.designerSlug(slug, getDesigners());
    if (canonical && canonical !== slug) {
      const query = new URLSearchParams(textParams(req.query));
      query.set('designer', canonical);
      return res.redirect(301, '/produits.html?' + query);
    }
  }
  // Catalogue complet et pages créateurs filtrables ; liste d'origine en secours.
  const listScope = slug ? filterScope('designer:' + slug) : CATALOGUE_SCOPE;
  if (listScope && isPageScope(listScope)) {
    if (await sendScopeCatalog(req, res, listScope)) return;
    res.locals.scopeFallback = true;
  }
  if (!slug) {
    // Catalogue de base (lot 4) : SSR de la 1re page de grille (24 produits) → liens
    // produit crawlables dans le HTML (maillage interne + découverte, complète le sitemap).
    // Le module remplace ensuite la grille (garde data-ssr côté produits.html) : 0 doublon/flash.
    const brand = typeof req.query.brand === 'string' ? req.query.brand.trim().toLowerCase() : '';
    const q = typeof req.query.q === 'string' ? req.query.q : '';
    let html = renderPage('produits.html');
    const landingRequest = isCatalogLanding(req.query);
    // Quatre choix explicites chargés en parallèle de la grille. Une fiche
    // indisponible n'est jamais remplacée par une meilleure vente arbitraire.
    const iconsPromise = Promise.allSettled((landingRequest ? catalogLanding.icons.handles : []).map(getProductByHandle));
    let failed = false, gridFailed = false, brandItems: Product[] = [], pageInfo: Partial<PageInfo> = {};
    try {
      await Promise.all([chromeReady, navigationReady]);
      const page = await getProductsPage(24, queryText(req.query.cursor) || null, req.query.tag ? [req.query.tag] : null, req.query.cats, brand, q);
      if (!page) throw new Error('Catalogue indisponible');
      const { items } = page;
      pageInfo = page.pageInfo ?? {};
      brandItems = items;
      if (items && items.length && canRenderInitialGrid(req)) {
        const cards = items.map(product => plpCardSsr(product, req.originalUrl)).filter(Boolean).join('');
        html = html.replace('<div class="pgrid" data-grid></div>', () => '<div class="pgrid" data-grid data-ssr="1">' + cards + '</div>');
      } else if (brand) {
        html = html.replace('<div class="pgrid" data-grid></div>', '<div class="pgrid" data-grid data-ssr="1"><p class="plp-empty">Aucun produit pour cette sélection.</p></div>');
      }
    } catch (e) {
      failed = true;
      gridFailed = true;
      html = html.replace('<div class="pgrid" data-grid></div>', '<div class="pgrid" data-grid><p class="plp-empty">Impossible de charger cette sélection. Veuillez réessayer.</p></div>');
      console.warn('[plp-ssr]', errorMessage(e));
    }
    if (landingRequest) {
      const results = await iconsPromise;
      const iconItems = results.flatMap(result => result.status === 'fulfilled' && result.value ? [result.value] : []);
      if (results.some(result => result.status === 'rejected')) failed = true;
      html = renderCatalogLanding(html, {
        iconItems, iconCards: iconItems.map(p => plpCardSsr(p, req.originalUrl)).filter(Boolean).join(''),
        discoveryHidden: Boolean(req.query.cats || req.query.tag || Number(req.query.page) > 1),
        continuation: Number.parseInt(String(req.query.page), 10) > 1,
      });
      html = renderWithOg(html, {
        title: pageTitle('Mobilier & objets de design'), description: catalogLanding.description,
        image: catalogLanding.hero.image, url: ORIGIN + '/produits.html',
      });
    }
    if (brand) {
      const name = brandName(brand, brandItems.map(product => ({ name: product.brand })));
      const title = q ? `Résultats pour « ${q} » · ${name}` : name;
      const description = `Toutes les pièces ${name} de notre catalogue.`;
      const url = ORIGIN + '/produits.html?' + new URLSearchParams(textParams(req.query));
      html = renderWithOg(html, { title: pageTitle(title), description, image: OG_DEFAULT, url });
      html = html.replace('id="collection-context-initial">null</script>', () => 'id="collection-context-initial">' + JSON.stringify({ brand: { slug: brand, name } }).replace(/</g, '\\u003c') + '</script>');
      html = html.replace('<h1 data-plp-title>Le catalogue</h1>', () => '<h1 data-plp-title data-context>' + ogEscape(title) + '</h1>');
      html = html.replace('<p data-plp-sub>Mobilier de design, choisi pièce par pièce.</p>', () => '<p data-plp-sub>' + ogEscape(description) + '</p>');
    }
    html = listingPagination(html, req, pageInfo);
    if (gridFailed) temporaryUnavailable(res);
    else if (failed) res.set('Cache-Control', 'no-store');
    else ogCache(res);
    html = listingNavigation(html, req, { brandName: brandItems.find(p => nav.navigation.navigationSlug(p.brand) === brand)?.brand || brandName(brand) });
    return res.send(injectChrome(html, 'produits.html'));
  }
  try {
    await Promise.all([chromeReady, navigationReady]);
    const designer = getDesigners().find((d) => String(d.slug || '').toLowerCase() === slug && !d.hidden);
    // Miss stable (slug inconnu) : repli cachable.
    if (!designer) { return send404Shell(res, 'produits.html'); }

    const name = designer.name || 'Créateur';
    const title = pageTitle(name);
    const description = ogDesc(
      designer.bio && designer.bio.trim()
        ? designer.bio
        : `Les pièces signées ${name} chez Mikado Deco. Retrait à Uccle, livraison en Belgique.`
    );
    const image = designer.photo ? absUrl(designer.photo) : OG_DEFAULT;
    const url = ORIGIN + '/produits.html?designer=' + encodeURIComponent(designer.slug || slug);

    let html = renderPage('produits.html', { title, description, image, url });
    html = listingNavigation(html, req);
    // SSR lot 3 · classe créateur (masque le subhero « Le catalogue » → un seul H1) +
    // hero nom/bio/portrait injecté (crawlable sans JS ; le module le remplace ensuite).
    html = html.replace('<html lang="fr">', '<html lang="fr" class="plp-designer">');
    html = html.replace('<div class="wrap" data-designer-hero></div>', () => '<div class="wrap" data-designer-hero>' + designerHeroSsr(designer) + '</div>');
    // SSR chantier 3 · grille des pièces du créateur (tags designer) crawlable.
    try {
      const dp = await getProductsPage(24, queryText(req.query.cursor) || null, designer.tags || [], null, req.query.brand || null, req.query.q || null);
      if (!dp) throw new Error('Pièces du créateur indisponibles');
      const gi = dp.items;
      if (gi.length && canRenderInitialGrid(req)) {
        const cards = gi.map(p => plpCardSsr(p, req.originalUrl)).filter(Boolean).join('');
        html = html.replace('<div class="pgrid" data-grid></div>', () => '<div class="pgrid" data-grid data-ssr="1">' + cards + '</div>');
      }
      html = listingPagination(html, req, dp.pageInfo ?? undefined);
    } catch (e) {
      console.warn('[designer-grid-ssr]', errorMessage(e));
      return sendProduitsTemplate(temporaryUnavailable(res));
    }
    html = injectChrome(html, 'produits.html');
    ogCache(res);
    return res.send(html);
  } catch (err) {
    console.warn('[og-designer]', errorMessage(err));
    return sendProduitsTemplate(temporaryUnavailable(res));
  }
});
// Les anciens liens du répertoire par famille reviennent à la famille.
// Le clic sur une carte marque mène directement au catalogue à deux filtres.
router.get('/marques.html', (req, res, next) => {
  if (!Object.hasOwn(req.query, 'collection')) return next();
  const handle = req.query.collection;
  return res.redirect(302, typeof handle === 'string' && /^[a-z0-9-]+$/.test(handle)
    ? '/collections/' + handle : '/marques.html');
});
// URL sans extension (/studio, /produits) : l'ancienne configuration Vercel
// servait le gabarit brut v3/<chemin>.html (sans chrome). Depuis l'ADR 0009, toute URL inconnue
// arrive ici : 301 vers la page .html quand elle existe, 404 sinon.
function htmlTwin(p: string): string | null {
  const m = /^\/([a-z0-9][a-z0-9-]*)\/?$/.exec(p);
  if (!m) return null;
  const rel = m[1] + '.html';
  if (NEXT_PAGES.has(rel)) return '/' + rel;           // page Next.js (ADR 0020) : pas de fichier dans v3/
  if (!resolveSsrRel('/' + rel) && rel !== 'produit.html' && rel !== 'produits.html') return null;
  return fs.existsSync(path.join(V3_DIR, rel)) ? '/' + rel : null;
}
// Journal retiré du site (Cyril, 20 octobre 2026) : la page, les articles et l'ancien stub article.html
// répondent 410 (partis pour de bon), pas 404 : les moteurs retirent ces adresses au lieu de réessayer.
router.get(['/journal.html', '/journal', '/journal/:slug', '/article.html'], (req, res) => sendGonePageShell(res));
router.get(/.*/, async (req, res, next) => {
  if (req.path.startsWith('/api/') || req.path.startsWith('/_vercel/')) return next();
  const rel = resolveSsrRel(req.path);
  if (!rel) {                                           // pas une page SSR → static/api gèrent
    const twin = htmlTwin(req.path);
    if (!twin) return next();
    const q = req.originalUrl.indexOf('?');
    return res.redirect(301, twin + (q >= 0 ? req.originalUrl.slice(q) : ''));
  }
  let raw;
  try { raw = renderPage(rel); }                        // fragment + layout unique (ADR 0012)
  catch (e) {                                           // inexistant → 404 normal ; autre erreur → tracée (jamais silencieuse)
    if (!isRecord(e) || e.code !== 'ENOENT') console.warn('[page]', rel, errorMessage(e));
    return next();
  }
  await Promise.all([chromeReady, navigationReady]);
  // SSR des rails produits de l'accueil (liens crawlables + fin des squelettes au 1er paint).
  if (rel === 'index.html') {
    try {
      raw = injectHomeRails(raw, await getHomeRails());
    } catch (e) { console.warn('[home-rails]', errorMessage(e)); }
    // Section « Idées cadeaux » pendant la saison de Noël (ADR 0016) ; le repère disparaît sinon.
    // Black Month : le grand bandeau du haut et « Les grandes pièces » (pièces déjà lues ; sinon lues pour la visite suivante).
    if (blackMonth.active()) {
      const entry = blackMonthHomeCache.peek('');
      const loading = !entry || entry.expiry < Date.now() ? getBlackMonthHome().catch((error: unknown) => { console.warn('[black-month]', errorMessage(error)); return null; }) : null;
      // Première visite d'une instance : lecture Blob (fraction de seconde), attendue 2 s au plus.
      const offer = entry?.data || (loading ? await within(loading, 2000) : null);
      const pieces = offer?.pieces || [], total = offer?.count || pieces.length;
      // Le H1 de l'accueil reste le même toute l'année (audit SEO du 10 novembre 2026) : la campagne passe en H2.
      raw = raw.replace(/<section class="home-hero">[\s\S]*?<\/section>/, () => '<h1 class="sr-only">Mikado Deco, mobilier et déco design à Bruxelles</h1>' + blackMonthHero({ level: 'h2', cta: total ? `Voir les ${total} pièces en stock` : 'Voir le mobilier en stock' }) + blackMonthPieces(pieces, { total }));
    }
    const gifts = homeGiftsHTML();
    raw = raw.replace('<!--NOEL-HOME-->', () => gifts);
    // Un seul grand bandeau sur l'accueil (Cyril, 20 octobre 2026) : pendant la saison, Idées cadeaux
    // remplace la marque du moment ; hors saison, la marque du moment revient.
    raw = gifts ? raw.replace(/\s*<!--MARQUE-DU-MOMENT-->[\s\S]*?<!--\/MARQUE-DU-MOMENT-->/, '') : raw.replace(/\s*<!--\/?MARQUE-DU-MOMENT-->/g, '');
  }
  if (rel === 'marques.html') {
    try { raw = await injectBrandsIndex(raw); } catch (e) { console.warn('[brands-index]', errorMessage(e)); }
  }
  if (rel === 'designers.html') {
    try { raw = injectDesignersIndex(raw, await activeDesignerSlugs(), await getActiveBrands().catch(() => null)); } catch (e) { console.warn('[designers-index]', errorMessage(e)); }
  }
  if (rel === 'nuancier-fermob.html') {
    try { raw = await injectNuancier(raw); } catch (e) { console.warn('[nuancier]', errorMessage(e)); }
  }
  if (['marques.html', 'designers.html'].includes(rel)) raw = listingNavigation(raw, req);
  const contentTrail = contentPageTrail(rel);
  if (contentTrail) raw = injectNavigation(raw, contentTrail, req.path);
  res.set('Cache-Control', 'public, max-age=0, must-revalidate');
  res.vary('Accept');
  // Agents demandant text/markdown : extrait markdown du contenu de page (AVANT
  // injectChrome → sans nav/pied/panier). Navigateurs : HTML inchangé.
  if (wantsMarkdown(req)) return sendMarkdown(res, htmlToMarkdown(raw, ORIGIN + req.path));
  res.set('Content-Type', 'text/html; charset=utf-8');
  return res.send(injectChrome(raw, rel));
});

export default router;