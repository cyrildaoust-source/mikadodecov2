// Layout unique — Mikado Deco (ADR 0012)
// --------------------------------------
// Une seule enveloppe HTML pour tout le site : templates/layout.html porte le <head> commun
// (icônes, Open Graph, Twitter, canonical, polices, feuille de style, script d'en-tête) et le
// squelette du corps (conteneurs du chrome). Chaque page n'est plus qu'un FRAGMENT :
//
//   <!--page {"title":"…","description":"…","canonical":"/contact.html","image":"/images/og-default.jpg"} -->
//   <template data-head> …balises propres à la page (préchargements, JSON-LD, feuille dédiée)… </template>
//   <main …>…</main>
//   <script type="module" src="/pages/contact.js"></script>
//
// renderPage(rel, overrides) assemble le fragment dans le layout. Les routes dynamiques (fiche,
// collections, familles) passent title/description/image/url en overrides, puis continuent de
// travailler sur le HTML complet comme avant (renderWithOg, remplacements de corps, injectChrome).
import fs from 'node:fs';
import path from 'node:path';
import { PAGES_MANIFEST, ORIGIN, isNoindex } from '../config.ts';
import { TEMPLATES_DIR, V3_DIR } from '../paths.ts';
import { storeJsonLd } from '../store.ts';
import { legalFragment } from './legal.ts';
import { errorMessage, isRecord } from '../guards.ts';

// Réglages d'une page : en-tête <!--page …--> du fragment, complété par la route.
export type PageMeta = {
  title?: string; description?: string; url?: string; canonical?: string; image?: string;
  robots?: string; ogType?: string; imageSize?: readonly [number, number] | null; imageAlt?: string;
};
type Fragment = { meta: PageMeta; head: string; body: string; file: string };
const TEXT_FIELDS = ['title', 'description', 'url', 'canonical', 'image', 'robots', 'ogType', 'imageAlt'] as const;
// En-tête JSON d'un fragment : seuls les champs connus, au bon type.
function pageMeta(value: unknown, rel: string): PageMeta {
  if (!isRecord(value)) throw new Error(`${rel} : en-tête <!--page …--> invalide (objet attendu)`);
  const meta: PageMeta = {};
  for (const field of TEXT_FIELDS) {
    const text = value[field];
    if (text === undefined) continue;
    if (typeof text !== 'string') throw new Error(`${rel} : champ « ${field} » de <!--page …--> non textuel`);
    meta[field] = text;
  }
  return meta;
}

const LAYOUT_FILE = path.join(TEMPLATES_DIR, 'layout.html');
const OG_DEFAULT_IMAGE = '/images/og-default.jpg';
const META_RE = /^\s*<!--page\s+(\{[\s\S]*?\})\s*-->\s*/;
const HEAD_RE = /^\s*<template data-head>([\s\S]*?)<\/template>\s*/;

const escapeAttr = (s: unknown): string => String(s == null ? '' : s)
  .replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const absUrl = (u: string | null | undefined): string => {
  if (!u) return '';
  const s = String(u);
  if (/^\[\[[A-Z_]+\]\]$/.test(s)) return s;             // jeton d'un gabarit ([[URL]], [[IMAGE]]) : rempli plus tard, déjà absolu
  if (/^https?:\/\//i.test(s)) return s;
  if (s.startsWith('//')) return 'https:' + s;
  return ORIGIN + (s.startsWith('/') ? s : '/' + s);
};

// Fichier d'une page du manifeste (v3/ ou templates/).
function fragmentPath(rel: string): string {
  const entry = PAGES_MANIFEST.pages.find((p) => p.file === rel);
  return path.join(entry && entry.dir === 'templates' ? TEMPLATES_DIR : V3_DIR, rel);
}

// Découpe un fragment (en-tête <!--page …-->, <template data-head>, corps).
function parseFragment(src: string, rel: string, file = rel): Fragment {
  let meta: PageMeta = {};
  const m = src.match(META_RE);
  if (m) {
    let parsed: unknown;
    try { parsed = JSON.parse(m[1] ?? ''); } catch (e) { throw new Error(`${rel} : en-tête <!--page …--> invalide (${errorMessage(e)})`); }
    meta = pageMeta(parsed, rel);
    src = src.slice(m[0].length);
  }
  let head = '';
  const h = src.match(HEAD_RE);
  if (h) { head = (h[1] ?? '').replace(/^\n+|\s+$/g, ''); src = src.slice(h[0].length); }
  // Données structurées du magasin : une seule source (data/store.json, lib/store.ts).
  head = head.replace(/<!--STORE-JSONLD( studio)?-->/, (_: string, studio?: string) => storeJsonLd({ studio: Boolean(studio) }));
  return { meta, head, body: src.replace(/\s+$/, ''), file };
}

// Pages produites depuis une source plutôt que depuis un fichier (ADR 0013) : les pages légales
// (docs/legal/*.md, déclarées `generated: "legal"` dans le manifeste). Rendues une fois par processus.
const GENERATED: Record<string, (rel: string) => string> = {
  legal: (rel) => legalFragment(rel),
};
function generatorFor(rel: string): string | null {
  const entry = PAGES_MANIFEST.pages.find((p) => p.file === rel);
  return entry && 'generated' in entry && entry.generated ? entry.generated : null;
}

// Fragment lu et découpé ; mémorisé tant que le fichier ne change pas (mtime) — sur Vercel il
// ne change jamais, en local on peut éditer une page sans relancer le serveur.
const _cache = new Map<string, { mtime?: number; fragment: Fragment }>();
function loadFragment(rel: string): Fragment {
  const gen = generatorFor(rel);
  const generate = gen ? GENERATED[gen] : undefined;
  if (gen && generate) {
    const hit = _cache.get('generated:' + rel);
    if (hit) return hit.fragment;
    const fragment = parseFragment(generate(rel), rel, `${gen}:${rel}`);
    _cache.set('generated:' + rel, { fragment });
    return fragment;
  }
  const file = fragmentPath(rel);
  const mtime = fs.statSync(file).mtimeMs;
  const hit = _cache.get(file);
  if (hit && hit.mtime === mtime) return hit.fragment;
  const fragment = parseFragment(fs.readFileSync(file, 'utf8'), rel, file);
  _cache.set(file, { mtime, fragment });
  return fragment;
}

let _layout: string | undefined;
// Dimensions (et texte alternatif) de l'image d'aperçu : seulement quand le format est connu.
function imageDims(size: PageMeta['imageSize'], alt: string | undefined): string {
  const dims = Array.isArray(size) ? `\n  <meta property="og:image:width" content="${Number(size[0])}" />\n  <meta property="og:image:height" content="${Number(size[1])}" />` : '';
  return dims + (alt ? `\n  <meta property="og:image:alt" content="${escapeAttr(alt)}" />` : '');
}
function layout(): string {
  // Mémorisé une fois : le layout ne change qu'avec un déploiement.
  return _layout || (_layout = fs.readFileSync(LAYOUT_FILE, 'utf8'));
}

// Page complète. `overrides` : title, description, image, url (ou canonical), robots, ogType,
// imageSize ([largeur, hauteur] d'une image d'aperçu au format connu), imageAlt.
function renderPage(rel: string, overrides: PageMeta = {}): string {
  const { meta, head, body } = loadFragment(rel);
  // Une page déclarée `index: false` dans le manifeste (ex. la sélection = panier) est noindex sauf si
  // le fragment ou la route en décide autrement.
  const data: PageMeta = { ...(isNoindex(rel) ? { robots: 'noindex,follow' } : {}), ...meta, ...overrides };
  const title = data.title || 'Mikado Deco';
  const description = data.description || '';
  const url = absUrl(data.url || data.canonical || ('/' + rel));
  const image = absUrl(data.image || OG_DEFAULT_IMAGE);
  const isDefaultImage = image.endsWith(OG_DEFAULT_IMAGE);
  const noindex = /noindex/i.test(data.robots || '');          // une page non indexable ne déclare pas de canonical
  const values: Record<string, string> = {
    title: escapeAttr(title),
    description: escapeAttr(description),
    url: escapeAttr(url),
    image: escapeAttr(image),
    ogType: escapeAttr(data.ogType || 'website'),
    canonical: noindex ? '' : `\n  <link rel="canonical" href="${escapeAttr(url)}" />`,
    robots: data.robots ? `\n  <meta name="robots" content="${escapeAttr(data.robots)}" />` : '',
    imageDims: imageDims(isDefaultImage ? [1200, 630] : data.imageSize, data.imageAlt),
    head: head ? '  ' + head.split('\n').join('\n') + '\n' : '',
    content: body,
  };
  // Fonction de remplacement : un « $& » dans une description ne corrompt jamais la page.
  return layout().replace(/\{\{(\w+)\}\}/g, (_m: string, key: string) => values[key] ?? '');
}

export { absUrl, generatorFor, loadFragment, renderPage };
