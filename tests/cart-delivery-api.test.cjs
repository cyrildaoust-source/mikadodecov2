process.env.MIKADO_CLOCK = '2026-11-15T12:00:00+01:00';   // hors allongement des fêtes (data/lead-times.json holidayExtra) : délais de référence
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const realFetch = global.fetch;
let server, base, captured, available = 1, failStock = false;
const id = 'gid://shopify/ProductVariant/1';
before(async () => {
  process.env.SHOPIFY_STORE_DOMAIN = 'delivery.test';
  process.env.SHOPIFY_STOREFRONT_TOKEN = 'test';
  global.fetch = async (url, options) => {
    if (!String(url).includes('delivery.test')) return realFetch(url, options);
    const { query, variables } = JSON.parse(options.body);
    if (query.includes('query CartStock')) {
      if (failStock) return Response.json({errors:[{message:'inventory unavailable'}]});
      return Response.json({data:{nodes:[{id,quantityAvailable:available,requiresShipping:true}]}});
    }
    assert.match(query, /mutation CartCreate/);
    captured = variables;
    return Response.json({data:{cartCreate:{cart:{checkoutUrl:'https://delivery.test/checkouts/test'},userErrors:[]}}});
  };
  server = require('../server.ts').default.listen(0, '127.0.0.1');
  await new Promise(r => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(async () => { global.fetch = realFetch; await new Promise(r => server.close(r)); });
const post = (route, body) => realFetch(base + route, {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
test('checkout uses fresh server inventory and ignores fabricated client ETA and stale project text', async () => {
  available = 0;
  const response = await post('/api/cart/create', { items:[{variantId:id,qty:2,inStock:true,delivery:'1 jour'}], customer:{projet:'Livraison: À confirmer au paiement'} });
  assert.equal(response.status, 200);
  assert.match(captured.note, /3–4 semaines/);
  assert.doesNotMatch(captured.note, /Projet:|À confirmer/);
  assert.equal(captured.lines[0].quantity, 2);
  assert.deepEqual(captured.lines[0].attributes, [{key:'Délai estimé',value:'3–4 semaines'},{key:'Retrait en boutique',value:'3–4 semaines'}]);
  assert.equal(captured.attributes.find(a => a.key === 'Délai estimé').value, '3–4 semaines');
  assert.equal(captured.attributes.find(a => a.key === 'Retrait en boutique').value, '3–4 semaines', 'sans stock : jamais « 24 h », le même délai que la livraison');
  assert.match(captured.note, /Retrait en boutique : 3–4 semaines/);
});
test('preview reflects exact quantities and refreshed availability', async () => {
  available = 2;
  for (const [qty, label] of [[2,'2–3 jours'],[3,'3–4 semaines']]) {
    const response = await post('/api/cart/delivery',{items:[{variantId:id,qty}]});
    assert.equal(response.status, 200);
    assert.equal((await response.json()).label, label);
  }
});
test('stock query failure cannot silently create a cart with a false promise', async () => {
  captured = null; failStock = true;
  const response = await post('/api/cart/create',{items:[{variantId:id,qty:1}]});
  assert.equal(response.status, 500);
  assert.equal(captured, null);
  failStock = false;
});
test('un panier vide ou un corps sans articles est une erreur du client : 400, pas 500', async () => {
  captured = null;
  for (const body of [{ items: [] }, {}, { items: [{ variantId: 'invalid', qty: 1 }] }]) {
    const response = await post('/api/cart/create', body);
    assert.equal(response.status, 400, JSON.stringify(body));
    assert.equal(response.headers.get('cache-control'), 'no-store');
    assert.match((await response.json()).error, /panier/);
  }
  assert.equal(captured, null, 'aucun panier Shopify créé');
});
test('emballage cadeau : retiré par Cyril le 20 octobre 2026 — un `giftWrap` encore envoyé par un ancien onglet est ignoré, même en saison', async () => {
  available = 2;
  process.env.MIKADO_CLOCK = '2026-12-01T10:00:00+01:00';
  try {
    const response = await post('/api/cart/create', { items:[{variantId:id,qty:1}], giftWrap: true });
    assert.equal(response.status, 200);
    assert.equal(captured.attributes.find(a => a.key === 'Emballage cadeau'), undefined);
    assert.doesNotMatch(captured.note || '', /[Ee]mballage/);
  } finally { process.env.MIKADO_CLOCK = '2026-11-15T12:00:00+01:00'; }
});
test('panne Shopify sur /api/cart/delivery : 503 (pas une faute client 400) ; un panier invalide reste 400 — audit du 20 octobre 2026', async () => {
  failStock = true;
  const response = await post('/api/cart/delivery', { items:[{variantId:id,qty:1}] });
  assert.equal(response.status, 503);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  failStock = false;
  const bad = await post('/api/cart/delivery', { items: [] });
  assert.equal(bad.status, 400);
});
