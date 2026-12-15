/* ---------- panier (sélection) — localStorage ---------- */
export const CART_KEY = "mikado_v3_cart";
// Même borne que le serveur (normalizeItems, lib/delivery-estimate.js) : au-delà, le paiement refuse le panier.
export const MAX_QTY = 99;
// Même borne que le serveur : au-delà de 50 lignes, le paiement refuse le panier (normalizeItems).
export const MAX_LINES = 50;

// Plafond d'une ligne : 99, ou le stock d'un article en promotion (`max`, posé à l'ajout) :
// une remise de déstockage ne dépasse jamais le stock, panier compris (AGENTS.md, Promotions Shopify).
export function lineCap(item) {
  const m = Number(item?.max);
  return Number.isInteger(m) && m >= 1 ? Math.min(MAX_QTY, m) : MAX_QTY;
}
const clampQty = (qty, item) => Math.max(1, Math.min(lineCap(item), parseInt(qty) || 1));

// Empreinte du panier (variantes et quantités) : un aperçu des remises ne vaut que pour le panier qu'il a calculé.
export function cartKey(items) {
  return (items || []).map((i) => `${i.variantId}*${i.qty || 1}`).sort().join("|");
}
// Aperçu à afficher pour ce panier : celui calculé pour ce panier exact, sinon aucun (totaux locaux).
export function previewFor(preview, cart) {
  return preview && preview.key === cartKey(cart) ? preview : null;
}

// Cart items: { variantId, qty, handle, name, brand, price, image, max? }
// Migration on read: legacy items missing qty → qty=1. Items with no variantId
// are filtered out (defensive — a bug in older builds could create them and
// they all collide under the empty-string key). Quantité bornée à lineCap ;
// deux lignes d'une même variante (anciens paniers) n'en font qu'une.
export function readCart() {
  try {
    const raw = JSON.parse(localStorage.getItem(CART_KEY)) || [];
    if (!Array.isArray(raw)) return [];
    const cart = [];
    for (const i of raw) {
      if (!i || !i.variantId) continue;
      const qty = Math.max(1, parseInt(i.qty) || 1);
      const prev = cart.find((c) => c.variantId === i.variantId);
      if (prev) prev.qty = clampQty(prev.qty + qty, prev);
      else cart.push({ ...i, qty: clampQty(qty, i) });
    }
    return cart.slice(0, MAX_LINES);
  } catch { return []; }
}
export function writeCart(items) {
  localStorage.setItem(CART_KEY, JSON.stringify(items));
  document.dispatchEvent(new CustomEvent("cart:change"));
}
export function inCart(variantId) { return !!variantId && readCart().some((i) => i.variantId === variantId); }
export function cartQty(variantId) {
  if (!variantId) return 0;
  const item = readCart().find((i) => i.variantId === variantId);
  return item ? item.qty : 0;
}
export function addToCart(item, qty = 1) {
  if (!item || !item.variantId) return readCart();
  const n = Math.max(1, parseInt(qty) || 1);
  const cart = readCart();
  const idx = cart.findIndex((i) => i.variantId === item.variantId);
  if (idx >= 0) {
    if ("max" in item) cart[idx].max = item.max;           // dernier stock connu de l'article en promotion
    cart[idx].qty = clampQty((cart[idx].qty || 1) + n, cart[idx]);
  } else if (cart.length >= MAX_LINES) {
    // Panier plein : rien n'est ajouté ; le tiroir s'ouvre et explique pourquoi (cart-drawer.mjs).
    document.dispatchEvent(new CustomEvent("cart:full", { detail: { item } }));
    return cart;
  } else cart.push({ ...item, qty: clampQty(n, item) });
  writeCart(cart);
  // `cart:add` fires ONLY on an actual add (not on qty edits / removals, which
  // go through writeCart → cart:change only). The cart drawer opens on this.
  document.dispatchEvent(new CustomEvent("cart:add", { detail: { item, qty: n } }));
  return cart;
}
export function setCartQty(variantId, qty) {
  const cart = readCart();
  const idx = cart.findIndex((i) => i.variantId === variantId);
  if (idx < 0) return cart;
  cart[idx].qty = clampQty(qty, cart[idx]);
  writeCart(cart);
  return cart;
}
export function removeFromCart(variantId) {
  writeCart(readCart().filter((i) => i.variantId !== variantId));
}
// Remove by position. Robust against items missing a variantId (e.g. variant-less
// products stored with variantId = null), which removeFromCart can't target.
export function removeFromCartAt(index) {
  const cart = readCart();
  if (index < 0 || index >= cart.length) return cart;
  cart.splice(index, 1);
  writeCart(cart);
  return cart;
}
export function cartCount() {
  return readCart().reduce((s, i) => s + (i.qty || 1), 0);
}
export function syncBadge() {
  const n = cartCount();
  document.querySelectorAll("[data-cart-count]").forEach((el) => {
    el.textContent = n;
    el.classList.toggle("is-empty", n === 0);
  });
}

/* Real cart totals + automatic discount allocations from Shopify
   (POST /api/cart/preview). Debounced ~500ms, stale responses dropped via a
   sequence counter, silent network fallback. `onUpdate(preview|null)` fires with
   the payload, or null on empty cart / failure (→ caller keeps the client-side
   pre-discount subtotal). The payload carries `key` = cartKey of the cart it was
   computed for; render through previewFor(preview, readCart()) so a reply never
   shows its discounts on a cart that changed since (verification/panier/Apercu.tla).
   Returns `{ schedule }`. */
export function createCartPreview(onUpdate, delay = 500) {
  let timer = null, seq = 0;
  function schedule() {
    clearTimeout(timer);
    timer = setTimeout(async () => {
      const cart = readCart();
      const mySeq = ++seq;                         // un panier vidé périme aussi la requête en vol
      if (!cart.length) { onUpdate(null); return; }
      const key = cartKey(cart);
      try {
        const res = await fetch("/api/cart/preview", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ items: cart.map((i) => ({ variantId: i.variantId, qty: i.qty || 1 })) }),
        });
        if (!res.ok) throw new Error("preview " + res.status);
        const data = await res.json();
        if (mySeq !== seq) return;                 // a newer request superseded this one
        onUpdate({ ...data, key });
      } catch (e) {
        if (mySeq === seq) onUpdate(null);          // silent: keep local pre-discount totals
        console.warn("[cart] preview unavailable:", e.message);
      }
    }, delay);
  }
  return { schedule };
}
