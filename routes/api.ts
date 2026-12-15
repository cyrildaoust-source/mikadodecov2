// Routes /api/* de lecture : recherche, index, catalogue, produits, marques, menu, collections, promos, revalidation.
// Extrait de server.js (phase 1 du plan d'architecture, octobre 2026) — code déplacé, pas réécrit.
import express, { type Request, type Response } from 'express';
const router = express.Router();
import crypto from 'node:crypto';
import { filterScope } from '../lib/filter-scopes.ts';
import { clearSearchCache } from '../lib/services/search.ts';
import * as cache from '../lib/cache.ts';
import { shopifyFetch } from '../lib/shopify/client.ts';
import { CAMPAIGN_COLLECTIONS } from '../lib/config.ts';
import { navigationReady } from '../lib/render/navigation.ts';
import { collectionProductsFor, getActiveBrands, getCollections, getHomeRails, getMenu, getPredictive, getProductByHandle, getProducts, getProductsPage, getPromos } from '../lib/services/catalog.ts';
import { storeBlackMonth } from '../lib/services/black-month.ts';
import { INDEX_PART_NAMES, buildAndStoreIndex, getScopePage, indexPart, indexStatus } from '../lib/services/catalog-scope.ts';
import { blobConfigured } from '../lib/services/catalog-index-store.ts';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT_DIR, V3_DIR } from '../lib/paths.ts';
import { legalFragment, legalPages } from '../lib/render/legal.ts';
import { redirectionStats } from '../lib/redirections.ts';
import { adminStatus as newsletterAdminStatus } from '../lib/newsletter.ts';
import { errorMessage, isRecord, queryText } from '../lib/guards.ts';

// Statut HTTP porté par une erreur Shopify, s'il y en a un.
const statusOf = (error: unknown): number | undefined => (isRecord(error) && typeof error.status === 'number' ? error.status : undefined);

router.get('/index-catalogue/:part.json', async (req, res) => {
  // Adresses fixes, sans paramètre : personne ne peut forcer de nouvelles constructions via le CDN.
  if (!INDEX_PART_NAMES.has(req.params.part) || Object.keys(req.query).length) return res.status(404).set('Cache-Control', 'no-store').end();
  try {
    const result = await indexPart(req.params.part);
    if (!result) return res.status(404).set('Cache-Control', 'no-store').end();
    // Index dans Blob : on y renvoie (lisible par le CDN), rien n'est construit ici.
    if ('redirect' in result) { res.set('Cache-Control', 'public, s-maxage=60, stale-while-revalidate=600'); return res.redirect(302, result.redirect); }
    const { gzip, builtAt, count } = result;
    res.set({
      'Content-Type': 'application/json; charset=utf-8', 'Content-Encoding': 'gzip',
      // Même forme que les pages déjà gardées par le CDN (voir ogCache). 15 min puis
      // renouvellement en arrière-plan : une construction complète au plus par quart d'heure.
      'Cache-Control': 'public, s-maxage=900, stale-while-revalidate=86400',
      'X-Index-Built-At': new Date(builtAt).toISOString(), 'X-Index-Products': String(count),
    });
    return res.send(gzip);
  } catch (error) {
    console.warn('[index-catalogue]', errorMessage(error));
    return res.status(503).set({ 'Cache-Control': 'no-store', 'Retry-After': '60' }).json({ error: 'index_unavailable' });
  }
});
router.get('/api/catalog/:handle',async (req,res)=>{
  await navigationReady;
  const scope = filterScope(req.params.handle);
  if (!scope) return res.status(404).json({error:'catalog_not_found'});
  // Même politique que la page qu'il complète (pagination, filtres) : 1 min à l'edge.
  try { res.set('Cache-Control','public, s-maxage=60, stale-while-revalidate=600').json(await getScopePage(scope, req.query)); }
  catch(error) { console.warn('[catalog-api]',scope.handle,errorMessage(error));res.status(503).json({error:'Cette sélection ne peut pas être chargée. Réessayez.'}); }
});
// ─── API: RAILS DE L'ACCUEIL (mêmes produits que le rendu serveur) ─────
router.get('/api/home-rails', async (req, res) => {
  try { res.set('Cache-Control', 'public, s-maxage=300, stale-while-revalidate=3600').json(await getHomeRails()); }
  catch (err) { console.error('Home rails error:', errorMessage(err)); res.status(503).set('Cache-Control', 'no-store').json({ error: 'home_rails_unavailable' }); }
});
// Réponses API cachables à l'edge. vercel.json ne force plus `no-store` sur /api/* :
// chaque endpoint décide. s-maxage = durée servie depuis le CDN sans toucher la
// fonction ; stale-while-revalidate = fenêtre où l'edge sert l'ancienne réponse en
// la rafraîchissant en arrière-plan. Les erreurs (catch) repassent en no-store.
function apiCache(res: Response, seconds: number, swr = 3600): void {
  res.set('Cache-Control', `public, s-maxage=${seconds}, stale-while-revalidate=${swr}`);
}
router.get('/api/products', async (req, res) => {
  try {
    apiCache(res, 300);
    const { paginated, cursor, limit, tags, cats, brand, q } = req.query;
    if (paginated || cursor || limit || tags || cats || brand || q) {
      const page = await getProductsPage(limit, queryText(cursor), tags, cats, brand, q);
      return res.json(page);
    }
    const products = await getProducts();
    res.json(products);
  } catch (err) {
    console.error('Products error:', errorMessage(err));
    res.status(500).set('Cache-Control', 'no-store').json({ error: 'Impossible de charger les produits.' });
  }
});
// ─── API: GET BRANDS ───────────────────────────────────
// Derived from product.vendor — one entry per vendor, with its page (href).
router.get('/api/brands', async (req, res) => {
  try {
    apiCache(res, 1800, 86400);
    const brands = await getActiveBrands();
    res.json(brands);
  } catch (err) {
    console.error('Brands error:', errorMessage(err));
    res.status(500).set('Cache-Control', 'no-store').json({ error: 'Impossible de charger les marques.' });
  }
});
// ─── API: RECHERCHE PRÉDICTIVE (overlay instantané) ────
router.get('/api/predictive', async (req, res) => {
  try {
    const data = await getPredictive(req.query.q);
    res.set('Cache-Control', 'resultsUrl' in data && data.resultsUrl ? 'no-store' : 'public, max-age=60, s-maxage=60, stale-while-revalidate=600');
    res.json(data);
  } catch (err) {
    console.error('Predictive error:', errorMessage(err));
    res.status(503).set('Cache-Control','no-store').json({ error: 'Recherche indisponible.' });
  }
});
// ─── API: MAIN MENU ────────────────────────────────────
// Used by the nav widget (mega menu + dropdown). On upstream failure
// returns { ok: false, items: [] } — the client falls back to its
// hardcoded top-level. We never 500 on this endpoint: the nav is
// global and must not surface as a broken request.
router.get('/api/menu', async (req, res) => {
  try {
    const menu = await getMenu();
    apiCache(res, 300);
    res.json(menu);
  } catch (err) {
    console.warn('Menu fetch failed:', errorMessage(err));
    res.set('Cache-Control', 'no-store').json({ ok: false, items: [] });
  }
});
// ─── API: GET COLLECTIONS ──────────────────────────────
// Real Shopify collections (product lines: Palissade, Bistro, Luxembourg…).
router.get('/api/collections', async (req, res) => {
  try {
    apiCache(res, 300);
    const collections = await getCollections();
    res.json(collections);
  } catch (err) {
    console.error('Collections error:', errorMessage(err));
    res.status(500).set('Cache-Control', 'no-store').json({ error: 'Impossible de charger les collections.' });
  }
});
// ─── API: GET PRODUCT BY HANDLE ────────────────────────
// GET /api/product/:handle
// 404 when the handle does not exist in Shopify (or is unpublished
// on the Storefront API channel).
router.get('/api/product/:handle', async (req, res) => {
  try {
    const product = await getProductByHandle(req.params.handle);
    if (!product) return res.status(404).set('Cache-Control', 'public, s-maxage=60').json({ error: 'product_not_found' });
    apiCache(res, 300);
    res.json(product);
  } catch (err) {
    console.error('Product fetch error:', errorMessage(err));
    res.status(500).set('Cache-Control', 'no-store').json({ error: 'Impossible de charger ce produit.' });
  }
});
router.get('/api/collection/:handle/products', async (req, res) => {
  try {
    const { handle } = req.params;
    const { limit, brand } = req.query;
    const cursor = queryText(req.query.cursor), tag = queryText(req.query.tag);
    let payload = await collectionProductsFor(handle, limit, cursor, tag, brand);
    const campaign = CAMPAIGN_COLLECTIONS[handle];
    if (!payload && campaign && !cursor && !tag && !brand) {
      payload = {
        collection: { handle, title: campaign.name, description: campaign.heroDescription, image: campaign.image },
        items: [], pageInfo: { hasNextPage: false, endCursor: null },
      };
    }
    if (!payload) return res.status(404).set('Cache-Control', 'public, s-maxage=60').json({ error: 'collection_not_found' });
    apiCache(res, 300);
    res.json(payload);
  } catch (err) {
    console.error('Collection products error:', errorMessage(err));
    res.status(500).set('Cache-Control', 'no-store').json({ error: 'Impossible de charger la collection.' });
  }
});
// ─── API: BUILD INFO (cache busting) ───────────────────
// Exposes the current build SHA so the client can append it as a
// query-string to long-cached asset URLs (e.g. /images/brands/*.svg
// served with `Cache-Control: immutable`). Each Vercel deploy gets
// a new SHA → ?v=... changes → browser re-fetches without manual
// cache clears. Falls back to "dev" outside Vercel.
router.get('/api/build', (req, res) => {
  res.set('Cache-Control', 'no-store');
  const raw = process.env.VERCEL_GIT_COMMIT_SHA || '';
  res.json({ sha: raw ? raw.slice(0, 7) : 'dev' });
});
// ─── AUTH REVALIDATE ───────────────────────────────────
// Accepte (a) un webhook Shopify signé (HMAC-SHA256 sur le corps brut) OU
// (b) un token porteur pour les revalidations manuelles. Sinon 401.
// Fail-closed : si aucun secret n'est configuré, toute requête tombe en 401.
function verifyShopifyHmac(req: Request): boolean {
  const secret = process.env.SHOPIFY_WEBHOOK_SECRET;
  const sent   = req.get('X-Shopify-Hmac-Sha256');
  if (!secret || !sent || !req.rawBody) return false;
  const digest = crypto.createHmac('sha256', secret).update(req.rawBody).digest('base64');
  const a = Buffer.from(digest);
  const b = Buffer.from(sent);
  return a.length === b.length && crypto.timingSafeEqual(a, b); // comparaison constante
}
// Jeton porteur attendu en `Authorization: Bearer <secret>` (ou ?token= si allowQuery), comparé en
// temps constant. Fail-closed : sans secret configuré, rien ne passe.
function bearerMatches(req: Request, secret: string | undefined, { allowQuery = false }: { allowQuery?: boolean } = {}): boolean {
  if (!secret) return false;
  const bearer = /^Bearer\s+(\S+)$/i.exec(req.get('authorization') || '');   // le schéma Bearer est exigé
  const sent = bearer ? bearer[1] ?? '' : (allowQuery ? String(req.query.token || '') : '');
  if (!sent) return false;
  const a = Buffer.from(sent);
  const b = Buffer.from(secret);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
const hasValidToken = (req: Request): boolean => bearerMatches(req, process.env.REVALIDATE_TOKEN, { allowQuery: true });
// ─── API: CONSTRUCTION DE L'INDEX CATALOGUE → BLOB ─────
// Appelée toutes les 30 min par .github/workflows/warm-cache.yml avec
// `Authorization: Bearer CATALOG_INDEX_SECRET` (le Cron Vercel du plan Hobby ne permet
// qu'un passage par jour). Construit l'index (dizaines d'appels Shopify, 15 à 60 s) et
// l'écrit dans Blob : les instances le lisent ensuite en un appel au lieu de le
// reconstruire dans la requête d'un visiteur (ADR 0002, étape 2). Fail-closed.
// Deux déclencheurs : le Cron Vercel (GET toutes les 10 min, Authorization: Bearer <CRON_SECRET>, vercel.json) et le
// workflow GitHub warm-cache (POST, CATALOG_INDEX_SECRET), gardé en secours : GitHub ne tient pas ses horaires (passages
// espacés de 3 à 5 h constatés le 21 octobre 2026, promo terminée encore affichée sur la page Promotions).
const cronAuthorized = (req: Request): boolean => bearerMatches(req, process.env.CRON_SECRET) || bearerMatches(req, process.env.CATALOG_INDEX_SECRET);
async function rebuildCatalogIndex(req: Request, res: Response) {
  res.set('Cache-Control', 'no-store');
  if (!cronAuthorized(req)) return res.status(401).json({ error: 'unauthorized' });
  if (!blobConfigured()) return res.status(503).json({ error: 'blob_not_configured' });
  try {
    const meta = await buildAndStoreIndex();
    console.log(`[catalog-index] écrit dans Blob : ${meta.count} produits, ${meta.parts} parties, ${meta.ms} ms`);
    // Black Month : pièces remisées précalculées pour toutes les instances (lib/services/black-month.js), ~10 s de plus ;
    // sauté si l'index a déjà pris longtemps (durée maximale de la fonction), repris au passage suivant.
    if (meta.ms < 40_000) await storeBlackMonth().then(n => n != null && console.log(`[black-month] ${n} pièces écrites dans Blob`)).catch((error: unknown) => console.warn('[black-month] précalcul impossible :', errorMessage(error)));
    res.json({ ok: true, builtAt: meta.builtAt, count: meta.count, parts: meta.parts, ms: meta.ms });
  } catch (error) {
    console.error('[catalog-index] construction impossible :', errorMessage(error));
    res.status(statusOf(error) || 502).json({ error: 'index_build_failed' });
  }
}
router.get('/api/cron/catalog-index', rebuildCatalogIndex);
router.post('/api/cron/catalog-index', rebuildCatalogIndex);

// ─── API: REVALIDATE CACHE ─────────────────────────────
// Call this from a Shopify webhook (Products/update, Collections/update)
// Setup in Shopify admin → Settings → Notifications → Webhooks
// Auth : HMAC Shopify (webhook) OU Authorization: Bearer <REVALIDATE_TOKEN> (manuel).
router.post('/api/revalidate', (req, res) => {
  res.set('Cache-Control', 'no-store');
  if (!verifyShopifyHmac(req) && !hasValidToken(req)) {
    return res.status(401).json({ error: 'unauthorized' });
  }
  // Tout le cache mémoire : fiches, marques, collections, rails, sitemap, index, menu… (une liste de clés
  // à la main oubliait `brands:active`, `product:*`, `home-rails-v1`, `sitemap:products` — audit du 20 octobre 2026).
  cache.clear();
  clearSearchCache();
  console.log('Cache cleared via /api/revalidate');
  res.json({ revalidated: true });
});
// ─── API: PROMOS (variantId → discount title) ──────────
router.get('/api/promos', async (req, res) => {
  try {
    const promos = await getPromos();
    apiCache(res, 60, 600);
    res.json(promos);
  } catch (err) {
    console.error('Promos error:', errorMessage(err));
    res.status(500).set('Cache-Control', 'no-store').json({ error: 'Impossible de charger les promotions.' });
  }
});

// ─── API: HEALTH ───────────────────────────────────────
// État de la fonction pour un moniteur externe (phase 5.2) : version déployée, région,
// âge de l'index catalogue, cache mémoire, Shopify joignable (requête minimale, bornée à
// 3 s). 200 si Shopify répond, 503 sinon. Jamais caché.
router.get('/api/health', async (req, res) => {
  res.set('Cache-Control', 'no-store');
  const t0 = performance.now();
  let shopify = 'ok';
  try {
    await Promise.race([
      shopifyFetch('{ shop { name } }'),
      new Promise((_, reject) => setTimeout(() => reject(new Error('timeout 3 s')), 3000)),
    ]);
  } catch (error) { shopify = 'down: ' + errorMessage(error); }
  // Contenu rendu depuis la source (ADR 0013) : les sources sont-elles embarquées, les pages se rendent-elles ?
  const content: { sources: { legal: boolean }; legal?: string } = { sources: { legal: fs.existsSync(path.join(ROOT_DIR, 'docs', 'legal', 'mentions-legales.md')) } };
  try { legalFragment('mentions-legales.html'); content.legal = legalPages().length + ' pages'; } catch (e) { content.legal = 'erreur : ' + errorMessage(e); }
  // Application Admin de l'inscription newsletter (ADR 0017) : une lecture par mode, cachée 5 min ; informatif.
  let newsletter: unknown;
  try { newsletter = await Promise.race([newsletterAdminStatus(), new Promise((_, reject) => setTimeout(() => reject(new Error('timeout 4 s')), 4000))]); }
  catch (error) { newsletter = { admin: 'down: ' + errorMessage(error) }; }
  const ok = shopify === 'ok';
  res.status(ok ? 200 : 503).json({
    status: ok ? 'ok' : 'degraded',
    build: (process.env.VERCEL_GIT_COMMIT_SHA || '').slice(0, 7) || 'dev',
    region: process.env.VERCEL_REGION || null,
    uptimeS: Math.round(process.uptime()),
    shopify, shopifyMs: Math.round(performance.now() - t0),
    index: indexStatus(),
    newsletter,
    content,
    redirections: redirectionStats(),   // table des anciennes fiches (ADR 0014) : schéma, date, compteurs, erreur de chargement
    cache: cache.stats(),
  });
});

export default router;