import { escapeHtml as esc } from './html.ts';
import type { filterCatalog, FilterState } from './catalog-filters.ts';
import type { PageScope } from './filter-scopes.ts';
import type { ShopifySeo } from './shopify/types.ts';

// Résultat d'une page filtrée tel que le serveur le rend (filterCatalog + la page et sa collection).
export type CatalogData = ReturnType<typeof filterCatalog> & {
  scope: PageScope;
  collection?: { description?: string | null; seo?: ShopifySeo | null } | null;
  error?: boolean;
};
export type CatalogItem = CatalogData['items'][number];
// Vue partagée avec le navigateur (v3/catalog-filters-view.mjs).
export interface CatalogView {
  filterControls(data: CatalogData): string;
  scopeURL(scope: PageScope, state: FilterState, page?: number): string;
  emptyState(scope: PageScope): string;
  chairPagination(data: CatalogData): string;
}
type RenderCard = (item: CatalogItem, source: string) => string;

// Rendu serveur d'une collection filtrable (Chaises et sous-catégories) : mêmes
// composants et même vue que les mises à jour du navigateur (catalog-filters-view.mjs).
const pageTitle = (data: Pick<CatalogData, 'state' | 'scope' | 'facets'>): string => data.state.brand.length===1 ? `${data.scope.label} · ${data.facets.brand.find(b=>b.value===data.state.brand[0])?.label||'Sélection'}` : data.scope.label;
// Panneau de filtres replié dès le premier affichage quand le JavaScript est actif
// (sinon il se repliait au chargement du script : saut de mise en page sur mobile).
// Sans JavaScript, les filtres restent dépliés et utilisables.
const readyScript = '<script>document.documentElement.classList.add("chair-filters-ready")</script>';
const withReadyScript = (html: string): string => html.includes('"chair-filters-ready"') ? html : html.replace('</head>', () => readyScript + '\n</head>');
// Un seul H1 par page : le titre compact ne remplace celui du bandeau qu'à partir de la page 2.
const compactTitle = (title: string, continuation: boolean): string => { const tag = continuation ? 'h1' : 'p'; return `<div class="chair-catalog__compact wrap"><${tag} class="serif">${esc(title)}</${tag}></div>`; };
// La grille est déjà rendue par le serveur : le JSON embarqué porte l'état, les facettes et
// la pagination, PAS les cartes (items = 180 Ko sur 184 mesurés : les mêmes données que le
// HTML juste au-dessus). Le navigateur lit les cartes dans le DOM (promotions, position de
// retour) et ne redessine la grille qu'avec la réponse de /api/catalog.
const initialScript = (data: CatalogData, extra: Record<string, unknown> = {}): string => `<script type="application/json" id="chair-catalog-initial">${JSON.stringify({...data,items:undefined,...extra}).replace(/</g,'\\u003c')}</script><script type="module" src="/chair-catalog.js"></script>`;

function renderChairCatalog(html: string, data: CatalogData, view: CatalogView, renderCard: RenderCard): string {
  const scope=data.scope;
  const continuation=data.state.page>1;
  const title=pageTitle(data);
  const sub=scope.handle==='chaises' ? scope.sub : (data.collection?.description || scope.sub);
  html=html.replace('<html lang="fr">',`<html lang="fr" class="plp-collection" data-chair-catalog${continuation?' data-chair-continuation':''}${data.state.brand.length?' data-catalog-brand':''}>`)
    .replace('<h1 data-plp-title>Le catalogue</h1>',`<h1 data-plp-title data-context>${esc(title)}</h1>`)
    .replace('<p data-plp-sub>Mobilier de design, choisi pièce par pièce.</p>',()=>`<p data-plp-sub>${esc(sub)}</p>`)
    .replace(/  <div class="filterbar"[\s\S]*?(?=  <section class="section wrap" data-pop-section)/,'')
    .replace(/  <section class="section wrap" data-pop-section[\s\S]*?<\/section>/,'')
    .replace(/  <div class="wrap plp-countline">[^\n]*\n/,'')
    .replace(/  <div class="wrap plp-chips"[^\n]*\n/,'')
    .replace('<div class="wrap" data-breadcrumb>',()=>compactTitle(title,continuation)+'<div class="wrap" data-breadcrumb>')
    .replace(/<div class="grid-head" id="grille">[\s\S]*?<\/div>/,()=>`<div class="grid-head chair-catalog__controls" id="grille" data-chair-controls>${view.filterControls(data)}</div><p class="catalog-filters__status" data-chair-status role="status" aria-live="polite"></p>`)
    .replace('<div class="pgrid" data-grid></div>',()=>`<div class="pgrid" data-grid data-ssr="1">${data.items.length?data.items.map(p=>renderCard(p,view.scopeURL(scope,data.state))).join(''):view.emptyState(scope)}</div>`)
    .replace('<nav class="plp-pagination" data-pagination aria-label="Pagination" hidden></nav>',()=>`<nav class="plp-pagination" data-pagination aria-label="Pagination : ${esc(scope.label)}"${data.totalPages<=1?' hidden':''}>${view.chairPagination(data)}</nav>`)
    // Conserver le template et ses composants ; remplacer uniquement le contrôleur
    // de liste historique qui charge tous les lots dans le navigateur.
    .replace(/<script type="module"(?: src="\/pages\/produits\.js")?>[\s\S]*?<\/script>/,()=>initialScript(data));
  html=withReadyScript(html);
  if(continuation) {
    html=html.replace(/<section class="subhero[\s\S]*?<\/section>/,'');
    // Ce bandeau est conservé dans les données éditoriales ; ne pas précharger une
    // image invisible sur les pages suivantes (le script head s'arrête ici).
    html=html.replace('window.__hero = hero;','window.__hero = hero; return;');
  }
  return html;
}
// Pages familles (Tables, Luminaires…, Jardin, Assises) : la grille « Voir plus »
// devient la même liste filtrée ; le script de la page garde ses rubriques éditoriales.
function renderFamilyCatalog(html: string, data: CatalogData, view: CatalogView, renderCard: RenderCard): string {
  const scope=data.scope, continuation=data.state.page>1, title=pageTitle(data);
  const section=`<section class="sec catalog-section" aria-label="${esc(scope.heading)}">
      <div class="grid-head chair-catalog__controls" id="grille" data-chair-controls>${view.filterControls(data)}</div>
      <p class="catalog-filters__status" data-chair-status role="status" aria-live="polite"></p>
      <div class="fam-grid" data-grid data-ssr="1">${data.items.length?data.items.map(p=>renderCard(p,view.scopeURL(scope,data.state))).join(''):view.emptyState(scope)}</div>
      <nav class="plp-pagination" data-pagination aria-label="Pagination : ${esc(scope.label)}"${data.totalPages<=1?' hidden':''}>${view.chairPagination(data)}</nav>
    </section>`;
  const steps: [string | RegExp, () => string][]=[
    ['<html lang="fr">',()=>`<html lang="fr" data-chair-catalog${continuation?' data-chair-continuation':''}${data.state.brand.length?' data-catalog-brand':''}>`],
    [/<h1 class="fam-hero__title"[^>]*>[\s\S]*?<\/h1>/,()=>continuation?`<p class="fam-hero__title" data-plp-title data-context>${esc(title)}</p>`:`<h1 class="fam-hero__title" data-plp-title data-context>${esc(title)}</h1>`],
    ['<div class="wrap" data-breadcrumb></div>',()=>compactTitle(title,continuation)+'<div class="wrap" data-breadcrumb></div>'],
    [/<section class="sec" id="grille"[^>]*>[\s\S]*?<\/section>/,()=>section],
    ['</body>',()=>initialScript(data,{shell:false})+'\n</body>'],
  ];
  for(const [pattern,replacement] of steps) {
    if(!(typeof pattern==='string'?html.includes(pattern):pattern.test(html))) throw new Error('Modèle de famille inattendu : '+pattern);
    html=typeof pattern==='string'?html.replace(pattern,replacement):html.replace(pattern,replacement);
  }
  html=withReadyScript(html);
  // Page 2 et suivantes : le bandeau est masqué, ne pas le précharger.
  if(continuation) html=html.replace(/\s*<link rel="preload" as="image"[^>]*>/,'').replace(/fetchpriority="high"/g,'loading="lazy"');
  return html;
}
// Catalogue complet : même rendu que les collections, avec la composition Mobilier.
function markCatalogueSection(html: string): string {
  return html.replace(/<section class="section wrap">(\s*<div class="grid-head chair-catalog__controls")/,'<section class="section wrap catalog-section">$1');
}
export { renderChairCatalog, renderFamilyCatalog, markCatalogueSection, pageTitle };
