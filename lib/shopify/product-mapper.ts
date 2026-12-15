import { splitDimensionMedia } from '../dimension-media.ts';
import productVariant from '../../v3/product-variant.js';   // module partagé avec le navigateur (UMD)
const { selectInitialVariant } = productVariant;

import { leadTimeFor, PICKUP_READY } from '../lead-time.ts';
import { flagsFor } from '../christmas.ts';
import { holidayNotice } from '../holiday-notice.ts';
import { isPromoTagged } from '../promo-tags.ts';
import type { ProductNode, ProductRefNode, VariantNode } from './types.ts';

// Map fine-grained Shopify product types (Fermob/HAY use FR labels) to the
// 6 top-level frontend categories. Anything unmatched falls through to "objets".
const CATEGORY_MAP: Record<string, string[]> = {
  assises:    ['chaise', 'chaise haute', 'fauteuil', 'fauteuil à bascule', 'banc', 'tabouret', 'pouf', 'repose-pieds'],
  tables:     ['table', 'table basse', 'table à rallonge'],
  luminaires: ['applique', 'lampadaire', 'lampe baladeuse', 'lampe de bureau', 'lampe de chevet', 'lampe de table', 'lampe à pince', 'pied de lampe'],
  rangements: ['caisse de rangement', 'patère'],
  exterieur:  ['accessoires de grill extérieur', 'housse de protection', 'jardinière'],
};
const TYPE_TO_CATEGORY: Record<string, string> = Object.fromEntries(Object.entries(CATEGORY_MAP).flatMap(([cat, types]) => types.map((t) => [t, cat])));

// Shopify's CDN resizes + reformats images on the fly via URL params, but
// does NOTHING by default: it hands us the full-res original. For product
// CARDS (1:1, rendered ≈300px CSS / 600px retina) that's megabytes wasted.
// shopifyResize() appends `width=<w>&format=webp` so the CDN returns a
// card-sized WebP instead. Two gotchas baked in here:
//   1. `format=webp` is REQUIRED — `width=` alone still serves JPEG.
//   2. These URLs already carry a `?v=…` cache-buster, so we must join with
//      `&` when a query already exists (`?` otherwise), never blindly with `?`.
// Only cdn.shopify.com URLs are touched; local /images/… assets pass through
// untouched. The PDP gallery (images[]) + variant images resize to
// PDP_IMAGE_WIDTH, and the gallery thumbnail strip (thumbs[]) to PDP_THUMB_WIDTH
// — the most-visited page no longer ships multi-MB originals.
// Poids publié en kg (nombre) : « 12,5 kg ». Une valeur déjà rédigée reste telle quelle.
function formatKilograms(value: unknown): string {
  const text = String(value ?? '').trim();
  if (!text) return '';
  return /^\d+(?:[.,]\d+)?$/.test(text) ? text.replace('.', ',') + ' kg' : text;
}

// Valeurs de remplissage laissées par l'import : jamais affichées sur une fiche.
const PLACEHOLDER = /^(?:non renseign[ée]e?s?|n\/?a|nan|none|null|undefined|[-—–]|tbd|à compléter)$/i;

function shopifyResize<T extends string | null | undefined>(url: T, width: number): T | string {
  if (!url || typeof url !== 'string' || !url.includes('cdn.shopify.com')) return url;
  const sep = url.includes('?') ? '&' : '?';
  return `${url}${sep}width=${width}&format=webp`;
}

// Target width (px) for the 1:1 product-card thumbnail. ~300px CSS box on the
// PLP/home grids, doubled for retina. Bumping this is the single knob for card
// image sharpness vs. weight.
const CARD_IMAGE_WIDTH = 600;

// PDP gallery widths. PDP_IMAGE_WIDTH = the DEFAULT (src) width of the main
// product image; the front layers a srcset on top (800/1280/2048w) so large
// retina desktops stay sharp and phones stay light — this 1400px value is just
// the no-srcset fallback. Gallery images[] AND variant images resize to it (the
// front's URL matching strips the query, so any width still matches).
// PDP_THUMB_WIDTH = the 74px thumbnail strip under the main (×~3 for retina).
const PDP_IMAGE_WIDTH = 1400;
const PDP_THUMB_WIDTH = 240;

function formatCapacityLitres(value: unknown): string {
  const text = String(value ?? '').trim().replace(',', '.');
  if (!/^\d+(?:\.\d+)?$/.test(text) || Number(text) <= 0) return '';
  return text.replace('.', ',') + ' L';
}

// Description de fiche : le champ texte de Shopify colle les paragraphes sans espace (« éditée par Vitra.L’œuvre… »,
// relecture du 25 octobre 2026). On repart du HTML : un paragraphe par bloc, séparés par une ligne vide.
const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'", apos: "'", nbsp: '\u00a0' };
function descriptionText(html: string | null | undefined, fallback?: string | null): string {
  if (!html) return fallback || '';
  const text = String(html)
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|h[1-6]|blockquote|tr)>/gi, '\n\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&(#\d+|#x[0-9a-f]+|[a-z0-9]+);/gi, (m, e: string) => e[0] === '#' ? String.fromCodePoint(e[1]?.toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)) : (ENTITIES[e.toLowerCase()] ?? m));
  const paragraphs = text.split(/\n\s*\n/).map(p => p.replace(/[ \t]*\n[ \t]*/g, '\n').replace(/[ \t]+/g, ' ').trim()).filter(Boolean);
  return paragraphs.join('\n\n') || fallback || '';
}

function mapProduct(node: ProductNode, opts: { full?: boolean } = {}) {
  // `full` adds PDP-only fields (gallery thumbs[]) that list endpoints don't read,
  // so PLP/home/collection payloads stay lean. firstImageRaw stays ungated (1 url).
  const full = opts.full === true;
  const { photos, dimensions: dimensionImages } = splitDimensionMedia(node);
  const meta: Record<string, string> = {};
  (node.metafields || []).filter(Boolean).forEach(m => { if (m && !PLACEHOLDER.test(String(m.value).trim())) meta[m.key] = m.value; });
  const variant: VariantNode | null = selectInitialVariant((node.variants?.edges || []).map(e => e.node), {
    coverUrl: node.featuredImage?.url || node.images?.edges?.[0]?.node?.url,
  });
  // `price` is the selected variant's price (what gets stored in the cart when
  // adding from a product card). `priceMin` / `priceMax` come from Shopify's
  // priceRange and cover every variant. The front-end shows "À partir de"
  // when priceMin < priceMax.
  const price    = parseFloat(variant?.price?.amount || node.priceRange.minVariantPrice.amount);
  const priceMin = parseFloat(node.priceRange.minVariantPrice.amount);
  const priceMax = parseFloat(node.priceRange.maxVariantPrice?.amount || node.priceRange.minVariantPrice.amount);
  const _caMin = parseFloat(node.compareAtPriceRange?.minVariantPrice?.amount || '0');
  const compareAt = _caMin > priceMin + 0.5 ? _caMin : null;
  // Tags: use "badge:nouveau", "badge:limite", "badge:bestseller", "featured" conventions
  const badgeTag = node.tags.find(t => t.startsWith('badge:'))?.replace('badge:', '') || null;
  const rawType  = (node.productType || '').toLowerCase().trim();
  // Délai annoncé hors stock : règles par marque et famille + exceptions de la fiche (lib/lead-time.js, ADR 0015).
  const collections = (node.collections?.edges || []).flatMap(e => (e.node?.handle ? [e.node.handle] : []));
  const leadTime = leadTimeFor({ vendor: node.vendor, collections, tags: node.tags || [], leadTime: meta.lead_time });
  // Carte cadeau Shopify (isGiftCard) : envoyée par e-mail, jamais de délai ni de repère de livraison.
  const giftCard = node.isGiftCard === true;
  return {
    id:          node.id,
    handle:      node.handle || '',
    variantId:   variant?.id || null,
    name:        node.title,
    brand:       node.vendor || '',
    designer:    meta.designer    || '',
    year:        parseInt(meta.year || meta.year_designed || '') || null,
    category:    TYPE_TO_CATEGORY[rawType] || 'objets',
    productType: rawType,
    subcategory: meta.subcategory || node.tags.find(t => t.startsWith('sub:'))?.replace('sub:', '') || '',
    material:    meta.material    || meta.materiaux || '',
    dimensions:  meta.dimensions  || '',
    ...(full ? { dimensionImages: dimensionImages.map(i => ({ url: shopifyResize(i.url, PDP_IMAGE_WIDTH), alt: i.altText || 'Dessin de dimensions' })) } : {}),
    // Caractéristiques PDP additionnelles (métafields custom.* — vides tant que
    // l'importer Shopify n'a pas créé+rempli les définitions ; lues seulement par
    // PRODUCT_QUERY → s'affichent toutes seules une fois remplies, sans déploiement).
    usage:       meta.usage       || '',
    entretien:   meta.entretien   || meta.care_instructions || '',
    collection:  meta.collection_name || '',
    manufacturer: meta.manufacturer   || '',
    capacity:    formatCapacityLitres(meta.capacity_l),
    martindale:  meta.martindale  || '',
    origin:      meta.country_of_origin || meta.origin || '',   // clé canonique de l'importateur d'abord ; custom.origin = ancien champ, en repli (issue #221)
    weight:      meta.weight      || formatKilograms(meta.weight_kg),
    warranty:    meta.warranty    || '',
    certifications:     meta.certifications      || '',
    testsAndStandards:  meta.tests_and_standards || '',
    lightingType:            meta.lighting_type            || '',
    lightSourceType:         meta.light_source_type         || '',
    ledType:                 meta.led_type                  || '',
    power:                   meta.power_w                   || '',
    voltage:                 meta.voltage_v                 || '',
    colorTemperature:        meta.color_temperature_k       || '',
    dimming:                 meta.dimming                   || '',
    batteryRuntime:          meta.battery_runtime           || '',
    chargingTime:            meta.charging_time             || '',
    cableDetails:            meta.cable_details             || '',
    ipRating:                meta.ip_rating                 || '',
    safetyClass:             meta.safety_class              || '',
    energyLabel:             meta.energy_label              || '',
    lightSourceReplaceable:  meta.light_source_replaceable  || '',
    constructionMaterials:   meta.construction_materials    || '',
    infosElectriques:        meta.infos_electriques          || '',
    price,
    priceMin,
    priceMax,
    compareAt,
    // Availability badge — "À voir en boutique" when the article is
    // physically present (regardless of finish/colour — it's an invitation
    // to come see the model, not a real-time stock count). Anything else
    // ships from the supplier under the standard promise.
    inStock:     (typeof node.totalInventory === 'number') && node.totalInventory > 0,
    longDelay:   leadTime.onRequest,
    leadTimeLabel: leadTime.label,
    // Retrait en boutique (Cyril, 17 oct. 2026) : en stock, prêt sous 24 h ; à commander, le même délai que la livraison.
    pickupReady: PICKUP_READY,
    giftCard,
    // « Livré avant Noël » (ADR 0016, lib/christmas.js) : les deux états de la fiche, null hors saison ;
    // la carte et la fiche choisissent selon le stock réel de la variante.
    christmas:   giftCard ? null : flagsFor(leadTime),
    // Message des fêtes (lib/holiday-notice.js) : la fiche ne l'affiche que pour une variante à commander.
    holidayNotice: giftCard ? null : holidayNotice(),
    // Raw Shopify tags exposed so the front can react to product flags
    // (e.g. `delai-long`, `badge:nouveau`) without an extra API.
    tags:        node.tags || [],
    // En promotion au sens du contrat (balises de raison, lib/promo-tags.ts) : la fiche plafonne l'ajout au stock.
    promoTagged: isPromoTagged(node.tags),
    // Shopify collection handles this product belongs to. Lets the front
    // render true collection pages (Mobilier d'extérieur…) instead of
    // tag-filtered catalog views.
    collections,
    // (kept for backward compat with the PDP metafield — separate from brand lead-time)
    leadTime:    meta.lead_time   || '',
    description: descriptionText(node.descriptionHtml, node.description),
    // Card thumbnail → card-width WebP. The full-res original still feeds the
    // PDP through images[]/variant images below (left untouched on purpose).
    image:       shopifyResize(node.featuredImage?.url || node.images?.edges?.[0]?.node?.url || '', CARD_IMAGE_WIDTH),
    // image2 = first image that isn't the featured one — used for on-hover swap.
    // Dedup runs on the RAW urls; only the chosen url is resized afterwards.
    image2:      (() => {
      const featured = node.featuredImage?.url;
      const imgs = photos.map(i => i.url);
      const second = imgs.find(u => u !== featured) || imgs[1] || null;
      return second ? shopifyResize(second, CARD_IMAGE_WIDTH) : null;
    })(),
    // images = ordered list for the PDP gallery main image — resized webp. Stays
    // index-parallel to thumbs[] below (same source/order/filter) so the front
    // maps a clicked thumbnail back to its full-width image by index.
    images:      photos.map(i => shopifyResize(i.url, PDP_IMAGE_WIDTH)),
    // thumbs[] (gallery strip, ~8 urls/produit) n'est lu que par la PDP → gated
    // derrière `full` pour ne pas alourdir les réponses liste (PLP/accueil/collections).
    ...(full ? { thumbs: photos.map(i => shopifyResize(i.url, PDP_THUMB_WIDTH)) } : {}),
    ...(full ? { seoTitle: node.seo?.title || '', seoDescription: node.seo?.description || '' } : {}),
    // firstImageRaw = première image NON redimensionnée (1 url, ungated). La route
    // SSR OG/JSON-LD s'en sert : elle veut un JPEG (scrapers sociaux gèrent mal le
    // WebP en og:image) à sa propre largeur — découplé de images[] (webp galerie).
    firstImageRaw: (node.images?.edges?.[0]?.node?.url) || '',
    // variants = all variants with their selected options, used by the PDP variant picker.
    // Variant image resized to PDP_IMAGE_WIDTH — SAME width as the gallery, so the
    // front's URL matching (active thumb / variant switch) keeps resolving.
    variants:    (node.variants?.edges || []).flatMap(e => (e.node ? [e.node] : [])).map(v => ({
      id: v.id,
      title: v.title,
      sku: v.sku || '',
      barcode: v.barcode || '',
      price: parseFloat(v.price?.amount ?? ''),
      compareAtPrice: parseFloat(v.compareAtPrice?.amount ?? '') || null,
      available: v.availableForSale,
      // Vrai stock disponible (Storefront) — distinct de availableForSale qui reste
      // true en oversell (inventoryPolicy: CONTINUE). null si le scope ne l'expose pas.
      qty: v.quantityAvailable ?? null,
      options: (v.selectedOptions || []).map(o => ({ name: o.name, value: o.value })),
      image: shopifyResize(v.image?.url || null, PDP_IMAGE_WIDTH),
    })),
    badge:       badgeTag,
    available:   node.availableForSale && (variant?.availableForSale ?? true),
    featured:    node.tags.some(t => t.toLowerCase() === 'featured'),
  };
}

// Maps ONE product reference (from a Search & Discovery recommendation
// metafield) to the card shape productCard() expects. Lighter than mapProduct:
// only the fields a card renders (image resized to card width, price range,
// first-variant id for add-to-cart, availability). The relations themselves
// live in Shopify — nothing here is hardcoded.
function mapProductRef(n: ProductRefNode | null | undefined) {
  if (!n) return null;
  const v = n.selectedOrFirstAvailableVariant || n.variants?.nodes?.find(v => v?.availableForSale) || n.variants?.nodes?.[0];
  const tags = n.tags || [];
  // Même résolution que mapProduct : le métachamp custom.lead_time (exception de la fiche) prime sur le tag delai-long.
  const leadTimeText = n.leadTime?.value && !PLACEHOLDER.test(String(n.leadTime.value).trim()) ? String(n.leadTime.value) : "";
  const leadTime = leadTimeFor({ vendor: n.vendor, collections: (n.collections?.edges || []).flatMap(e => (e.node?.handle ? [e.node.handle] : [])), tags, leadTime: leadTimeText });
  const longDelay = leadTime.onRequest;
  const featured = n.featuredImage?.url;
  const imgs = (n.images?.nodes || []).flatMap(i => (i?.url ? [i.url] : []));
  const second = imgs.find(u => u !== featured) || imgs[1] || null;
  const priceMin = parseFloat(n.priceRange?.minVariantPrice?.amount ?? v?.price?.amount ?? '0');
  const priceMax = parseFloat(n.priceRange?.maxVariantPrice?.amount ?? String(priceMin));
  const _caMinR = parseFloat(n.compareAtPriceRange?.minVariantPrice?.amount || '0');
  const compareAt = _caMinR > priceMin + 0.5 ? _caMinR : null;
  // Parité visuelle avec les cartes du catalogue : on émet les MÊMES champs que
  // productCard lit via mapProduct — disponibilité/délai HONNÊTES (longDelay /
  // leadTimeLabel, sinon un article delai-long afficherait à tort « Livraison
  // 3-4 semaines »), image de survol (image2) et badge éditorial. Seul le badge
  // « X finitions » est omis : le calculer imposerait variants(first:250) ×
  // jusqu'à 24 références, un coût Storefront disproportionné pour cette section.
  return {
    id:        n.id,
    handle:    n.handle || '',
    variantId: v?.id || null,
    name:      n.title,
    brand:     n.vendor || '',
    productType: (n.productType || '').toLowerCase().trim(),
    tags,
    price:     parseFloat(v?.price?.amount ?? String(priceMin)),
    priceMin,
    priceMax,
    compareAt,
    image:     shopifyResize(featured || '', CARD_IMAGE_WIDTH),
    image2:    second ? shopifyResize(second, CARD_IMAGE_WIDTH) : null,
    badge:     tags.find(t => t.startsWith('badge:'))?.replace('badge:', '') || null,
    inStock:   (typeof n.totalInventory === 'number') && n.totalInventory > 0,
    longDelay,
    leadTimeLabel: leadTime.label,
    giftCard:  n.isGiftCard === true,
    christmas: n.isGiftCard === true ? null : flagsFor(leadTime),
    available: n.availableForSale === true && v?.availableForSale === true,
  };
}


// Fiche telle que le site la sert (API, rendu SSR, index du catalogue).
export type Product = ReturnType<typeof mapProduct>;
export type ProductVariant = Product['variants'][number];
// Carte légère d'une référence (recommandations).
export type ProductRef = NonNullable<ReturnType<typeof mapProductRef>>;

export { mapProduct, mapProductRef, shopifyResize, formatCapacityLitres, CARD_IMAGE_WIDTH, descriptionText };
