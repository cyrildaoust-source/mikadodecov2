const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync, existsSync } = require('node:fs');
const { join } = require('node:path');

// Migration vers Next.js (décembre 2026) : une page migrée est déclarée à trois endroits qui
// doivent rester d'accord, sinon la page tombe sur Express (404) ou perd sa CSP.
const ROOT = join(__dirname, '..');
const manifest = JSON.parse(readFileSync(join(ROOT, 'data', 'pages.manifest.json'), 'utf8'));
const registry = readFileSync(join(ROOT, 'src', 'site', 'pages.ts'), 'utf8');
const proxy = readFileSync(join(ROOT, 'src', 'proxy.ts'), 'utf8');

const nextPages = manifest.pages.filter((p) => p.next).map((p) => '/' + p.file).sort();
const registered = [...registry.matchAll(/path: '(\/[^']+)'/g)].map((m) => m[1]).sort();
const matcher = /matcher: \[([^\]]*)\]/.exec(proxy);
const matched = matcher ? [...matcher[1].matchAll(/'([^']+)'/g)].map((m) => m[1]).sort() : [];

test('pages Next.js : manifeste, registre src/site/pages.ts et matcher de src/proxy.ts concordent', () => {
  assert.ok(nextPages.length > 0, 'au moins une page migrée');
  assert.deepEqual(registered, nextPages, 'registre = pages `next` du manifeste');
  const aliases = Object.entries(manifest.aliases).filter(([path, rel]) => path.startsWith('/') && nextPages.includes('/' + rel)).map(([path]) => path);
  assert.deepEqual(matched, [...nextPages, ...aliases].sort(), 'matcher du proxy = pages `next` du manifeste et leurs alias (CSP et négociation markdown)');
});

test('pages Next.js : chacune a sa page React et n’a plus de fragment dans v3/', () => {
  for (const p of manifest.pages.filter((page) => page.next)) {
    assert.ok(existsSync(join(ROOT, 'src', 'app', '(site)', p.file, 'page.tsx')), `${p.file} : page.tsx manquante`);
    assert.ok(!existsSync(join(ROOT, 'v3', p.file)), `${p.file} : l’ancien fragment v3/ doit partir (une seule source)`);
  }
});

test('les modules des pages Next.js sont des entrées du build (référencés depuis src/)', () => {
  const { entries } = require('../lib/assets.ts');
  for (const module of ['/pages/contact.js', '/pages/studio.js', '/pages/materiaux.js', '/pages/rendez-vous.js', '/pages/legal.js', '/pages/nuancier-fermob.js']) assert.ok(entries().js.includes(module), module);
  assert.ok(entries().css.includes('/nuancier-fermob.css'), '<Stylesheet href> repéré dans src/');
});

test('URL sans extension d’une page Next.js : 301 vers la page .html, comme pour les pages d’Express', async () => {
  const app = require('../app.ts').default;
  const server = app.listen(0);
  try {
    const res = await fetch(`http://127.0.0.1:${server.address().port}/contact?x=1`, { redirect: 'manual' });
    assert.equal(res.status, 301);
    assert.equal(res.headers.get('location'), '/contact.html?x=1');
  } finally { await new Promise((r) => server.close(r)); }
});
