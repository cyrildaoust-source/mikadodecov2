// Pages légales rendues depuis leurs sources — Mikado Deco (ADR 0013)
// --------------------------------------------------------------------
// Les quatre pages légales (mentions, CGV à onglets, confidentialité, cookies) sont produites à la
// demande à partir des sources markdown de docs/legal/ (rédigées par l'avocate et Cyril) et de la
// configuration data/legal-pages.json : nettoyage déterministe piloté par marqueurs (notes internes,
// encadrés « à retirer », en-têtes de brouillon), conversion md → HTML maison, puis FRAGMENT du layout
// unique (lib/render/layout.js). Rendu une fois par processus (les sources ne changent qu'avec un
// déploiement). Code déplacé de scripts/build-legal.mjs (générateur supprimé), pas réécrit.
//
// Ne lit JAMAIS 00-NOTES-avocate-et-cyril.md ni le .docx.
// Garde-fous : esc()/attrEsc(), une source manquante ou une page vide lève une erreur explicite ;
// interpolation par template literal uniquement (jamais String.replace avec une chaîne : les
// remplacements internes utilisent des FONCTIONS, aucun motif $$/$&/$`/$' n'est interprété).
import fs from 'node:fs';
import path from 'node:path';
import { ROOT_DIR } from '../paths.ts';
import CONFIG from '../../data/legal-pages.json' with { type: 'json' };

// Page légale de data/legal-pages.json : une source (page simple) ou des onglets (CGV).
type LegalBase = { h1: string; intro: string; title: string; desc: string; date?: string };
type Panel = { id: string; label: string; source: string };
type LegalPage = LegalBase & ({ layout: 'tabs'; panels: Panel[] } | { layout: 'simple'; sources: [string, ...string[]] });
type ConfigEntry = (typeof CONFIG.pages)[keyof typeof CONFIG.pages];
function legalPage(rel: string, entry: ConfigEntry): LegalPage {
  const base: LegalBase = { h1: entry.h1, intro: entry.intro, title: entry.title, desc: entry.desc, ...('date' in entry ? { date: entry.date } : {}) };
  if (entry.layout === 'tabs' && 'panels' in entry) return { ...base, layout: 'tabs', panels: entry.panels };
  const [first, ...rest] = 'sources' in entry ? entry.sources : [];
  if (first) return { ...base, layout: 'simple', sources: [first, ...rest] };
  throw new Error(`data/legal-pages.json : « ${rel} » sans source.`);
}

const SRC_DIR = path.join(ROOT_DIR, 'docs', 'legal');
const PAGES: Record<string, LegalPage> = Object.fromEntries(Object.entries(CONFIG.pages).map(([rel, entry]) => [rel, legalPage(rel, entry)]));
const PUBLISH_DATE = CONFIG.publishDate;   // mentions, confidentialité, cookies ; les CGV portent leur propre date (cfg.date)

// Échappement du contenu texte + variante attribut.
const ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;' };
const esc = (s: unknown): string => String(s).replace(/[&<>]/g, (c) => ESCAPES[c] ?? c);
const attrEsc = (s: unknown): string => esc(s).replace(/"/g, '&quot;');
// Normalisation insensible casse/accents — pour la détection des MARQUEURS de nettoyage.
const norm = (s: string): string => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

// Règle D : réécriture des liens internes (md/.html → .html racine).
const LINK_MAP: Record<string, string> = {
  'conditions-generales-de-vente.html': '/conditions-generales-de-vente.html',
  'conditions-generales-b2b.html': '/conditions-generales-de-vente.html', // pas de page B2B séparée
  'politique-confidentialite.md': '/politique-et-vie-privee.html',
  'politique-cookies.md': '/politique-cookies.html',
};
const rewriteHref = (url: string): string => LINK_MAP[url.trim()] || url.trim();

// Règle A : un blockquote est SUPPRIMÉ si sa 1re ligne contient un de ces marqueurs
// (le « ⚠️ » est testé sur le texte brut, les autres normalisés). Tout autre blockquote
// (ex. le modèle de rétractation) est CONSERVÉ.
const BLOCKQUOTE_MARKERS = ['a retirer', 'note technique', 'note de traitement', 'note interne', 'note de veille', 'note :', 'brouillon'];
function isBlockquoteToRemove(firstInner: string): boolean {
  if (firstInner.includes('⚠️')) return true;
  const n = norm(firstInner);
  return BLOCKQUOTE_MARKERS.some((m) => n.includes(m));
}
// Règles b1 + b2 : une ligne ENTIÈREMENT en italique (`*…*`, pas `**…**`) est supprimée si elle
// contient un marqueur d'en-tête de brouillon ou de note de veille. Les lignes italiques
// légitimes (« Version applicable à partir du … », intro du modèle de rétractation) restent.
const ITALIC_MARKERS = ['brouillon', 'a valider', 'donnees verifiees', 'banque-carrefour', 'note de veille', 'note de verification', 'plateforme europeenne', 'odr/rll'];
function isFullyItalic(t: string): boolean {
  return t.length > 2 && t.startsWith('*') && !t.startsWith('**') && t.endsWith('*') && !t.endsWith('**');
}
function isItalicNoteToRemove(t: string): boolean {
  if (!isFullyItalic(t)) return false;
  const n = norm(t);
  return ITALIC_MARKERS.some((m) => n.includes(m));
}

function clean(md: string, date: string = PUBLISH_DATE): string {
  // Pré-passes lignes (Règles C + D + retrait suffixe cgv-b2c).
  const lines = md.split('\n').map((l) =>
    l
      .replace(/\[DATE[^\]]*\]/g, date) // Règle C : tout [DATE…] → date de publication (cfg.date ou PUBLISH_DATE)
      .replace(/\s*—\s*adaptée à la vente en ligne/g, '') // cgv-b2c : retrait du suffixe interne
      .replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_m: string, txt: string, url: string) => `[${txt}](${rewriteHref(url)})`) // Règle D
  );
  const out: string[] = [];
  let i = 0;
  for (let line = lines[i]; line !== undefined; line = lines[i]) {
    const t = line.trim();
    // Règle A : blockquote (run contigu de lignes « > »).
    if (t.startsWith('>')) {
      let j = i;
      while (lines[j]?.trim().startsWith('>')) j++;
      const firstInner = line.replace(/^\s*>\s?/, '');
      if (isBlockquoteToRemove(firstInner)) {
        i = j;
        // b3 : un « --- » résiduel qui suivait l'encadré supprimé est retiré.
        let k = i;
        while (lines[k]?.trim() === '') k++;
        if (/^-{3,}$/.test(lines[k]?.trim() ?? '')) i = k + 1;
        continue;
      }
      out.push(...lines.slice(i, j)); // blockquote conservé
      i = j;
      continue;
    }
    // b1 + b2 : ligne italique d'en-tête de brouillon / note de veille.
    if (isItalicNoteToRemove(t)) { i++; continue; }
    out.push(line);
    i++;
  }
  return out.join('\n');
}

// ─── Conversion md → HTML (mini-convertisseur maison) ───────────────────────────
// H1 ignoré, ## → h2, ### → h3, paragraphes (sauts simples → <br>), listes - et 1., tableaux,
// blockquotes, --- → hr, gras, italique, liens. Texte échappé AVANT l'insertion des balises.
function inline(s: string): string {
  let r = esc(s);
  r = r.replace(/`([^`]+)`/g, (_m: string, g: string) => g);   // code inline : balisage retiré (un <code> monospace jurerait avec la DA)
  r = r.replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_m: string, txt: string, url: string) => `<a href="${attrEsc(rewriteHref(url))}">${txt}</a>`);
  r = r.replace(/\*\*([^*]+)\*\*/g, (_m: string, g: string) => `<strong>${g}</strong>`);
  r = r.replace(/\*([^*]+)\*/g, (_m: string, g: string) => `<em>${g}</em>`);
  return r;
}
const isHeading = (t: string): boolean => /^#{1,6}\s/.test(t);
const isHr = (t: string): boolean => /^(-{3,}|\*{3,}|_{3,})$/.test(t);
const isBlockquote = (l: string): boolean => l.trimStart().startsWith('>');
const isUl = (t: string): boolean => /^-\s/.test(t);
const isOl = (t: string): boolean => /^\d+\.\s/.test(t);
function isTableSep(t: string): boolean {
  if (!t.includes('|')) return false;
  const parts = t.split('|').map((c) => c.trim()).filter((c) => c !== '');
  return parts.length > 0 && parts.every((c) => /^:?-+:?$/.test(c));
}
function cells(row: string): string[] {
  let s = row.trim();
  if (s.startsWith('|')) s = s.slice(1);
  if (s.endsWith('|')) s = s.slice(0, -1);
  return s.split('|').map((c) => c.trim());
}
function isParaBreak(line: string): boolean {
  const t = line.trim();
  return t === '' || isHeading(t) || isHr(t) || isUl(t) || isOl(t) || isBlockquote(line) || isTableSep(t);
}
function mdToHtml(md: string): string {
  const lines = md.split('\n');
  const out: string[] = [];
  let i = 0;
  for (let line = lines[i]; line !== undefined; line = lines[i]) {
    const t = line.trim();
    if (t === '') { i++; continue; }
    if (isHr(t)) { out.push('<hr />'); i++; continue; }
    if (isHeading(t)) {
      const m = t.match(/^(#{1,6})\s+(.*)$/);
      const level = m?.[1]?.length ?? 0;
      if (level === 1) { i++; continue; } // H1 non rendu (il va dans .pagehead)
      const tag = level === 2 ? 'h2' : 'h3';
      out.push(`<${tag}>${inline(m?.[2] ?? '')}</${tag}>`);
      i++;
      continue;
    }
    if (isBlockquote(line)) {
      let j = i;
      while (isBlockquote(lines[j] ?? '')) j++;
      const inner = lines.slice(i, j).map((l) => l.replace(/^\s*>\s?/, '')).join('\n');
      out.push(`<blockquote>${mdToHtml(inner)}</blockquote>`);
      i = j;
      continue;
    }
    if (t.includes('|') && isTableSep(lines[i + 1]?.trim() ?? '')) {
      const header = cells(line).map((c) => `<th>${inline(c)}</th>`).join('');
      let j = i + 2;
      const rows: string[] = [];
      for (let row = lines[j]; row !== undefined && row.trim() !== '' && row.includes('|'); row = lines[j]) {
        rows.push(`<tr>${cells(row).map((c) => `<td>${inline(c)}</td>`).join('')}</tr>`);
        j++;
      }
      out.push(`<table><thead><tr>${header}</tr></thead><tbody>${rows.join('')}</tbody></table>`);
      i = j;
      continue;
    }
    if (isUl(t)) {
      const items: string[] = [];
      for (let item = lines[i]?.trim(); item !== undefined && isUl(item); item = lines[i]?.trim()) { items.push(`<li>${inline(item.replace(/^-\s+/, ''))}</li>`); i++; }
      out.push(`<ul>${items.join('')}</ul>`);
      continue;
    }
    if (isOl(t)) {
      const items: string[] = [];
      for (let item = lines[i]?.trim(); item !== undefined && isOl(item); item = lines[i]?.trim()) { items.push(`<li>${inline(item.replace(/^\d+\.\s+/, ''))}</li>`); i++; }
      out.push(`<ol>${items.join('')}</ol>`);
      continue;
    }
    // Paragraphe : lignes contiguës jusqu'à une rupture ; sauts simples → <br>.
    const para = [inline(t)];
    i++;
    for (let next = lines[i]; next !== undefined && !isParaBreak(next); next = lines[i]) { para.push(inline(next.trim())); i++; }
    out.push(`<p>${para.join('<br>\n')}</p>`);
  }
  return out.join('\n');
}

// Source → HTML de corps. `stripHeader` retire la 1re ligne italique sous le H1 (pages simples :
// la date est réinjectée par le gabarit ; CGV : on garde « Version applicable à partir du … »).
function bodyFromSource(file: string, { stripHeader, date }: { stripHeader?: boolean; date?: string } = {}): string {
  const p = path.join(SRC_DIR, file);
  if (!fs.existsSync(p)) throw new Error(`Page légale : source manquante « docs/legal/${file} ».`);
  let md = clean(fs.readFileSync(p, 'utf8'), date);
  if (stripHeader) md = md.replace(/^(#.*\n+)\*[^*].*\*\s*$/m, (_m: string, h1: string) => h1.trimEnd());
  return mdToHtml(md);
}

const pageMeta = (cfg: LegalPage, out: string): string => `<!--page ${JSON.stringify({ title: cfg.title, description: cfg.desc, canonical: `/${out}` })} -->`;
const pagehead = (cfg: LegalPage): string => `    <div data-breadcrumb></div>
    <div class="pagehead">
      <h1 class="serif">${esc(cfg.h1)}</h1>
      <p>${esc(cfg.intro)}</p>
    </div>`;

// Page simple (mentions, confidentialité, cookies).
function renderSimple(cfg: Extract<LegalPage, { layout: 'simple' }>, out: string): string {
  const body = bodyFromSource(cfg.sources[0], { stripHeader: true, date: cfg.date });
  if (!body.trim()) throw new Error(`Page « ${out} » : contenu vide après conversion.`);
  return `${pageMeta(cfg, out)}
  <main id="contenu" class="page wrap">
${pagehead(cfg)}
    <div class="prose">
      <p class="legal-updated"><em>Dernière mise à jour : ${esc(cfg.date || PUBLISH_DATE)}</em></p>
${body}
    </div>
  </main>
  <script type="module">
    import { initShell } from "/shell.mjs";
    initShell({ active: "", hero: false });
  </script>
`;
}

// Page CGV à onglets (deux panneaux statiques indexables).
function renderTabs(cfg: Extract<LegalPage, { layout: 'tabs' }>, out: string): string {
  const panels = cfg.panels.map((p) => {
    const body = bodyFromSource(p.source, { stripHeader: false, date: cfg.date });
    if (!body.trim()) throw new Error(`Page « ${out} », panneau « ${p.label} » : contenu vide.`);
    return { ...p, body };
  });
  const tabBtns = panels.map((p, idx) => {
    const on = idx === 0;
    return `        <button class="chip${on ? ' is-active' : ''}" role="tab" id="tab-${p.id}" aria-controls="panel-${p.id}" aria-selected="${on ? 'true' : 'false'}"${on ? '' : ' tabindex="-1"'}>${esc(p.label)}</button>`;
  }).join('\n');
  const options = panels.map((p, idx) => `        <option value="${attrEsc(p.id)}"${idx === 0 ? ' selected' : ''}>${esc(p.label)}</option>`).join('\n');
  const sections = panels.map((p, idx) =>
    `    <section class="prose" role="tabpanel" id="panel-${p.id}" aria-labelledby="tab-${p.id}"${idx === 0 ? '' : ' hidden'}>
${p.body}
    </section>`).join('\n');
  return `${pageMeta(cfg, out)}
  <main id="contenu" class="page wrap">
${pagehead(cfg)}
    <div class="chips" role="tablist" aria-label="Type de client">
${tabBtns}
    </div>
    <select class="chips-select" data-legal-select aria-label="Type de client">
${options}
    </select>
${sections}
  </main>
  <script type="module" src="/pages/conditions-generales-de-vente.js"></script>
`;
}

// Fragment d'une page légale (rel = « mentions-legales.html »…), mémorisé par processus.
const _cache = new Map<string, string>();
function legalFragment(rel: string): string {
  const hit = _cache.get(rel);
  if (hit !== undefined) return hit;
  const cfg = PAGES[rel];
  if (!cfg) throw new Error(`Page légale inconnue : ${rel}`);
  const html = cfg.layout === 'tabs' ? renderTabs(cfg, rel) : renderSimple(cfg, rel);
  _cache.set(rel, html);
  return html;
}
const legalPages = () => Object.keys(PAGES);

export { clean, legalFragment, legalPages, mdToHtml };
