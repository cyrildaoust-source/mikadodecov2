// Idées cadeaux et saison de Noël (ADR 0016) : rubriques de la page /collections/idees-cadeaux,
// bandeau de l'accueil. Ni message de saison dans la barre d'annonce, ni emballage cadeau (décisions de
// Cyril du 20 octobre 2026 : le lien « emballage offert » en tête de la barre était affreux, et l'emballage
// n'est pas un must — impossible pour les grosses pièces).
// Les réglages viennent de data/gift-ideas.json (page, toute l'année) et de lib/christmas.js
// (fenêtre de saison, bloc `noel` de data/campaigns.json). Aucun texte de saison hors fenêtre.
import giftIdeas from '../../data/gift-ideas.json' with { type: 'json' };
import { imageAtWidth, photoStyle } from '../editorial-media.ts';
import { active, badgeActive, config, exchangeOpen, now } from '../christmas.ts';
import { IN_STOCK } from '../lead-time.ts';
import { ogEscape as esc } from './og.ts';
import type { CatalogData } from '../chair-catalog-page.ts';
import type { Facet, FilterState } from '../catalog-filters.ts';

// Tranche de budget (bornes en €, sans `max` = tranche ouverte) et sa photo.
interface Band {
  label: string;
  min?: number;
  max?: number;
  image: string;
  position?: string;
  mobilePosition?: string;
}
interface Rubric {
  value: string;
  label: string;
  image: string;
  season?: boolean;
  position?: string;
  mobilePosition?: string;
}
const RUBRICS: Rubric[] = giftIdeas.categories;

const HANDLE = giftIdeas.handle;
const BASE = '/collections/' + HANDLE;
const BANDS: Band[] = giftIdeas.bands;
const pieces = (n: number): string => `${n} pièce${n > 1 ? 's' : ''}`;
const bandKey = (b: Band): string => `${b.min ?? ''}|${b.max ?? ''}`;
// Une tuile = un point d'entrée : cliquer une tranche remplace la rubrique, et inversement (demande de Cyril du
// 13 octobre) ; combiner les deux se fait dans la barre de filtres, sous les tuiles.
function bandHref(b: Band): string {
  const q = new URLSearchParams();
  if (b.min != null) q.set('min', String(b.min));
  if (b.max != null) q.set('max', String(b.max));
  return BASE + (q.size ? '?' + q : '');
}
const bandActive = (b: Band, state: FilterState): boolean => (state.min ?? null) === (b.min ?? null) && (state.max ?? null) === (b.max ?? null);
const categoryHref = (value: string): string => BASE + '?category=' + encodeURIComponent(value);
const tileImage = (image: string): string => image.startsWith('https://cdn.shopify.com/') ? imageAtWidth(image, 800) : image;

// Tranches de budget : cartes photo (mêmes cartes que « Nos familles » : dégradé bas→haut, titre serif en bas),
// la tranche active cerclée de bleu ; le nombre de pièces sous le titre.
function budgetSection(counts: readonly number[], state: FilterState): string {
  const tiles = BANDS.map((b, i) => `<a class="home-rc gift-band${bandActive(b, state) ? ' is-active' : ''}" href="${esc(bandHref(b))}#grille" data-chair-link data-gift-band="${esc(bandKey(b))}"${bandActive(b, state) ? ' aria-current="true"' : ''}><img class="home-rc__img editorial-photo" style="${photoStyle(b)}" src="${esc(tileImage(b.image))}" alt="" loading="lazy"><span class="home-rc__scrim" aria-hidden="true"></span><span class="home-rc__n">${esc(b.label).replace(/ €/g, "&nbsp;€")}</span>${Number.isInteger(counts[i]) ? `<span class="home-rc__count">${pieces(counts[i] ?? 0)}</span>` : ''}</a>`).join('');
  return `<section class="section wrap gift-discovery" aria-labelledby="gift-budget">
    <div class="home-railhead"><h2 class="serif" id="gift-budget">Par budget</h2></div>
    <div class="gift-bands">${tiles}</div>
  </section>`;
}
// Rubriques « Pour qui » (collègue, belle-maman, les animaux…) : seules celles qui ont des fiches sont montrées.
// `rubrics` = facettes de la page SANS filtre : une tuile est un point d'entrée, elle reste visible quand une
// tranche de budget est active (la cliquer remplace la tranche).
function recipientsSection(rubrics: readonly Facet[] | null | undefined, state: FilterState): string {
  const counts = new Map((rubrics || []).map(c => [c.value, c.count]));
  // Une rubrique `season: true` (l'hôte du réveillon) n'apparaît qu'en saison de Noël.
  const shown = RUBRICS.filter(c => (!c.season || active()) && ((counts.get(c.value) ?? 0) > 0 || (state.category || []).includes(c.value)));
  if (!shown.length) return '';
  const tiles = shown.map(c => `<a class="home-rc${(state.category || []).includes(c.value) ? ' is-active' : ''}" href="${esc(categoryHref(c.value))}#grille" data-chair-link data-gift-cat="${esc(c.value)}"><img class="home-rc__img editorial-photo" style="${photoStyle(c)}" src="${esc(tileImage(c.image))}" alt="" loading="lazy"><span class="home-rc__scrim" aria-hidden="true"></span><span class="home-rc__n">${esc(c.label)}</span></a>`).join('');
  return `<section class="section wrap gift-discovery" aria-labelledby="gift-usage">
    <div class="home-railhead"><h2 class="serif" id="gift-usage">Pour qui</h2></div>
    <div class="home-rail gift-rail" data-famrail role="region" aria-labelledby="gift-usage">${tiles}</div>
  </section>`;
}
// Repères de saison : « Livré avant Noël », échange jusqu'au 31 janvier, carte cadeau.
function notesSection(giftCard: { handle?: string } | null, at: number): string {
  const c = config();
  const notes: [string, string][] = [];
  if (badgeActive(at)) notes.push(['Livré avant Noël', `Le repère « Livré avant Noël » apparaît sur les articles qui arrivent au plus tard le ${esc(c.deliveryByLabel)} si vous commandez aujourd'hui, d'après leur délai réel. Les pièces en stock partent en ${esc(IN_STOCK)} et se retirent en boutique sous 24 h.`]);
  if (exchangeOpen(at) && c.exchange) notes.push([`Échange jusqu'au ${esc(c.exchange.untilLabel)}`, `Pour tout cadeau acheté à partir du ${esc(c.exchange.fromLabel)} : échange ou avoir en boutique sur présentation du ticket ou de la confirmation de commande, hors promotions. En ligne, vous disposez de 14 jours pour changer d'avis.`]);
  if (giftCard?.handle) notes.push(['La carte cadeau', `Le montant de votre choix, envoyé par e-mail dès le paiement. <a href="/produit.html?handle=${encodeURIComponent(giftCard.handle)}">Offrir une carte cadeau</a>.`]);
  if (!notes.length) return '';
  return `<section class="section wrap gift-discovery" aria-label="Nos engagements pour vos cadeaux"><div class="gift-notes">${notes.map(([title, text]) => `<div class="gift-note"><h3 class="serif">${title}</h3><p>${text}</p></div>`).join('')}</div></section>`;
}
// Page rendue par le serveur (renderChairCatalog) : rubriques avant la grille, texte de saison sous le titre.
interface GiftsRender {
  counts?: readonly number[];
  rubrics?: readonly Facet[] | null;
  giftCard?: { handle?: string } | null;
  at?: number;
}
function renderGiftsPage(html: string, data: Pick<CatalogData, 'state' | 'facets'>, { counts = [], rubrics = null, giftCard = null, at = now() }: GiftsRender = {}): string {
  if (badgeActive(at)) html = html.replace(/<p data-plp-sub>[^<]*<\/p>/, () => `<p data-plp-sub>${esc(giftIdeas.seasonDescriptionBadge)}</p>`);
  if (data.state.page > 1) return html;                      // pages suivantes : la grille seule, comme Mobilier
  const sections = budgetSection(counts, data.state) + recipientsSection(rubrics || data.facets?.category, data.state) + notesSection(giftCard, at);
  return html.replace(/<section class="section wrap">(\s*<div class="grid-head chair-catalog__controls")/, (_m, head: string) => sections + '<section class="section wrap catalog-section">' + head);
}
// Accueil, pendant la saison : une case photo par budget, comme sur la page Idées cadeaux et « Nos familles »
// (Cyril, 21 octobre 2026 : les boutons posés sur une photo n'étaient pas beaux).
function homeGiftsHTML(at = now()): string {
  if (!active(at)) return '';
  const tiles = BANDS.map((b) => `<a class="home-rc gift-band" href="${esc(bandHref(b))}#grille"><img class="home-rc__img editorial-photo" style="${photoStyle(b)}" src="${esc(tileImage(b.image))}" alt="" loading="lazy"><span class="home-rc__scrim" aria-hidden="true"></span><span class="home-rc__n">${esc(b.label).replace(/ €/g, "&nbsp;€")}</span></a>`).join('');
  return `<section class="section wrap home-gifts" aria-labelledby="home-gifts">
    <div class="shead"><h2 class="serif" id="home-gifts">Idées cadeaux</h2><a href="${BASE}">Toutes les idées cadeaux</a></div>
    <div class="gift-bands">${tiles}</div>
  </section>`;
}
// Navigation : « Idées cadeaux » avant Promotions, dans la barre et dans le tiroir mobile, TOUTE L'ANNÉE
// (décision de Cyril du 13 octobre 2026 : la page sert aussi hors Noël — anniversaires, crémaillères).
function navLinksHTML(): { top: string; drawer: string } {
  return { top: `<a href="${BASE}" class="nlink">Idées cadeaux</a>`, drawer: `<a class="drawer__link" href="${BASE}">Idées cadeaux</a>` };
}
export { BANDS, homeGiftsHTML, navLinksHTML, renderGiftsPage };
