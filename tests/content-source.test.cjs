const { test } = require('node:test');
const assert = require('node:assert/strict');
const legal = require('../lib/render/legal.ts');

// Contenu rendu depuis sa source (ADR 0013) : pages légales (docs/legal/*.md), sans HTML généré commité.
// (Le journal, qui suivait la même mécanique, a été retiré du site le 20 octobre 2026.)
test('les 4 pages légales se rendent depuis les sources markdown : en-tête de page, prose, et CGV à deux onglets', () => {
  assert.deepEqual(legal.legalPages().sort(), ['conditions-generales-de-vente.html', 'mentions-legales.html', 'politique-cookies.html', 'politique-et-vie-privee.html']);
  for (const rel of legal.legalPages()) {
    const view = legal.legalView(rel);
    assert.match(view.title, /^[^<]+ · Mikado Deco$/, rel);
    assert.ok(view.description && view.h1 && view.intro, rel);
    const html = view.layout === 'tabs' ? view.panels.map((p) => p.html).join('\n') : view.html;
    assert.match(html, /<h2>/, rel);
    assert.doesNotMatch(html, /\[DATE/, `${rel} : un [DATE…] non remplacé`);
    assert.doesNotMatch(html, /⚠️|note interne|note technique|brouillon|a valider/i, `${rel} : une note interne a fui`);
  }
  const cgv = legal.legalView('conditions-generales-de-vente.html');
  assert.equal(cgv.layout, 'tabs');
  assert.deepEqual(cgv.panels.map((p) => [p.id, p.label]), [['particuliers', 'Particuliers'], ['professionnels', 'Professionnels']]);
  assert.match(cgv.panels[0].html, /Version applicable à partir du 24\/09\/2026/, 'la date des CGV vient de data/legal-pages.json');
  const mentions = legal.legalView('mentions-legales.html');
  assert.equal(mentions.layout, 'simple');
  assert.match(mentions.html, /^<p class="legal-updated"><em>Dernière mise à jour : 10\/06\/2026<\/em><\/p>/);
});

test('convertisseur markdown : titres, listes, tableau, liens réécrits, gras/italique, notes internes retirées', () => {
  const md = ['# Titre ignoré', '', '*Brouillon à valider*', '', '## Section', 'Un **gras**, un *italique*, un [lien](politique-cookies.md) et `shop.mikadodeco.be`.', '', '- a', '- b', '', '1. un', '2. deux', '', '| A | B |', '|---|---|', '| 1 | 2 |', '', '> ⚠️ Note technique à retirer', '> suite', '', '---', '', '> Modèle conservé'].join('\n');
  const html = legal.mdToHtml(legal.clean(md));
  assert.doesNotMatch(html, /Titre ignoré|Brouillon|Note technique/);
  assert.match(html, /<h2>Section<\/h2>/);
  assert.match(html, /<strong>gras<\/strong>, un <em>italique<\/em>, un <a href="\/politique-cookies\.html">lien<\/a> et shop\.mikadodeco\.be\./);
  assert.match(html, /<ul><li>a<\/li><li>b<\/li><\/ul>/); assert.match(html, /<ol><li>un<\/li><li>deux<\/li><\/ol>/);
  assert.match(html, /<table><thead><tr><th>A<\/th><th>B<\/th><\/tr><\/thead><tbody><tr><td>1<\/td><td>2<\/td><\/tr><\/tbody><\/table>/);
  assert.match(html, /<blockquote><p>Modèle conservé<\/p><\/blockquote>/);
  assert.doesNotMatch(html, /<hr \/>/, 'le --- qui suivait l’encadré retiré disparaît avec lui');
});
