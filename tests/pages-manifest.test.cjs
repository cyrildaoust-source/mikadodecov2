const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync, readdirSync, existsSync } = require('node:fs');
const { join } = require('node:path');

// data/pages.manifest.json est la seule liste des pages HTML : le serveur (lib/config.js) et le
// build (scripts/build.mjs : seuls les stubs sont publiés en statique) en dérivent. Ces tests
// empêchent la dérive : page oubliée dans le manifeste, page déclarée qui n'existe pas.
const ROOT = join(__dirname, '..');
const manifest = JSON.parse(readFileSync(join(ROOT, 'data', 'pages.manifest.json'), 'utf8'));
const files = (p) => p.dir === 'templates' ? join(ROOT, 'templates', p.file) : join(ROOT, 'v3', p.file);

test('chaque page du manifeste existe, une seule fois, avec des champs valides', () => {
  const seen = new Set();
  for (const p of manifest.pages) {
    if (p.generated) assert.equal(p.generated, 'legal', `${p.file} : générateur inconnu`);
    else if (p.next) { assert.equal(p.next, true, `${p.file} : next vaut true`); assert.equal(p.ssr, false, `${p.file} : une page Next.js n'est pas servie par Express`); assert.ok(existsSync(join(ROOT, 'src', 'app', '(site)', p.file, 'page.tsx')), `${p.file} : page Next.js absente de src/app/(site)/`); }
    else assert.ok(existsSync(files(p)), `${p.file} n'existe pas`);
    assert.ok(!seen.has(p.file), `${p.file} en double`); seen.add(p.file);
    assert.ok(['page', 'template', 'stub'].includes(p.role), `${p.file} : role inconnu ${p.role}`);
    assert.equal(typeof p.ssr, 'boolean', `${p.file} : ssr doit être booléen`);
    assert.equal(typeof p.hero, 'boolean', `${p.file} : hero doit être booléen`);
    assert.equal(typeof p.active, 'string', `${p.file} : active doit être une chaîne`);
    if ('priority' in p) assert.match(String(p.priority), /^(0\.[1-9]|1\.0)$/, `${p.file} : priority de sitemap entre 0.1 et 1.0`);
    if ('index' in p) { assert.equal(p.index, false, `${p.file} : index ne sert qu'à exclure (false)`); assert.ok(!('priority' in p), `${p.file} : une page noindex n'a pas de priorité de sitemap`); }
  }
});

test('toute page HTML de v3/ est déclarée dans le manifeste (ajouter la ligne ; le routage suit tout seul)', () => {
  const declared = new Set(manifest.pages.filter((p) => p.dir !== 'templates').map((p) => p.file));
  const onDisk = readdirSync(join(ROOT, 'v3')).filter((f) => f.endsWith('.html'));
  const missing = onDisk.filter((f) => !declared.has(f));
  assert.deepEqual(missing, [], `pages absentes du manifeste : ${missing.join(', ')}`);
});

test('les pages et gabarits sont des fragments du layout unique (ADR 0012) ; les stubs restent des documents sans chrome', () => {
  for (const p of manifest.pages) {
    if (p.generated || p.next) continue;                     // produite depuis sa source (ADR 0013) ou par Next.js (src/app)
    const html = readFileSync(files(p), 'utf8');
    if (p.ssr || p.role === 'template') {
      assert.match(html, /^<!--page \{/, `${p.file} : pas d'en-tête <!--page {…}-->`);
      assert.doesNotMatch(html, /<!DOCTYPE|<html lang|<\/head>|id="site-header"/, `${p.file} : le layout porte le document et le chrome`);
    }
    if (p.role === 'stub') { assert.match(html, /<html/, `${p.file} : un stub est un document complet`); assert.doesNotMatch(html, /id="site-header"/, `${p.file} : un stub ne porte pas le chrome`); }
  }
});

test('lib/config.js lit le manifeste : pages SSR, header solide, entrée active, alias', () => {
  const { SSR_PAGES, isNonHero, activeForRel, resolveSsrRel } = require('../lib/config.ts');
  assert.deepEqual([...SSR_PAGES].sort(), manifest.pages.filter((p) => p.ssr).map((p) => p.file).sort());
  assert.equal(isNonHero('contact.html'), true);
  assert.equal(isNonHero('index.html'), false);
  assert.equal(isNonHero('page-inconnue.html'), false);        // défaut : hero (header transparent)
  assert.equal(activeForRel('marques.html'), 'Marques');
  assert.equal(activeForRel('family-page.html'), 'Mobilier');
  assert.equal(activeForRel('contact.html'), '');
  assert.equal(resolveSsrRel('/about'), null, 'alias d’une page Next.js : servi par src/proxy.ts');
  assert.equal(resolveSsrRel('/'), 'index.html');
  assert.equal(resolveSsrRel('/produit.html'), null);           // gabarit : route dédiée, pas la générique
  assert.equal(resolveSsrRel('/journal/x.html'), null, 'le journal est parti (410 par la route dédiée)');
});
