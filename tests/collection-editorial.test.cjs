const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const realFetch = global.fetch;
let server;

const pageInfo = { hasNextPage: false, endCursor: null };
const variant = { id: 'gid://shopify/ProductVariant/1', title: 'Noir', availableForSale: true, price: { amount: '99', currencyCode: 'EUR' } };
const product = {
  id: 'gid://shopify/Product/1', title: 'Chaise', handle: 'chaise', vendor: 'HAY', tags: [],
  featuredImage: { url: 'https://cdn.shopify.com/chaise.jpg' }, priceRange: { minVariantPrice: variant.price },
  variants: { pageInfo, edges: [{ node: variant }] },
};
const products = { pageInfo, edges: [{ node: product }] };
const collection = { id: 'gid://shopify/Collection/1', title: 'HAY', handle: 'hay', description: 'Présentation de la collection.', products };
const seo = { title: 'HAY & mobilier | Mikado Deco', description: 'Découvrez la gamme "HAY" <design>.' };
const fields = [
  { key: 'marque', value: 'hay' }, { key: 'titre', value: 'La maison HAY' },
  { key: 'texte', value: 'Texte <b>Shopify</b>.\n\nDeuxième paragraphe.' },
];

before(async () => {
  process.env.SHOPIFY_STORE_DOMAIN = 'editorial.test';
  process.env.SHOPIFY_STOREFRONT_TOKEN = 'test';
  server = require('../server.ts').default.listen(0, '127.0.0.1');
  await once(server, 'listening');
});
after(() => new Promise(resolve => server.close(resolve)));

for (const indexed of [true, false]) {
  test(`Collection HAY ${indexed ? 'avec index' : 'en repli sans index'} — SEO et texte de marque Shopify`, async t => {
    // En repli, même la dernière version de l’index en mémoire doit avoir expiré.
    const now = Date.now() + 2 * 86400_000;
    if (!indexed) t.mock.method(Date, 'now', () => now);
    t.mock.method(global, 'fetch', async (_url, options) => {
      const { query, variables } = JSON.parse(options.body);
      const reply = data => Response.json({ data });
      if (query.includes('query GetCollections(')) {
        const node = /\bseo\s*\{\s*title\s+description\s*\}/.test(query) ? { ...collection, seo } : collection;
        return reply({ collections: { pageInfo, edges: [{ node }] } });
      }
      if (query.includes('query BrandEditorial(')) return reply({ metaobjects: { pageInfo, nodes: [{ fields }] } });
      if (query.includes('query CatalogueIndex(')) return indexed ? reply({ products }) : new Response(null, { status: 400 });
      if (query.includes('query CollectionMembers(')) return reply({ collection: { products: { pageInfo, nodes: variables.handle === 'hay' ? [{ id: product.id }] : [] } } });
      if (query.includes('query GetCollectionProducts(')) return reply({ collection });
      if (query.includes('query LivePrices(')) return reply({ nodes: [variant] });
      return new Response(null, { status: 400 });
    });

    const response = await realFetch(`http://127.0.0.1:${server.address().port}/collections/hay`, { redirect: 'manual' });
    const html = await response.text();
    assert.equal(response.status, 200);
    assert.equal(html.includes('id="chair-catalog-initial"'), indexed);
    const head = html.split('</head>')[0];
    assert.ok(head.includes('<link rel="canonical" href="https://www.mikadodeco.be/collections/hay"'));
    assert.equal(head.match(/<title>(.*?)<\/title>/)?.[1], 'HAY &amp; mobilier | Mikado Deco');
    assert.equal(head.match(/<meta name="description" content="([^"]*)"/)?.[1], 'Découvrez la gamme &quot;HAY&quot; &lt;design&gt;.');
    assert.equal(html.match(/<h1[^>]*>(.*?)<\/h1>/)?.[1], 'HAY');
    assert.ok(html.includes('<p data-plp-sub>Présentation de la collection.</p>'));
    assert.ok(html.includes('id="brand-about-title">La maison HAY</h2>'));
    assert.ok(html.includes('<p>Texte &lt;b&gt;Shopify&lt;/b&gt;.</p>'));
    assert.ok(html.includes('<p>Deuxième paragraphe.</p>'));
    assert.ok(!html.includes(require('../data/brand-texts.json').brands.hay.paragraphs[0]));
    assert.ok(!html.includes('<b>Shopify</b>'));

    const filtered = await realFetch(`http://127.0.0.1:${server.address().port}/collections/hay?stock=1`);
    const result = await filtered.text();
    assert.equal(filtered.status, 200);
    assert.ok(!result.includes('<title>HAY &amp; mobilier | Mikado Deco</title>'));
    assert.ok(!result.includes('id="brand-about-title"'));
  });
}
