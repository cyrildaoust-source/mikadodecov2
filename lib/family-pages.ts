import families from '../data/family-pages.json' with { type: 'json' };
import { photoStyle } from './editorial-media.ts';
import { listingTitle } from './render/seo.ts';
import seatingIcons from '../data/seating-icons.json' with { type: 'json' };
import { escapeHtml } from './html.ts';
import type { Product } from './shopify/product-mapper.ts';
import type { PageInfo } from './shopify/types.ts';

// Photo cadrée d'une rubrique (rail de catégories, inspirations, marques).
interface FramedPhoto {
  image: string;
  position?: string;
  mobilePosition?: string;
}
export interface RailCategory extends FramedPhoto {
  handle: string;
  title: string;
}
export interface Family {
  title: string;
  description: string;
  hero: string;
  heroPosition?: string;
  heroMobilePosition?: string;
  heroAlt?: string;
  cta: string;
  gridTitle: string;
  icons?: boolean;
  featured?: { title: string; handles?: string[] };
  inspiration: { title: string; items: (FramedPhoto & { href: string; title: string })[] };
  brands: (FramedPhoto & { slug: string; name: string; logo?: string; heroPosition?: string })[];
  categories: RailCategory[];
}
const FAMILIES: Record<string, Family | undefined> = families;
const PAGE_SIZE = 24;
const jsonForHtml = (value: unknown): string => JSON.stringify(value).replace(/</g, '\\u003c');
const familyUrl = (handle: string): string => '/collections/' + encodeURIComponent(handle);

// La grille n'a pas besoin de toutes les galeries, descriptions et données PDP.
const SEED_FIELDS = ['id', 'handle', 'variantId', 'name', 'brand', 'image', 'image2', 'badge', 'compareAt', 'price', 'priceMin', 'priceMax', 'inStock', 'longDelay', 'leadTimeLabel', 'giftCard', 'christmas'] as const;
type SeedField = (typeof SEED_FIELDS)[number];
// Carte de grille : les champs de carte d'une fiche ; une carte qui n'en a pas certains les laisse vides.
export type SeedSource = Partial<Pick<Product, SeedField>> & { variants?: { options?: Product['variants'][number]['options'] }[] };
function cardSeed(product: SeedSource) {
  return {
    ...Object.fromEntries(SEED_FIELDS.map(field => [field, product[field]])),
    variants: (product.variants || []).map(variant => ({ options: variant.options || [] })),
  };
}

function nextPageUrl(handle: string, pageInfo: Partial<PageInfo> | null | undefined): string | null {
  return pageInfo?.hasNextPage && pageInfo.endCursor
    ? familyUrl(handle) + '?cursor=' + encodeURIComponent(pageInfo.endCursor) + '#grille'
    : null;
}

function rail(categories: readonly RailCategory[], { id = 'family-categories', title = 'Nos catégories', compact = false } = {}): string {
  const fit = categories.length <= 5 ? ' home-rail--fit' : '';
  return `<section class="${compact ? 'sec' : 'section wrap'}" aria-labelledby="${escapeHtml(id)}">
    <div class="home-railhead"><h2 class="serif" id="${escapeHtml(id)}">${escapeHtml(title)}</h2>
    </div>
    <div class="home-rail${fit}" data-famrail role="region" aria-labelledby="${escapeHtml(id)}">${categories.map(category => `<a class="home-rc" href="${familyUrl(category.handle)}"><img class="home-rc__img editorial-photo" style="${photoStyle(category)}" src="${escapeHtml(category.image)}" alt="" loading="lazy"><span class="home-rc__scrim" aria-hidden="true"></span><span class="home-rc__n">${escapeHtml(category.title)}</span></a>`).join('')}</div>
  </section>`;
}

function inspiration(family: Family): string {
  return `<section class="sec" aria-labelledby="family-inspiration"><h2 class="lab" id="family-inspiration">${escapeHtml(family.inspiration.title)}</h2>
    <div class="fam-inspirations" data-famrail role="region" aria-labelledby="family-inspiration">${family.inspiration.items.map(item => `<a class="scard" href="${escapeHtml(item.href)}"><span class="ph"><img class="ph-img editorial-photo" style="${photoStyle(item)}" src="${escapeHtml(item.image)}" alt="" loading="lazy"></span><span class="scard__name">${escapeHtml(item.title)}</span></a>`).join('')}</div>
  </section>`;
}

function brands(family: Family, handle: string): string {
  return `<section class="sec fam-brands" aria-labelledby="family-brands"><h2 class="lab" id="family-brands">Nos marques</h2><div class="bgrid">${family.brands.map(brand => `<a class="bcard" href="${familyUrl(handle)}?brand=${encodeURIComponent(brand.slug)}" aria-label="${escapeHtml(family.title + ' · ' + brand.name)}"><span class="ph"><img class="ph-img editorial-photo" style="${photoStyle(brand)}" src="${escapeHtml(brand.image)}" alt="" loading="lazy"></span><span class="bcard__scrim"></span><span class="bcard__logo"><img src="${escapeHtml(brand.logo || `/images/brands/${brand.slug}.svg`)}" alt="${escapeHtml(brand.name)}" loading="lazy"></span></a>`).join('')}</div></section>`;
}

// computed : sélection déjà calculée par le serveur (vide ou non) ; le navigateur ne la relit pas.
function iconSection(title: string, cards = '', computed = false): string {
  return `<section class="sec" data-icones-sec${computed ? ' data-ssr' : ''}${cards ? '' : ' hidden'} aria-labelledby="family-icons"><h2 class="lab" id="family-icons">${escapeHtml(title)}</h2><div class="fam-icon-rail" data-icones data-famrail role="region" aria-labelledby="family-icons">${cards}</div></section>`;
}

function renderSeatingPage(template: string, items: readonly SeedSource[], cards: string): string {
  return template.replace('<!-- SEATING_ICONS -->', () => iconSection(seatingIcons.title, cards))
    .replace('<script type="application/json" id="seating-icons-initial">{"items":[]}</script>', () => `<script type="application/json" id="seating-icons-initial">${jsonForHtml({ items: items.map(cardSeed) })}</script>`);
}

interface FamilyRender {
  items?: readonly SeedSource[];
  pageInfo?: Partial<PageInfo>;
  failed?: boolean;
  cards?: string;
  cursor?: string;
  featuredItems?: readonly SeedSource[];
  featuredCards?: string;
  iconCards?: string | null;
}
function renderFamilyPage(template: string, handle: string, { items = [], pageInfo = {}, failed = false, cards = '', cursor = '', featuredItems = [], featuredCards = '', iconCards = null }: FamilyRender = {}): string {
  const family = FAMILIES[handle];
  if (!family) throw new Error('Unknown family');
  const next = nextPageUrl(handle, pageInfo);
  const grid = cards || `<p class="fam-empty">${failed ? 'Les produits ne sont pas disponibles pour le moment. Vous pouvez réessayer.' : 'Cette sélection se prépare. Découvrez nos catégories ou demandez-nous conseil.'}</p>`;
  const replacements: Record<string, string> = {
    TITLE: escapeHtml(listingTitle(family.title, 'family')),
    DESCRIPTION: escapeHtml(family.description),
    URL: escapeHtml('https://www.mikadodeco.be' + familyUrl(handle) + (cursor ? '?cursor=' + encodeURIComponent(cursor) : '')),
    IMAGE: escapeHtml(family.hero.startsWith('/') ? 'https://www.mikadodeco.be' + family.hero : family.hero),
    HERO: escapeHtml(family.hero),
    HERO_STYLE: photoStyle({ position: family.heroPosition, mobilePosition: family.heroMobilePosition }),
    HERO_ALT: escapeHtml(family.heroAlt || ""),
    NAME: escapeHtml(family.title),
    HANDLE: escapeHtml(handle),
    INTRO: escapeHtml(family.description),
    CTA: escapeHtml(family.cta),
    CATEGORIES: rail(family.categories),
    FEATURED: featuredCards ? `<section class="sec" aria-labelledby="family-featured"><h2 class="lab" id="family-featured">${escapeHtml(family.featured?.title)}</h2><div class="fam-icon-rail" data-featured-products data-famrail role="region" aria-labelledby="family-featured">${featuredCards}</div></section>` : '',
    ICONS: family.icons === false ? '' : iconSection('Les icônes', iconCards || '', iconCards !== null),
    INSPIRATION: inspiration(family),
    BRANDS: brands(family, handle),
    GRID_TITLE: escapeHtml(family.gridTitle),
    GRID: grid,
    COUNT: items.length ? `${items.length} produit${items.length > 1 ? 's' : ''} affiché${items.length > 1 ? 's' : ''}` : '',
    PAGINATION: `<nav class="plp-pagination" aria-label="Suite des produits">${cursor ? `<a class="plp-page" href="${familyUrl(handle)}#grille">Revenir au début</a>` : ''}${next ? `<a class="plp-page" data-more href="${escapeHtml(next)}">Voir plus de produits</a>` : ''}${failed ? `<a class="plp-page" href="${escapeHtml(familyUrl(handle) + (cursor ? '?cursor=' + encodeURIComponent(cursor) : '') + '#grille')}">Réessayer</a>` : ''}</nav>`,
    INITIAL: jsonForHtml({ handle, items: items.map(cardSeed), featuredItems: featuredItems.map(cardSeed), pageInfo, cursor, pageSize: PAGE_SIZE, failed }),
  };
  return template.replace(/\[\[([A-Z_]+)\]\]/g, (_, key: string) => {
    const value = replacements[key];
    if (value === undefined) throw new Error('Unknown family placeholder');
    return value;
  });
}

export { FAMILIES as families, seatingIcons, PAGE_SIZE, nextPageUrl, renderFamilyPage, renderSeatingPage, rail as renderCategoryRail, cardSeed };
