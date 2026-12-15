// Rejeu sur le vrai createCartPreview (v3/cart.mjs) des chemins trouvés par TLC dans verification/panier/Apercu.tla :
// une réponse d'aperçu qui arrive après une modification du panier ne montre jamais sa remise sur le nouveau panier.
import { test } from 'node:test';
import assert from 'node:assert/strict';

const store = new Map();
globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)) };
globalThis.document = { dispatchEvent() {}, querySelectorAll: () => [] };
const { CART_KEY, readCart, createCartPreview, previewFor } = await import('../v3/cart.mjs');

const A = [{ variantId: 'gid://shopify/ProductVariant/1', qty: 1, price: 100 }];
const B = [{ variantId: 'gid://shopify/ProductVariant/1', qty: 2, price: 100 }];
const setCart = (items) => store.set(CART_KEY, JSON.stringify(items));
const tick = () => new Promise((r) => setTimeout(r, 5));

// fetch dont le test choisit l'ordre des réponses.
function controlledFetch() {
  const pending = [];
  globalThis.fetch = (_url, { body }) => new Promise((resolve) => pending.push({ body: JSON.parse(body), resolve }));
  return (i, discount) => pending[i].resolve({ ok: true, json: async () => ({ discount, discounts: [{ title: 'Remise', amount: discount }], lines: [] }) });
}

test('réponse pour A arrivée après le passage à B : aucune remise affichée sur B', async () => {
  const reply = controlledFetch();
  let last = null;
  const preview = createCartPreview((data) => { last = data; }, 0);
  setCart(A); preview.schedule(); await tick();          // requête pour A en vol
  setCart(B); preview.schedule();                         // minuterie pour B pas encore expirée
  reply(0, 40); await tick();                             // la réponse de A arrive (seq courant avant la correction)
  assert.equal(previewFor(last, readCart()), null);
  reply(1, 80); await tick();                             // la réponse de B
  assert.equal(previewFor(last, readCart())?.discount, 80);
});

test('panier vidé pendant une requête : la réponse en vol ne revient pas', async () => {
  const reply = controlledFetch();
  let last = null;
  const preview = createCartPreview((data) => { last = data; }, 0);
  setCart(A); preview.schedule(); await tick();
  setCart([]); preview.schedule(); await tick();          // onUpdate(null)
  reply(0, 40); await tick();
  assert.equal(last, null);
  setCart(A);                                             // le même article revient sans nouvelle réponse
  assert.equal(previewFor(last, readCart()), null);
});
