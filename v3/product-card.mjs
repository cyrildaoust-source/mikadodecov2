// Pure shared card markup: rendered by Express and enhanced in the browser.
import {escapeHtml, priceLabel} from './format.mjs';
import {productHref} from './navigation.mjs';
import {finishHTML} from './product-finishes.mjs';

// Un délai (« 2–3 jours », « 9–13 jours ouvrés ») ne se coupe jamais entre ses chiffres et son unité.
const keepDelay = (html) => html.replace(/(\d+–\d+) (\S+)/, '<span class="pcard__nw">$1&nbsp;$2</span>');
// Bouton discret posé sur la photo (audit du 14 novembre 2026) : « + » puis « ✓ » ; le libellé complet est lu
// par les lecteurs d'écran et affiché en info-bulle.
export function selectionLabel(quantity) {
  return quantity === 0 ? 'Ajouter à la sélection' : quantity === 1 ? 'Dans la sélection' : `Dans la sélection (${quantity})`;
}
export const selectionMark = quantity => (quantity > 0 ? '✓' : '+');

// FR plurals — overrides for option names where the naive "+ s" rule misleads.
const VARIANT_PLURALS = {
  "Couleur": "finitions",
  "Coloris": "finitions",
  "Taille": "tailles",
  "Dimensions": "dimensions",
  "Structure": "structures",
  "Coussin": "coussins",
  "Patin": "patins",
  "Assise": "assises",
  "Essence bois": "essences de bois",
  "Couleur cadre": "finitions de cadre",
  "Modèle": "modèles",
  "Finition": "finitions",
  "Forme": "formes",
  "Geste": "gestes",
};
const pluralize = (name) => VARIANT_PLURALS[name] || (name.toLowerCase().endsWith("s") ? name.toLowerCase() : name.toLowerCase() + "s");

// "25 couleurs" · "3 tailles" · "120 variantes" — empty string when the product
// has a single variant or only one distinct value on its primary option.
function variantBadge(p) {
  if (Array.isArray(p?.variantOptions)) {
    const ranked = [...p.variantOptions].sort((a,b)=>b.count-a.count);
    if (ranked[0]?.count > 1) return `${ranked[0].count} ${pluralize(ranked[0].name)}`;
    return p.variantCount > 1 ? `${p.variantCount} variantes` : '';
  }
  const vs = Array.isArray(p?.variants) ? p.variants : [];
  if (vs.length < 2) return "";
  // primary option: the one with the most distinct values; ties → first option
  const tally = {};
  for (const v of vs) for (const o of (v.options || [])) {
    if (!o?.name) continue;
    tally[o.name] = tally[o.name] || new Set();
    tally[o.name].add(o.value);
  }
  const ranked = Object.entries(tally).sort((a, b) => b[1].size - a[1].size);
  if (!ranked.length) return `${vs.length} variantes`;
  const [name, values] = ranked[0];
  if (values.size < 2) return vs.length > 1 ? `${vs.length} variantes` : "";
  return `${values.size} ${pluralize(name)}`;
}

// Photos Shopify à la taille de la carte : deux colonnes sur mobile, quatre au plus ailleurs.
// Le CDN sert du WebP aux navigateurs qui l'acceptent ; une seule largeur par paramètre.
const CARD_WIDTHS = [360, 480, 600];
const CARD_SIZES = "(max-width: 760px) 50vw, 25vw";
function cardImageAttrs(url) {
  if (!url || !url.includes("cdn.shopify.com")) return `src="${escapeHtml(url || "")}"`;
  const at = width => { const u = new URL(url); u.searchParams.set("width", width); u.searchParams.set("format", "webp"); return u.href; };
  return `src="${escapeHtml(at(600))}" srcset="${escapeHtml(CARD_WIDTHS.map(w => at(w) + " " + w + "w").join(", "))}" sizes="${CARD_SIZES}" width="600" height="600"`;
}
// Écran tactile sans survol : une image vide remplace la photo de survol, jamais téléchargée.
const NO_HOVER = '<source media="(hover: none)" srcset="data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==">';

// Carte cadeau Shopify : rien à expédier (même texte côté serveur, lib/catalog-filters.js).
const GIFT_CARD_LABEL = "Envoyée par e-mail";

export function productCardHTML(p, {source = '', quantity = 0, interactive = true} = {}) {
  const href = escapeHtml(productHref(p, typeof source === 'string' ? source : ''));
  const alt = p.image2 && p.image2 !== p.image ? `<picture>${NO_HOVER}<img class="alt" ${cardImageAttrs(p.image2)} alt="" loading="lazy" decoding="async" /></picture>` : "";
  const badge = p.badge === "nouveau" ? `<span class="tag">Nouveau</span>`
    : p.badge === "bestseller" ? `<span class="tag">Coup de cœur</span>`
    : p.badge === "limite" ? `<span class="tag">Édition limitée</span>` : "";
  // « Livré avant Noël » (ADR 0016) : calculé par le serveur pour les deux états de la fiche ; la carte
  // choisit selon le stock réel de la finition affichée. Absent hors saison (p.christmas = null).
  const noel = p.christmas && (p.inStock ? p.christmas.inStock : p.christmas.onOrder);
  const tag = badge + (noel ? `<span class="tag tag--noel">Livré avant Noël</span>` : "")
    // Offre du moment posée par le serveur (Black Month : « −20 % dès 200 € de mobilier » sous le minimum).
    + (p.offerTag ? `<span class="tag tag--offer">${escapeHtml(p.offerTag)}</span>` : "");
  return `
    <div class="pcard">
      <div class="pcard__top">
      <a class="pcard__media" href="${href}" aria-label="${escapeHtml(p.name)}">
        <div class="pcard__tags">${tag}</div>
        <div class="pcard__offers">
          <span class="pcard__promo" data-promo-slot hidden></span>
          ${p.compareAt && p.price != null && p.compareAt > (p.priceIsExact ? p.price : p.priceMin ?? p.price) ? `<span class="pcard__sale">−${Math.round((p.compareAt - (p.priceIsExact ? p.price : p.priceMin ?? p.price)) / p.compareAt * 100)}%</span>` : ""}
        </div>
        <img class="main" ${cardImageAttrs(p.image)} alt="${escapeHtml(p.name + (p.finishLabel ? ' · ' + p.finishLabel : ''))}" loading="lazy" decoding="async" />
        ${alt}
      </a>
      ${interactive ? `<button class="pcard__add" type="button" data-add
        ${p.purchaseDisabled ? 'disabled' : ''} aria-pressed="${quantity > 0}"
        data-variant="${escapeHtml(p.variantId)}" data-handle="${escapeHtml(p.handle || p.id)}"
        data-name="${escapeHtml(p.name)}" data-brand="${escapeHtml(p.brand || "")}"
        data-price="${p.cartPrice ?? p.price ?? 0}" data-image="${escapeHtml(p.image || "")}"${Number.isInteger(p.cartMax) && p.cartMax >= 1 ? ` data-max="${p.cartMax}"` : ""}
        aria-label="${p.purchaseDisabled ? 'Indisponible' : selectionLabel(quantity)} : ${escapeHtml(p.name)}" title="${p.purchaseDisabled ? 'Indisponible' : selectionLabel(quantity)}">${selectionMark(quantity)}</button>` : ''}
      </div>
      <div class="pcard__brand">${escapeHtml(p.brand || "")}</div>
      <div class="pcard__row">
        <a class="pcard__name" href="${href}">${escapeHtml(p.name)}</a>
        ${variantBadge(p) ? `<span class="pcard__variants">${escapeHtml(variantBadge(p))}</span>` : ""}
      </div>
      ${finishHTML(p)}
      ${p.giftCard
        ? `<div class="pcard__avail"><span class="pcard__dot pcard__dot--stock" aria-hidden="true"></span>${GIFT_CARD_LABEL}</div>`
        : p.availabilityLabel
        ? `<div class="pcard__avail"><span class="pcard__dot pcard__dot--${p.inStock ? 'stock' : 'order'}" aria-hidden="true"></span><span>${keepDelay(escapeHtml(p.availabilityLabel))}</span></div>`
        : p.inStock
        ? `<div class="pcard__avail"><span class="pcard__dot pcard__dot--stock" aria-hidden="true"></span><span>En stock · <span class="pcard__nw">livraison 2–3 jours</span></span></div>`
        : `<div class="pcard__avail"><span class="pcard__dot pcard__dot--order" aria-hidden="true"></span><span>${p.longDelay ? "Sur commande · délai sur demande" : "Livraison " + `<span class="pcard__nw">${escapeHtml(p.leadTimeLabel || "3–4 semaines")}</span>`}</span></div>`}
      <div class="pcard__price">${priceLabel(p)}</div>
    </div>`;
}
