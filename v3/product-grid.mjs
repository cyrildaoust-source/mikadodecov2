/* ---------- cartes produit (toutes les grilles) + ajout au panier délégué ---------- */
import { listingContext, selectionURL, productHref } from "./navigation.mjs";
import { productCardHTML, selectionLabel, selectionMark } from "./product-card.mjs";
import { cartQty, inCart, addToCart, removeFromCart } from "./cart.mjs";

// État du bouton d'une carte : « + » / « ✓ », libellé complet pour les lecteurs d'écran et l'info-bulle.
function paintAdd(btn) {
  const qty = cartQty(btn.dataset.variant), label = selectionLabel(qty), mark = selectionMark(qty);
  if (btn.textContent.trim() !== mark) btn.textContent = mark;
  btn.setAttribute('aria-pressed', String(qty > 0));
  btn.title = label;
  btn.setAttribute('aria-label', btn.dataset.name ? `${label} : ${btn.dataset.name}` : label);
}

// Encodes the current listing view as a token (coll:<h> |
// designer:<x> | brand:<x>) so a product link carries the path the user
// actually took — read by the PDP to build a CONTEXTUAL breadcrumb. Derived
// from location at card-render time; "" = no context (homepage / bare
// catalogue / PDP related) → the PDP shows the neutral catalogue trail.

export function productCard(p, source) {
  return productCardHTML(p, {source: typeof source === 'string' ? source : location.pathname + location.search, quantity: cartQty(p.variantId)});
}

/* delegated add-to-cart for any [data-add] button.
   Cards behave as a toggle: click adds 1; clicking when already in cart removes
   the whole line (quantity is adjusted on the selection page or PDP). */
export function bindAddToCart() {
  document.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-add]");
    if (!btn) return;
    e.preventDefault();
    const v = btn.dataset.variant;
    if (!v) return;
    if (inCart(v)) removeFromCart(v);
    else addToCart({ handle: btn.dataset.handle, variantId: v, name: btn.dataset.name, brand: btn.dataset.brand, price: parseFloat(btn.dataset.price) || 0, image: btn.dataset.image, max: btn.dataset.max ? Number(btn.dataset.max) : null });
    if (btn.classList.contains('pcard__add')) paintAdd(btn);
  });
  // Keep every [data-add] label in sync when the cart changes elsewhere.
  document.addEventListener("cart:change", () => syncCardLabels());
  // Cartes envoyées par le serveur : libellé « Dans la sélection » des articles du panier.
  syncCardLabels();
}
export function syncCardLabels(root = document) {
  root.querySelectorAll("[data-add]").forEach((b) => {
    const v = b.dataset.variant;
    if (v && !b.disabled && b.classList.contains('pcard__add')) paintAdd(b);
  });
}

// Recalcule les liens après une pagination sans toucher aux cartes partagées.
export function syncProductLinks(root = document) {
  const source = selectionURL(location.pathname + location.search);
  if (!source) return;
  root.querySelectorAll('.pcard a[href*="/produit.html?"]').forEach(a => {
    const params = new URL(a.href).searchParams;
    a.href = productHref({ handle: params.get('handle'), id: params.get('id') }, source, params.get('variant'));
  });
}

let selectionRestored = false;
export function restoreSelectionPosition(root = document) {
  if (selectionRestored || !location.hash.startsWith('#product-')) return;
  const handle = location.hash.slice(9);
  const card = [...root.querySelectorAll('.pcard__media')].find(a => a.getClientRects().length && new URL(a.href).searchParams.get('handle') === handle);
  if (!card) return;
  selectionRestored = true;
  requestAnimationFrame(() => {
    let saved;
    try { saved = JSON.parse(sessionStorage.getItem('mikado-selection-position')); } catch {}
    if (saved?.source === selectionURL(location.pathname + location.search + location.hash)) window.scrollTo({ top: saved.top, behavior: 'instant' });
    else card.scrollIntoView({ block: 'center', behavior: 'instant' });
  });
}
