// Routes SEO : sitemaps.
// Extrait de server.js (phase 1 du plan d'architecture, octobre 2026) — code déplacé, pas réécrit.
import express, { type Response } from 'express';
const router = express.Router();
import { families } from '../lib/family-pages.ts';
import { shopifyFetch } from '../lib/shopify/client.ts';
import { SITEMAP_PRODUCTS_QUERY } from '../lib/shopify/queries.ts';
import { bucket } from '../lib/cache.ts';
import { errorMessage } from '../lib/guards.ts';
import type { PageInfo } from '../lib/shopify/types.ts';
import { BRAND_COLLECTION_ALIASES, FAMILLES_RICHES, INTERNAL_COLLECTION, ORIGIN, SITEMAP_PAGES } from '../lib/config.ts';
import { getDesigners } from '../lib/designers.ts';
import { activeDesignerSlugs } from '../lib/render/pages.ts';
import { getCollections, getActiveBrands } from '../lib/services/catalog.ts';
import { GIFTS, designerPageFor } from '../lib/filter-scopes.ts';

// ─── SEO: sitemap = INDEX instantané → pages (statique) + produits (walk) ──
// /sitemap.xml était UN fichier généré par un walk paginé de tout le catalogue
// Shopify (~3 300 URLs). À froid (cache serverless vide) ce walk dépasse le
// budget de la fonction → connexion coupée (curl : http=000), et crawlers/agents
// concluent « pas de sitemap ». On sert désormais un sitemapindex qui répond
// immédiatement et pointe vers deux sitemaps : les pages (statique, avec
// lastmod), les collections et marques, et les produits (walk caché 6 h). Aucune URL perdue ;
// les 3 chemins sont routés vers la fonction dans vercel.json.
const sitemapCache = bucket<string>('sitemap:');
const SM_ESC = (s: unknown): string => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
// Pages statiques : la liste et les priorités viennent du manifeste des pages (data/pages.manifest.json,
// champ `priority` ; `index: false` = hors sitemap). Pas de lastmod pour elles : une date de
// démarrage serveur ne constitue pas une date de modification.
// Date de dernière modification Shopify (AAAA-MM-JJ) ; absente plutôt qu'inventée.
const smDate = (iso: unknown): string => (typeof iso === 'string' && /^\d{4}-\d{2}-\d{2}/.test(iso) ? iso.slice(0, 10) : '');
const smUrl = (loc: string, priority: string, lastmod?: string): string =>
  `  <url><loc>${SM_ESC(loc)}</loc>${lastmod ? `<lastmod>${lastmod}</lastmod>` : ''}<priority>${priority}</priority></url>`;
const smUrlset = (urls: readonly string[]): string => `<?xml version="1.0" encoding="UTF-8"?>\n`
  + `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` + urls.join('\n') + `\n</urlset>\n`;
function sendXml(res: Response, xml: string): Response {
  res.set('Content-Type', 'application/xml; charset=utf-8');
  res.set('Cache-Control', 'public, s-maxage=21600, stale-while-revalidate=86400');
  return res.send(xml);
}
router.get('/sitemap.xml', (req, res) => sendXml(res,
  `<?xml version="1.0" encoding="UTF-8"?>\n`
  + `<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n`
  + `  <sitemap><loc>${ORIGIN}/sitemap-pages.xml</loc></sitemap>\n`
  + `  <sitemap><loc>${ORIGIN}/sitemap-collections.xml</loc></sitemap>\n`
  + `  <sitemap><loc>${ORIGIN}/sitemap-products.xml</loc></sitemap>\n`
  + `</sitemapindex>\n`));
// Pages statiques, Idées cadeaux (portée sans collection Shopify) et créateurs indexables : aucun appel Shopify → instantané.
router.get('/sitemap-pages.xml', async (req, res) => {
  const urls: string[] = [];
  SITEMAP_PAGES.forEach(({ loc, priority }) => urls.push(smUrl(ORIGIN + loc, priority)));
  urls.push(smUrl(ORIGIN + GIFTS.basePath, '0.7'));
  // Créateurs visibles et portant au moins un produit publié.
  // Si l'index est inaccessible, la liste reste complète plutôt que de retirer des pages valides.
  const active = await activeDesignerSlugs({ patient: true });
  getDesigners().forEach((d) => {
    if (!d || !d.slug || d.hidden) return;
    if (active && !active.has(d.slug)) return;
    urls.push(smUrl(ORIGIN + '/produits.html?designer=' + encodeURIComponent(d.slug), '0.5'));
  });
  return sendXml(res, smUrlset(urls));
});
// Le sitemap ne lit que les handles : les champs de carte et les 250 variantes
// par produit rendent le parcours complet trop lent lors d'un démarrage à froid.


// Toutes les fiches visibles par le canal Storefront. URLs canoniques (seulement ?handle=). Caché 6 h.
// Les collections et les marques ont leur propre plan (sitemap-collections.xml, 25 novembre 2026 : lisibles
// à part dans la Search Console).
router.get('/sitemap-products.xml', async (req, res) => {
  try {
    const xml = await sitemapCache.cached('products', async () => {
      const urls: string[] = [];
      let after: string | null = null;
      for (let i = 0; i < 60; i++) { // garde-fou
        const page: { products: { nodes?: { handle?: string | null; updatedAt?: string | null }[] | null; pageInfo?: PageInfo | null } } = await shopifyFetch(SITEMAP_PRODUCTS_QUERY, { after });
        const { nodes, pageInfo } = page.products;
        (nodes || []).forEach((prod) => {
          if (prod.handle) urls.push(smUrl(ORIGIN + '/produit.html?handle=' + encodeURIComponent(prod.handle), '0.8', smDate(prod.updatedAt)));
        });
        if (!pageInfo || !pageInfo.hasNextPage) break;
        if (i === 59) throw new Error('Catalogue trop grand pour le sitemap actuel');
        if (!pageInfo.endCursor) throw new Error('Curseur Shopify manquant pendant le parcours du sitemap');
        after = pageInfo.endCursor;
      }
      return smUrlset(urls);
    }, 6 * 60 * 60 * 1000); // cache 6 h
    return sendXml(res, xml);
  } catch (err) {
    console.warn('[sitemap-products]', errorMessage(err));
    return res.status(500).send('');
  }
});

// Collections publiées (marques, gammes, familles) et pages de marque du registre. Caché 6 h.
router.get('/sitemap-collections.xml', async (req, res) => {
  try {
    const xml = await sitemapCache.cached('collections', async () => {
      const urls: string[] = [];
      (await getCollections()).forEach((c) => {
        // Les familles éditoriales et les sélections composites ont leurs propres sources.
        if (Object.hasOwn(BRAND_COLLECTION_ALIASES, c.handle) || INTERNAL_COLLECTION.test(c.handle) || designerPageFor(c.handle)) return;   // créateur : sa page /produits.html?designer= est déjà dans le sitemap
        const composed = Object.hasOwn(families, c.handle) || Object.hasOwn(FAMILLES_RICHES, c.handle) || ['chaises', 'tables-outdoor', 'promotions'].includes(c.handle);
        if (c.handle && (c.hasProducts !== false || composed)) urls.push(smUrl(ORIGIN + '/collections/' + encodeURIComponent(c.handle), '0.6', smDate(c.updatedAt)));
      });
      // Pages de marque sans collection Shopify (registre, 30 octobre 2026 : Hartô, Missoni…) : absentes de la
      // liste ci-dessus, elles manquaient au plan du site (18 novembre 2026).
      const listed = new Set(urls.map(u => u.match(/<loc>([^<]*)</)?.[1]));
      // Jamais bloquant : sans la liste des marques, le plan garde les fiches et les collections.
      try {
        (await getActiveBrands()).forEach((b) => {
          const loc = /^\/collections\/[a-z0-9-]+$/.test(b.href || '') && ORIGIN + b.href;
          if (loc && !listed.has(loc)) { listed.add(loc); urls.push(smUrl(loc, '0.6')); }
        });
      } catch (error) { console.warn('[sitemap-collections] marques', errorMessage(error)); }
      return smUrlset(urls);
    }, 6 * 60 * 60 * 1000); // cache 6 h
    return sendXml(res, xml);
  } catch (err) {
    console.warn('[sitemap-collections]', errorMessage(err));
    return res.status(500).send('');
  }
});

export default router;