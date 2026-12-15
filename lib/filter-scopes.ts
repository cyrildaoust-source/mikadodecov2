// Pages dotées des filtres « Filtrer et trier » du pilote Chaises.
// - Sous-catégories du méga menu : depuis le 24 septembre 2026.
// - Familles (dont Jardin et Assises) et catalogue complet : demande du propriétaire
//   du 24 septembre, avec un filtre « Catégorie ».
// Toutes lisent l'index commun (lib/catalog-index.js). Si l'index manque, les
// sous-catégories filtrées depuis le premier jour relisent leur collection
// (fallback 'collection') ; les autres pages reprennent leur liste d'origine ('legacy').
// Les marques du registre (mega-menu-brands.json) sont des collections comme les autres.
import navigationData from '../v3/navigation-data.json' with { type: 'json' };
import megaMenuBrands from '../v3/mega-menu-brands.json' with { type: 'json' };
import designersData from '../v3/designers-data.json' with { type: 'json' };
interface NavCollection {
  label: string;
  kind: string;
  parent?: string;
}
const collections: Record<string, NavCollection | undefined> = {
  ...navigationData.collections,
  ...Object.fromEntries(megaMenuBrands.brands.map(b => [b.href.split('/').pop(), { label: b.name, kind: 'brand' }])),
};
import families from '../data/family-pages.json' with { type: 'json' };
import landing from '../data/catalog-landing.json' with { type: 'json' };
import giftIdeas from '../data/gift-ideas.json' with { type: 'json' };
interface Designer {
  name: string;
  slug: string;
  tags?: string[];
  bio?: string;
  hidden?: boolean;
}
const designers: Record<string, Designer> = Object.fromEntries(designersData.designers.filter((d: Designer) => d.slug && !d.hidden).map(d => [d.slug, d]));
const familyPages: Record<string, { gridTitle?: string; description?: string } | undefined> = families;
import { tableSources, isOutdoor } from './table-collections.ts';
import { isPromoTagged } from './promo-tags.ts';
import { slug, type CatalogCard, type Sort } from './catalog-filters.ts';
import { brandText } from './brand-texts.ts';

export interface Category {
  value: string;
  label: string;
}
// Appartenance d'une page aux fiches de l'index : la part qui distingue les sortes de pages.
type Membership =
  | { kind: 'subcategory' | 'family'; members: string; accept?: string | null }
  | { kind: 'catalogue' | 'gifts' | 'promotions'; members: null }
  | { kind: 'collection'; collectionKind: string; members: string; vendor?: string }
  | { kind: 'designer'; tags: string[]; fixed: { designer: string }; members?: undefined }
  | { kind: 'tagged'; words: string[]; members?: undefined };
// Textes et réglages de la page filtrée (generic) ; une rubrique de mots de tags (tagged) n'en a pas.
interface PageOptions {
  basePath: string;
  heading: string;
  sub: string;
  formLabel: string;
  sortLabel: string;
  empty: string;
  all: string;
  unavailable: string;
  fallback: 'collection' | 'legacy' | null;
  ogTitle: string;
  ogDescription: string;
  popLabel: string;
  sortOptions: [Sort, string][];
  discountBands: number[];
  priceBands: { label: string; min: number | null; max: number | null }[];
  categories: Category[];
  categoryKind: 'family';
  order: 'families' | 'mix' | 'collection';
  preferDiscount: boolean;
  defaultSort: Sort;
}
export type FilterScope = { handle: string; label: string } & Membership & Partial<PageOptions>;
// Page filtrée complète : ses textes sont tous présents.
export type PageScope = { handle: string; label: string } & Membership & Pick<PageOptions, 'basePath' | 'heading' | 'sub' | 'formLabel' | 'sortLabel' | 'empty' | 'all' | 'unavailable'> & Partial<PageOptions>;
// Portée minimale d'une valeur du filtre Catégorie.
export type MemberScope = FilterScope | { handle: string; kind: 'subcategory'; members: string; accept?: null; label?: undefined };
type MembersOf = (handle: string | null | undefined) => Set<string> | null;

// Canapés : 712 modèles, environ 11 s de lecture directe (mesure du 24 septembre) ;
// les tables suivent leurs règles intérieur/extérieur. Filtrés via l'index uniquement.
const INDEX_ONLY = new Set(['canapes']);
const COLLECTION_KINDS = new Set(['brand', 'range', 'selection']);
const INTERNAL = new Set(['featured', 'frontpage', 'all']);

const CHAIRS: PageScope = {
  handle: 'chaises', kind: 'subcategory', members: 'chaises', label: 'Chaises', basePath: '/collections/chaises', fallback: 'collection',
  heading: 'Trouvez votre chaise', sub: 'Des matières, des lignes et des couleurs pour trouver la vôtre.',
  formLabel: 'Filtrer les chaises', sortLabel: 'Trier les chaises', empty: 'Aucune chaise ne correspond à ces filtres.', all: 'Voir toutes les chaises',
  unavailable: 'Impossible de charger les chaises pour le moment.',
};
const FAMILY_HEADINGS: Record<string, string> = { sieges: 'Toutes les assises', outdoor: 'Tous les produits jardin' };

const subcategoriesOf = (family: string): Category[] => Object.entries(collections)
  .flatMap(([value, c]) => (c?.kind === 'subcategory' && c.parent === family ? [{ value, label: c.label }] : []));

// Titre de la grille d'une sous-catégorie : « Notre sélection de fauteuils » (jamais « Tout le catalogue » sur une
// page qui n'en montre qu'une partie, Cyril, 22 octobre 2026).
function selectionHeading(label: string): string {
  if (/^salle de bain$/i.test(label)) return 'Notre sélection pour la salle de bain';
  const words = label.charAt(0).toLowerCase() + label.slice(1);
  return (/^[aeiouyéèêàâîôû]/i.test(words) ? 'Notre sélection d’' : 'Notre sélection de ') + words;
}

type GenericExtra = Membership & Partial<PageOptions> & Partial<Pick<PageScope, 'heading' | 'sub' | 'formLabel' | 'sortLabel' | 'empty' | 'all' | 'unavailable' | 'basePath'>>;
function generic(handle: string, label: string, extra: GenericExtra): PageScope {
  return {
    handle, label, basePath: '/collections/' + handle,
    heading: 'Tous les modèles', sub: 'Mobilier de design, choisi pièce par pièce.',
    formLabel: 'Filtrer : ' + label, sortLabel: 'Trier : ' + label,
    empty: 'Aucun modèle ne correspond à ces filtres.', all: 'Voir tous les modèles',
    unavailable: 'Impossible de charger ces modèles pour le moment.',
    // Titre et description SEO : lib/seo-meta.js, sauf texte propre à la page (ogTitle, ogDescription).
    ...extra,
  };
}

const CATALOGUE_CATEGORIES: Category[] = landing.categories.map(c => ({ value: c.handle, label: c.title }));
const CATALOGUE = generic('catalogue', landing.title, {
  kind: 'catalogue', basePath: '/produits.html', fallback: 'legacy', members: null, order: 'families',
  heading: 'Tout le catalogue', sub: landing.description,
  formLabel: 'Filtrer le catalogue', sortLabel: 'Trier le catalogue', all: 'Voir tout le catalogue',
  popLabel: 'Notre sélection',   // familles en alternance, pas un classement des ventes
  categories: CATALOGUE_CATEGORIES,
  ogTitle: 'Mobilier & objets de design · Mikado Deco', ogDescription: landing.description,
});

// Idées cadeaux (ADR 0016) : page filtrable SANS collection Shopify. Membres = fiches de l'index
// portant un tag cadeau de l'importateur (mot `cadeau`/`cadeaux` dans le tag : cadeau, idee-cadeau,
// cadeau-design, coffret-cadeau, cadeau-enfant…) ou le tag `noel`. Rubriques « pour qui, pour quoi »
// (data/gift-ideas.json) = familles ou sélections du site, ou des mots de tags (« Pour les enfants »).
const tagWords = (tag: unknown): string[] => String(tag || '').toLowerCase().split('-');
const hasWord = (tags: readonly string[] | null | undefined, words: readonly string[]): boolean => (tags || []).some(tag => tagWords(tag).some(word => words.includes(word)));
const GIFT_WORDS = ['cadeau', 'cadeaux'];
const GIFT_TAGS = ['noel'];
const isGiftIdea = (card: Pick<CatalogCard, 'tags'>): boolean => hasWord(card.tags, GIFT_WORDS) || (card.tags || []).some(tag => GIFT_TAGS.includes(String(tag).toLowerCase()));
const TAGGED: Record<string, FilterScope> = Object.fromEntries(giftIdeas.categories.flatMap((c): [string, FilterScope][] => (Array.isArray(c.tags) && c.tags.length
  ? [[c.value, { handle: c.value, kind: 'tagged', label: c.label, words: c.tags.map(w => String(w).toLowerCase()) }]] : [])));
const GIFTS = generic(giftIdeas.handle, giftIdeas.title, {
  kind: 'gifts', members: null, fallback: null, categoryKind: 'family', order: 'mix',
  // Les remises en tête et la finition remisée sur la carte ; les tranches de budget aussi dans le filtre Prix.
  preferDiscount: true, priceBands: giftIdeas.bands.map((b: { label: string; min?: number; max?: number }) => ({ label: b.label, min: b.min ?? null, max: b.max ?? null })),
  heading: 'Toutes les idées cadeaux', sub: giftIdeas.description,
  formLabel: 'Filtrer les idées cadeaux', sortLabel: 'Trier les idées cadeaux', all: 'Voir toutes les idées cadeaux',
  empty: 'Aucune idée cadeau ne correspond à ces filtres.', unavailable: 'Impossible de charger les idées cadeaux pour le moment.',
  categories: giftIdeas.categories.map(c => ({ value: c.value, label: c.label })),
  popLabel: 'Notre sélection',
  ogTitle: 'Idées cadeaux design à Bruxelles · Mikado Deco', ogDescription: giftIdeas.description,
});

// Promotions (16 octobre 2026, demande de Cyril : « aucun filtre, c'est dommage ») : page filtrable
// depuis l'index, sans relire la collection Shopify à chaque visite. Membre = fiche portant l'une des
// quatre balises de raison (lib/promo-tags.js), la règle unique des collections `promotions` et
// `code-bienvenue-eligible` (décision de Cyril du 16 octobre). Repli sans index : la liste directe de
// la collection, toujours dans la page filtrable.
const PROMOTIONS = generic('promotions', 'Promotions', {
  kind: 'promotions', members: null, fallback: 'collection', categoryKind: 'family', order: 'mix', preferDiscount: true,
  categories: CATALOGUE_CATEGORIES,
  // Tuiles par famille (comptes réels), raccourcis par tranche de remise. Grille mélangée par défaut, marques en alternance
  // et ordre stable (Cyril, 21/10 : plutôt qu'ouvrir sur la plus forte remise) ; « Plus forte remise » reste un tri au choix.
  discountBands: [20, 30, 50],
  sortOptions: [['pop', 'Notre sélection'], ['remise', 'Plus forte remise'], ['asc', 'Prix croissant'], ['desc', 'Prix décroissant'], ['az', 'Nom : A → Z']],
  heading: 'Toutes les promotions', sub: 'Prix barrés et offres du moment sur les pièces de nos marques.',
  formLabel: 'Filtrer les promotions', sortLabel: 'Trier les promotions', all: 'Voir toutes les promotions',
  empty: 'Aucune promotion ne correspond à ces filtres.', unavailable: 'Impossible de charger les promotions pour le moment.',
  popLabel: 'Notre sélection',
  ogTitle: 'Promotions · Mikado Deco',
  ogDescription: 'Les promotions du moment chez Mikado Deco : prix barrés et offres de nos marques de design, à retirer à Uccle ou livrées en Belgique.',
});

// Pages créateurs (/produits.html?designer=<slug>) : pièces portant ses tags,
// rendues par le serveur depuis l'index, avec les familles pour catégories.
function designerScope(slug: string): PageScope | null {
  const d = Object.hasOwn(designers, slug) ? designers[slug] ?? null : null;
  if (!d || !Array.isArray(d.tags) || !d.tags.length) return null;
  return generic('designer:' + slug, d.name, {
    kind: 'designer', basePath: '/produits.html', fixed: { designer: slug }, tags: d.tags, fallback: 'legacy',
    categories: CATALOGUE_CATEGORIES, categoryKind: 'family',
    heading: 'Les pièces de ' + d.name, sub: d.bio || '',
    ogTitle: d.name + ' · Mikado Deco',
    ogDescription: d.bio || `Les pièces signées ${d.name} chez Mikado Deco. Retrait à Uccle, livraison en Belgique.`,
  });
}
// Page filtrée servie telle quelle : tous ses textes de page sont présents (une rubrique de mots de tags n'en a pas).
const PAGE_TEXTS = ['basePath', 'heading', 'sub', 'formLabel', 'sortLabel', 'empty', 'all', 'unavailable'] as const;
export function isPageScope(scope: FilterScope): scope is PageScope {
  return PAGE_TEXTS.every(field => typeof scope[field] === 'string');
}
function filterScope(handle: string): FilterScope | null {
  if (handle === 'chaises') return CHAIRS;
  if (handle === GIFTS.handle) return GIFTS;
  if (handle === PROMOTIONS.handle) return PROMOTIONS;
  if (Object.hasOwn(TAGGED, handle)) return TAGGED[handle] ?? null;
  if (handle.startsWith('designer:')) return designerScope(handle.slice(9));
  if (handle === 'catalogue') return CATALOGUE;
  const c = collections[handle];
  if (!c) return null;
  if (c.kind === 'family') {
    const label = c.label;
    return generic(handle, label, {
      kind: 'family', fallback: 'legacy', members: handle,
      heading: familyPages[handle]?.gridTitle || FAMILY_HEADINGS[handle] || 'Tous les modèles',
      sub: familyPages[handle]?.description || '',
      categories: subcategoriesOf(handle),
      // Assises : sans le mobilier de jardin classé dans la collection (règle de la liste d'origine).
      accept: handle === 'sieges' ? 'indoor-seating' : handle === 'tables' ? 'indoor-tables' : null,
      ogDescription: familyPages[handle]?.description || '',
    });
  }
  // Marques, gammes, créateurs et sélections : rendus complets par le serveur depuis
  // l'index, dans l'ordre choisi dans Shopify, avec les familles pour catégories.
  // Les collections internes restent hors du site filtré.
  if (COLLECTION_KINDS.has(c.kind)) {
    if (INTERNAL.has(handle) || /^claude-/.test(handle)) return null;
    return generic(handle, c.label, {
      kind: 'collection', collectionKind: c.kind, members: handle, fallback: 'legacy', order: 'collection',
      // Marque sans collection Shopify (Hartô, Missoni… 30 octobre 2026) : ses fiches, par le fournisseur.
      ...(c.kind === 'brand' ? { vendor: handle } : {}),
      // Texte de marque tenu par le site (data/brand-texts.json) quand Shopify n'en a pas.
      ...brandIntro(c.kind, handle),
      categories: CATALOGUE_CATEGORIES, categoryKind: 'family',
      popLabel: handle === 'nouveautes' ? 'Les plus récents' : 'Notre sélection',
      heading: handle === 'nouveautes' ? 'Toutes les nouveautés' : 'Tous les modèles',
    });
  }
  if (c.kind !== 'subcategory') return null;
  const tables = tableSources(handle);
  return generic(handle, c.label, {
    kind: 'subcategory', members: handle, heading: selectionHeading(c.label),
    fallback: tables || INDEX_ONLY.has(handle) ? 'legacy' : 'collection',
    accept: tables ? 'table:' + handle : null,
  });
}

// Texte de marque tenu par le site : sous-titre et description de la page.
function brandIntro(kind: string, handle: string): { sub?: string; ogDescription?: string } {
  const intro = kind === 'brand' ? brandText(handle)?.intro : undefined;
  return intro === undefined ? {} : { sub: intro, ogDescription: intro };
}

// Règles d'appartenance, appliquées aux fiches de l'index (tags, collections, type).
function acceptProduct(scope: MemberScope, card: Pick<CatalogCard, 'id' | 'tags' | 'brand' | 'productType' | 'collections'>, membersOf: MembersOf): boolean {
  if (scope.kind === 'promotions') return isPromoTagged(card.tags);
  if (scope.kind === 'designer') { const tags = scope.tags; return (card.tags || []).some(tag => tags.includes(tag)); }
  if (scope.kind === 'gifts') return isGiftIdea(card);
  if (scope.kind === 'tagged') return hasWord(card.tags, scope.words);
  if (scope.kind === 'collection' && scope.vendor && !membersOf(scope.members)) return slug(card.brand) === scope.vendor;
  if (scope.kind !== 'subcategory' && scope.kind !== 'family') return true;
  if (!scope.accept) return true;
  if (scope.accept === 'indoor-seating') return !(card.tags || []).includes('exterieur') || (card.tags || []).includes('interieur');
  if (scope.accept === 'indoor-tables') return tableSources('tables')?.[0]?.accept(card) ?? false;
  if (scope.accept.startsWith('table:')) {
    const sources = tableSources(scope.accept.slice(6)) || [];
    return sources.some(source => membersOf(source.handle)?.has(card.id) && source.accept(card));
  }
  return true;
}
// Une famille réunit sa collection Shopify et ses sous-catégories du menu : les
// collections familles sont incomplètes (24 septembre : Assises sans aucun des 712
// canapés, Tables sans table basse). La première source est obligatoire.
const familyUnion = (family: string): string[] => [family, ...subcategoriesOf(family).map(c => c.value)];
// Tables outdoor : complétée par les tables extérieures de la collection Tables.
const tableAccept = (scope: MemberScope): string | null => ((scope.kind === 'subcategory' || scope.kind === 'family') && scope.accept?.startsWith('table:') ? scope.accept.slice(6) : null);
const memberSources = (scope: MemberScope): string[] => {
  const table = tableAccept(scope);
  return table !== null ? (tableSources(table) || []).map(s => s.handle)
    : scope.kind === 'family' ? familyUnion(scope.handle) : scope.members ? [scope.members] : [];
};
// Valeur du filtre Catégorie : une sous-catégorie (familles) ou une famille entière,
// avec ses règles (catalogue), pour afficher les mêmes nombres que la page famille.
const categoryScope = (scope: FilterScope, value: string): MemberScope | null => scope.kind === 'catalogue' || scope.categoryKind === 'family' ? filterScope(value) : { handle: value, kind: 'subcategory', members: value };

// Collections dont l'index doit porter les membres : les pages définies par des règles (promotions) n'en ont pas.
const filterScopeHandles = (): string[] => ['chaises', ...Object.keys(collections).filter(h => h !== 'chaises' && filterScope(h)?.members)];
// Collections dont l'index commun doit connaître les membres.
const indexedCollections = (): string[] => [...new Set([...filterScopeHandles(), ...CATALOGUE_CATEGORIES.map(c => c.value)])];

// Une collection Shopify de créateur (navigation kind « designer ») qui a sa page créateur sur le site :
// l'adresse de la collection renvoie vers la page créateur, qui fait foi (Cyril, 21 octobre 2026 : deux pages
// « Charles & Ray Eames » différentes n'avaient pas de sens). null si le créateur n'a pas de page.
// Un créateur = une seule page, /produits.html?designer=<slug> (Cyril, 22 octobre 2026 : « une collection par créateur
// n'a pas de sens »). Les anciennes collections Shopify de créateurs ne sont plus des pages du site : leur adresse renvoie
// (301) vers la page créateur, ou vers la liste des designers quand le créateur n'a pas de page (Pierre Paulin, aucune pièce).
// Le renvoi garde les liens et le référencement déjà acquis ; les collections elles-mêmes sont à supprimer côté Shopify.
const DESIGNER_COLLECTIONS: Record<string, string | null> = {
  'verner-panton': 'verner-panton', 'alvar-aalto': 'alvar-aalto', 'jean-prouve': 'jean-prouve',
  'julien-de-smedt': 'julien-de-smedt', 'charles-ray-eames': 'charles-ray-eames', 'pascal-mourgue': 'pascal-mourgue',
  'achille-castiglioni': 'achille-castiglioni', 'hella-jongerius': 'hella-jongerius', 'hans-wegner': 'hans-j-wegner',
  'pierre-paulin': null,
};
function designerPageFor(handle: string): string | null {
  if (!Object.hasOwn(DESIGNER_COLLECTIONS, handle)) return null;
  const slug = DESIGNER_COLLECTIONS[handle];
  return slug && Object.hasOwn(designers, slug) ? '/produits.html?designer=' + encodeURIComponent(slug) : '/designers.html';
}

export { designerPageFor, filterScope, filterScopeHandles, indexedCollections, acceptProduct, memberSources, categoryScope, isOutdoor, CATALOGUE, GIFTS };
