// Plafond au stock des articles en promotion (balises de raison, lib/promo-tags.js) : la carte transmet le stock au
// panier (data-max), le panier le garde (v3/cart.mjs, lineCap). Règles complètes : verification/panier.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { productCardHTML } from '../v3/product-card.mjs';
const require = createRequire(import.meta.url);
const { variantPresentation } = require('../lib/catalog-filters.js');

const card = (tags) => ({ brand: 'HAY', collections: [], tags, leadTime: '', image: '', images: [], variants: [] });
const variant = { id: 'gid://shopify/ProductVariant/1', price: 50, compareAtPrice: 80, available: true, qty: 3, image: '' };

test('une carte en promotion en stock plafonne le panier à son stock', () => {
  assert.equal(variantPresentation(variant, card(['fin-de-serie-marque'])).cartMax, 3);
  assert.equal(variantPresentation(variant, card(['promotion'])).cartMax, 3);
  assert.equal(variantPresentation(variant, card([])).cartMax, null);                      // hors promotion : 99
  assert.equal(variantPresentation({ ...variant, qty: 0 }, card(['promotion'])).cartMax, null);   // sur commande
  const html = productCardHTML({ name: 'Lampe', variantId: variant.id, price: 50, cartMax: 3 });
  assert.match(html, /data-max="3"/);
  assert.doesNotMatch(productCardHTML({ name: 'Lampe', variantId: variant.id, price: 50, cartMax: null }), /data-max/);
});
