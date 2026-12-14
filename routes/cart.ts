// @ts-nocheck — typage en cours (migration TypeScript, ADR 0020) : à retirer avec le typage de ce module.
// Routes panier : aperçu, livraison, création du checkout Shopify.
// Extrait de server.js (phase 1 du plan d'architecture, octobre 2026) — code déplacé, pas réécrit.
import express from 'express';
const router = express.Router();
import rateLimit from 'express-rate-limit';
import { getDeliveryEstimate, normalizeItems, realProject } from '../lib/delivery-estimate.ts';
import { shopifyFetch } from '../lib/shopify/client.ts';
import { CART_CREATE_MUTATION, CART_PREVIEW_MUTATION } from '../lib/shopify/queries.ts';
// « Retrait en boutique : prêt sous 24 h » → « prêt sous 24 h » (la clé de l'attribut porte déjà le libellé).
const pickupShort = (label) => String(label || '').replace(/^Retrait en boutique : /, '');

const cartLimiter = rateLimit({
  windowMs: 60 * 1000,                // 1 min
  limit: 30,                            // 30 calculs panier / IP / min (le front debounce déjà)
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'too_many_requests' },
});
// ─── API: CART PREVIEW (totals + discounts) ────────────
// Body: { items: [{ variantId, qty }] }
// Returns: { subtotal, total, discount, discounts: [{title, amount}], lines: [{variantId, qty, subtotal, total, discount}] }
// NOTE: every call creates an orphan Shopify cart that auto-expires after
// ~10 days. Debounce on the client to keep volume sane.
router.post('/api/cart/preview', cartLimiter, async (req, res) => {
  res.set('Cache-Control', 'no-store');
  try {
    const items = req.body?.items;
    if (!Array.isArray(items) || items.length === 0) return res.json({ subtotal: 0, total: 0, discount: 0, discounts: [], lines: [] });
    const lines = items.map(item => ({
      merchandiseId: item.variantId,
      quantity:      Math.max(1, Math.min(99, parseInt(item.qty) || 1)),
    }));
    const data = await shopifyFetch(CART_PREVIEW_MUTATION, { lines });
    const result = data.cartCreate;
    if (result.userErrors?.length) return res.status(400).json({ error: result.userErrors[0].message });
    const cart = result.cart;
    const titleOf = (d) => d.title || d.code || 'Remise';
    // Remises au niveau du panier (ex. code BIENVENUE10)
    const cartDiscounts = (cart.discountAllocations || []).map(d => ({
      title:  titleOf(d),
      amount: parseFloat(d.discountedAmount.amount),
    }));
    // Shopify can split one client-side line into several internal lines
    // (e.g. a "buy 5 get 1 free" rule yields one qty=5 line + one qty=1 free
    // line for the same variantId). We aggregate the internal lines per
    // variantId so the cart UI can show one clean row per variant with the
    // exact promo title(s) and the post-discount price.
    const internalLines = (cart.lines?.edges || []).map(e => e.node);
    const allLineDiscountObjs = [];
    // Per-variant aggregation: subtotal, total, discount, discount titles, qty
    const byVariant = new Map();
    for (const n of internalLines) {
      const vid = n.merchandise?.id || null;
      const lineSub = parseFloat(n.cost.subtotalAmount.amount);
      const lineTot = parseFloat(n.cost.totalAmount.amount);
      const lineDiscount = Math.max(0, lineSub - lineTot);
      const qty = parseInt(n.quantity) || 0;
      if (vid) {
        const agg = byVariant.get(vid) || { subtotal: 0, total: 0, discount: 0, qty: 0, titles: new Set(), tags: (n.merchandise?.product?.tags) || [] };
        agg.subtotal += lineSub;
        agg.total    += lineTot;
        agg.discount += lineDiscount;
        agg.qty      += qty;
        for (const d of (n.discountAllocations || [])) {
          const amt = parseFloat(d.discountedAmount.amount);
          if (amt > 0) {
            const t = titleOf(d);
            if (t) agg.titles.add(t);
          }
        }
        byVariant.set(vid, agg);
      }
      for (const d of (n.discountAllocations || [])) {
        const amt = parseFloat(d.discountedAmount.amount);
        if (amt > 0) allLineDiscountObjs.push({ title: titleOf(d), amount: amt });
      }
    }
    // Summary list, aggregated by title, used to render "Remise · X: -Y €" rows
    const byTitle = {};
    [...cartDiscounts, ...allLineDiscountObjs].forEach(d => {
      if (d.amount <= 0) return;
      byTitle[d.title] = (byTitle[d.title] || 0) + d.amount;
    });
    const discounts = Object.entries(byTitle).map(([title, amount]) => ({ title, amount }));
    const discount  = discounts.reduce((s, d) => s + d.amount, 0);
    // Per-variant payload — client renders one row per variant with the
    // original/final price split and the promo title(s) underneath.
    // discountPct is rounded to 1 decimal; the client checks ≥ 99 to flip
    // the row into the "GRATUIT" visual treatment.
    const linesOut = items.map(item => {
      const agg = byVariant.get(item.variantId);
      if (!agg) {
        const qty = Math.max(1, Math.min(99, parseInt(item.qty) || 1));
        return { variantId: item.variantId, qty, subtotal: 0, total: 0, discount: 0, discountPct: 0, discountTitles: [] };
      }
      const pct = agg.subtotal > 0 ? (agg.discount / agg.subtotal) * 100 : 0;
      return {
        variantId:      item.variantId,
        qty:            agg.qty,
        subtotal:       agg.subtotal,
        total:          agg.total,
        discount:       agg.discount,
        discountPct:    Math.round(pct * 10) / 10,
        discountTitles: [...agg.titles],
      };
    });
    // Cart cost totals (post-discount, pre-shipping/tax)
    const subtotalDisplayed = parseFloat(cart.cost.subtotalAmount.amount) + discount; // pre-discount, for "Sous-total"
    const total             = parseFloat(cart.cost.totalAmount.amount);
    res.json({ subtotal: subtotalDisplayed, total, discount, discounts, lines: linesOut });
  } catch (err) {
    // Shopify limite le débit (« Throttled », déjà réessayé par shopifyFetch) : ce n'est pas une panne du site.
    // 429 + Retry-After, le navigateur garde ses totaux locaux (alerte Vercel du 12 octobre 2026 : 657 × 500).
    if (/throttled/i.test(err.message || '')) {
      console.warn('Cart preview throttled:', err.message);
      return res.status(429).set({ 'Cache-Control': 'no-store', 'Retry-After': '5' }).json({ error: 'too_many_requests' });
    }
    console.error('Cart preview error:', err.message);
    res.status(500).set('Cache-Control', 'no-store').json({ error: 'Erreur lors du calcul de la sélection.' });
  }
});
// Fresh availability for the exact variants and total quantities in the cart.
router.post('/api/cart/delivery', cartLimiter, async (req, res) => {
  res.set('Cache-Control', 'no-store');
  try {
    const items = normalizeItems(req.body?.items);
    res.json(await getDeliveryEstimate(items, shopifyFetch));
  } catch (err) {
    res.status(err.status || 503).json({ error: 'Impossible de vérifier le délai. Réessayez avant de payer.' });   // 400 = panier invalide ; panne amont = 503
  }
});
// UTM reçus du navigateur : seulement les 5 champs connus, valeurs courtes en texte simple.
const UTM_FIELDS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term'];
function cleanUtm(raw) {
  if (!raw || typeof raw !== 'object') return {};
  return Object.fromEntries(UTM_FIELDS.filter(k => typeof raw[k] === 'string' && raw[k].trim())
    .map(k => [k, raw[k].trim().replace(/[^\p{L}\p{N} ._\-+]/gu, '').slice(0, 100)]).filter(([, v]) => v));
}
// ─── API: CREATE CART → SHOPIFY CHECKOUT ───────────────
// Body: { items: [{ variantId, qty }], customer: { prenom, nom, email, telephone, projet, message } }
// Returns: { checkoutUrl } — redirect the browser to this URL
router.post('/api/cart/create', cartLimiter, async (req, res) => {
  res.set('Cache-Control', 'no-store');
  try {
    const { customer } = req.body || {};   // Express 5 : req.body est undefined sans corps JSON
    const items = normalizeItems(req.body?.items);
    const delivery = await getDeliveryEstimate(items, shopifyFetch);
    const project = realProject(customer?.projet);
    const checkedAt = new Date().toISOString();

    const lines = items.map(item => ({
      merchandiseId: item.variantId,
      quantity:      item.qty,
      attributes: [
        ...(delivery.lines.find(l => l.variantId === item.variantId)?.label
          ? [{ key: 'Délai estimé', value: delivery.lines.find(l => l.variantId === item.variantId).label }] : []),
        ...(delivery.lines.find(l => l.variantId === item.variantId)?.pickup
          ? [{ key: 'Retrait en boutique', value: pickupShort(delivery.lines.find(l => l.variantId === item.variantId).pickup) }] : []),
      ],
    }));

    // Pass customer context as cart note + attributes
    // (visible in Shopify admin → Orders → Notes / Attributes)
    const noteParts = delivery.label ? [`Délai estimé de la commande : ${delivery.label} (envoi groupé).`, 'Mode de réception : voir le mode choisi au paiement dans la commande Shopify.'] : [];
    if (delivery.pickup) noteParts.push(`Retrait en boutique : ${pickupShort(delivery.pickup)} (article le plus long).`);
    if (customer?.prenom || customer?.nom) {
      noteParts.push(`Client: ${[customer.prenom, customer.nom].filter(Boolean).join(' ')}`);
    }
    if (customer?.telephone) noteParts.push(`Tel: ${customer.telephone}`);
    if (project) noteParts.push(`Projet: ${project}`);
    if (customer?.message)   noteParts.push(`Message: ${customer.message.substring(0, 500)}`);

    const attributes = delivery.label ? [{ key: 'Délai estimé', value: delivery.label }, { key: 'Stock vérifié le', value: checkedAt }] : [];
    if (delivery.pickup) attributes.push({ key: 'Retrait en boutique', value: pickupShort(delivery.pickup) });
    if (customer?.prenom)    attributes.push({ key: 'Prenom',    value: customer.prenom });
    if (customer?.nom)       attributes.push({ key: 'Nom',       value: customer.nom });
    if (customer?.email)     attributes.push({ key: 'Email',     value: customer.email });
    if (customer?.telephone) attributes.push({ key: 'Telephone', value: customer.telephone });
    if (project) attributes.push({ key: 'Projet', value: project });
    // Campagne d'origine (UTM de la session, test publicitaire de décembre 2026) : visible dans la commande Shopify.
    const utm = cleanUtm(req.body?.utm);
    for (const [key, value] of Object.entries(utm)) attributes.push({ key, value });

    const data = await shopifyFetch(CART_CREATE_MUTATION, {
      lines,
      note:       noteParts.length ? noteParts.join('\n') : undefined,
      attributes: attributes.length ? attributes : undefined,
    });

    const result = data.cartCreate;
    if (result.userErrors?.length) {
      return res.status(400).json({ error: result.userErrors[0].message });
    }

    // Shopify returns checkoutUrl on the store's *primary* domain. The headless
    // storefront owns www.mikadodeco.be (served by Vercel), so checkout must run
    // on a Shopify-pointed subdomain. If SHOPIFY_CHECKOUT_DOMAIN is set (e.g.
    // shop.mikadodeco.be → CNAME shops.myshopify.com, set as Shopify primary),
    // force the checkout host to it so the redirect lands on Shopify, not Vercel.
    let checkoutUrl = result.cart.checkoutUrl;
    if (process.env.SHOPIFY_CHECKOUT_DOMAIN) {
      try {
        const u = new URL(checkoutUrl);
        u.host = process.env.SHOPIFY_CHECKOUT_DOMAIN;
        checkoutUrl = u.toString();
      } catch (_) { /* keep Shopify's original URL on parse failure */ }
    }

    // Les UTM suivent aussi jusqu'au paiement : Shopify rattache la commande à la campagne (page d'arrivée).
    if (Object.keys(utm).length) {
      try { const u = new URL(checkoutUrl); for (const [k, v] of Object.entries(utm)) u.searchParams.set(k, v); checkoutUrl = u.toString(); } catch (_) { /* adresse gardée telle quelle */ }
    }
    res.json({ checkoutUrl });

  } catch (err) {
    // 400 pour un corps invalide (normalizeItems), 500 pour une panne (Shopify, stock…).
    if (err.status !== 400) console.error('Cart create error:', err.message);
    res.status(err.status || 500).set('Cache-Control', 'no-store').json({ error: err.message || 'Erreur lors de la création de la sélection.' });
  }
});

export default router;
export { cleanUtm };
