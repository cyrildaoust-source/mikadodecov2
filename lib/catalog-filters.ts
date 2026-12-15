// Contrat de filtrage du pilote Chaises. Les valeurs inconnues restent distinctes
// de « non ». Aucune caractéristique n'est déduite de la marque ou d'une photo.
import productVariant from '../v3/product-variant.js';   // module partagé avec le navigateur (UMD)
const { imageIdentity } = productVariant;
import { IN_STOCK, leadTimeFor, onOrderLabel } from './lead-time.ts';
import { flagsFor } from './christmas.ts';
import { isOwnVendor } from './config.ts';
import { isPromoTagged } from './promo-tags.ts';
import type { Product, ProductVariant } from './shopify/product-mapper.ts';

// Métachamp de filtre (requête du catalogue, lib/chair-catalog.ts) : valeur brute, ou références à des métaobjets.
interface MetaObject {
  handle?: string | null;
  fields?: { key: string; value?: string | null }[] | null;
}
export interface FilterMetafield {
  namespace: string;
  key: string;
  value: string;
  type?: string | null;
  reference?: MetaObject | null;
  references?: { nodes: MetaObject[] } | null;
}
export interface FilterVariantNode {
  selectedOptions?: { name: string; value: string }[] | null;
  filterMetafields?: (FilterMetafield | null)[] | null;
}
// Fiche Shopify brute du catalogue, lue pour ses seuls champs de filtre.
export interface FilterNode {
  tags?: string[] | null;
  filterMetafields?: (FilterMetafield | null)[] | null;
  variants: { edges: { node: FilterVariantNode }[] };
}
// Carte d'une fiche dans l'index : la fiche du site, sans le texte ni l'image brute une fois empaquetée.
// SKU absent des fiches relues de l'index empaqueté (packIndex le retire).
export type CardVariant = Omit<ProductVariant, 'sku'> & { sku?: string };
export type CatalogCard = Omit<Product, 'firstImageRaw' | 'description' | 'variants'> & Partial<Pick<Product, 'firstImageRaw' | 'description'>> & { variants: CardVariant[] };
export type MeasureKey = 'seat_height_cm' | 'width_cm' | 'depth_cm' | 'height_cm';
export type Measurement = { value: number; source: string };
export type FilterVariant = CardVariant & {
  searchFacts: string | null;
  finishLabel: string;
  appearance: string[];
  partialFinish: boolean;
  searchWords: string[];
  color: string[];
  material: string[];
};
export interface FilterProduct {
  card: CatalogCard;
  searchFacts: string | null;
  brand: string;
  usage: string[];
  features: string[];
  measurements: Record<MeasureKey, Measurement | null>;
  variants: FilterVariant[];
  // Catégories de la page (scopeProducts), quand la page en a.
  category?: string[];
}
type ListKey = 'category' | 'brand' | 'color' | 'material' | 'usage' | 'feature';
type NumberKey = 'min' | 'max' | 'seat_min' | 'seat_max';
export type Sort = 'pop' | 'asc' | 'desc' | 'az' | 'remise';
export type FilterState = {
  sort: Sort;
  page: number;
  tag: string;
  stock: boolean;
  q: string;
  discount: number;
} & Record<ListKey, string[]> & Record<NumberKey, number | null>;
export type FilterInput = URLSearchParams | Record<string, unknown>;
// Carte cadeau Shopify : rien à expédier ; même texte en dur dans v3/product-card.mjs (module navigateur).
const GIFT_CARD_LABEL = 'Envoyée par e-mail';
const normalize = (value: unknown): string => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/ø/g, 'o').replace(/æ/g, 'ae').replace(/[’']/g, ' ').replace(/[^a-z0-9]+/g, ' ').trim();
const slug = (value: unknown): string => normalize(value).replace(/ /g, '-');
const unique = <T>(values: Iterable<T>): T[] => [...new Set(values)];
const UNKNOWN = 'non-renseigne';
const COLORS: Record<string, string> = { blanc: 'Blanc', beige: 'Beige', gris: 'Gris', noir: 'Noir', brun: 'Brun', rouge: 'Rouge', rose: 'Rose', orange: 'Orange', jaune: 'Jaune', vert: 'Vert', bleu: 'Bleu', violet: 'Violet', naturel: 'Bois naturel', dore: 'Doré', argent: 'Argenté', [UNKNOWN]: 'Autres finitions' };
const MATERIALS: Record<string, string> = { bois: 'Bois', metal: 'Métal', plastique: 'Plastique', tissu: 'Tissu', cuir: 'Cuir', corde: 'Corde & fibres', [UNKNOWN]: 'Matière non précisée' };
const USAGES: Record<string, string> = { interieur: 'Intérieur', exterieur: 'Extérieur', [UNKNOWN]: 'Usage non précisé' };
const FEATURES: Record<string, string> = { accoudoirs: 'Avec accoudoirs', 'sans-accoudoirs': 'Sans accoudoirs', empilable: 'Empilable', pliant: 'Pliant' };
// Correspondances explicites du nuancier déjà documenté dans le site.
const FERMOB_COLORS: Record<string, string> = { cactus: 'vert', pesto: 'vert', romarin: 'vert', 'menthe glaciale': 'vert', reglisse: 'noir', carbone: 'gris', guimauve: 'violet', miel: 'jaune', 'citron givre': 'jaune', 'pain d epices': 'brun', muscade: 'brun', tonka: 'brun', 'cerise noire': 'rouge', piment: 'rouge' };
const COLOR_WORDS: Record<string, string> = { blanc: 'blanc', white: 'blanc', creme: 'blanc', beige: 'beige', sand: 'beige', sable: 'beige', gris: 'gris', grey: 'gris', gray: 'gris', noir: 'noir', black: 'noir', brun: 'brun', marron: 'brun', brown: 'brun', rouge: 'rouge', red: 'rouge', rose: 'rose', pink: 'rose', orange: 'orange', tangerine: 'orange', jaune: 'jaune', yellow: 'jaune', vert: 'vert', green: 'vert', bleu: 'bleu', blue: 'bleu', violet: 'violet', purple: 'violet', mauve: 'violet', lilac: 'violet', lilas: 'violet', dore: 'dore', gold: 'dore', golden: 'dore', argent: 'argent', silver: 'argent', chrome: 'argent' };
const MATERIAL_WORDS: Record<string, RegExp> = { bois: /\b(bois|wood|chene|oak|hetre|beech|frene|ash|noyer|walnut|bouleau|birch|teck|teak|contreplaque|plywood)\b/, metal: /\b(metal|acier|steel|aluminium|aluminum|inox|iron|fer|chrome)\b/, plastique: /\b(plastique|plastic|polypropylene|polycarbonate|polyurethane|polyethylene|polyamide|resine|resin|abs)\b/, tissu: /\b(tissu|fabric|textile|laine|wool|velours|velvet|coton|cotton|polyester|lin|linen)\b/, cuir: /\b(cuir|leather)\b/, corde: /\b(corde|cord|cordage|rotin|rattan|cannage|cane|paille|straw)\b/ };

function colors(value: unknown, brand: unknown = ''): string[] {
  const text = normalize(value);
  const fermob = FERMOB_COLORS[text];
  if (normalize(brand) === 'fermob' && fermob) return [fermob];
  const result = unique(text.split(' ').flatMap(word => COLOR_WORDS[word] || []));
  // « Chêne noir » reste noir ; le bois naturel est une finition explicitement nommée.
  if (!result.length && /\b(naturel|natural|chene|oak|hetre|beech|frene|ash|noyer|walnut|bouleau|birch|teck|teak)\b/.test(text)) result.push('naturel');
  return result;
}
const materials = (value: unknown): string[] => Object.entries(MATERIAL_WORDS).filter(([, pattern]) => pattern.test(normalize(value))).map(([key]) => key);
const COLOR_AXIS = /^(couleur|coloris|color|colour|finition|couleur assise|couleur de l assise|revetement)$/;
const MATERIAL_AXIS = /^(matiere|material|essence bois|bois|pietement|structure|assise|revetement|tissu|cuir|finition)$/;

function metaMap(list: readonly (FilterMetafield | null)[] | null | undefined): Record<string, FilterMetafield | undefined> {
  return Object.fromEntries((list || []).flatMap(m => (m ? [[m.namespace + '.' + m.key, m]] : [])));
}
function referenceLabels(field: FilterMetafield | undefined): string[] {
  if (!field) return [];
  if (field.type?.includes('reference')) return (field.references?.nodes || (field.reference ? [field.reference] : [])).map(o => o.fields?.find(f => ['label', 'name'].includes(f.key))?.value || o.handle || '').filter(Boolean);
  try { const value: unknown = JSON.parse(field.value); return Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string' && !v.startsWith('gid:')) : []; } catch { return [field.value].filter(Boolean); }
}
function finiteMeasure(value: unknown): number | null {
  if (typeof value !== 'string' && typeof value !== 'number') return null;
  const text = String(value).replace(',', '.').trim();
  if (!/^\d+(?:\.\d+)?$/.test(text)) return null;
  const n = Number(text); return n > 0 && n <= 500 ? n : null;
}
const MEASURE_LABELS: Record<MeasureKey, string> = { seat_height_cm: '(?:hauteur d[’\x27 ]assise|hauteur assise|assise[^;]*?\\bH)', width_cm: '(?:largeur|\\bL)', depth_cm: '(?:profondeur|\\bP)', height_cm: '(?:hauteur(?! d[’\x27 ]assise)|\\bH)' };
function measure(meta: Record<string, FilterMetafield | undefined>, key: MeasureKey, text: unknown): Measurement | null {
  const direct = finiteMeasure(meta['custom.' + key]?.value);
  if (direct !== null) return { value: direct, source: 'custom.' + key };
  // Reprise déterministe d'une mesure explicitement nommée, jamais d'un triplet sans légende.
  const matches = [...String(text || '').matchAll(new RegExp(MEASURE_LABELS[key] + '\\s*[:=]?\\s*(\\d+(?:[.,]\\d+)?)\\s*(cm|mm)\\b', 'gi'))];
  const numbers = unique(matches.map(match => Number(String(match[1]).replace(',', '.')) / (String(match[2]).toLowerCase() === 'mm' ? 10 : 1)));
  const [n] = numbers;
  if (numbers.length !== 1 || n === undefined) return null;
  return n > 0 && n <= 500 ? { value: n, source: 'custom.dimensions:explicit' } : null;
}

// Mots de recherche d'une finition (recalculés au chargement de l'index commun).
function variantSearchWords(card: Pick<CatalogCard, 'name' | 'brand'>, v: Pick<ProductVariant, 'options' | 'title'>): string[] {
  const labelOptions = (v.options || []).filter(o => o.value && o.value !== 'Default Title');
  return normalize([card.name, card.brand, v.title, ...labelOptions.map(o => o.value)].join(' ')).split(' ');
}
function buildFilterProduct(raw: FilterNode, card: CatalogCard): FilterProduct {
  const meta = metaMap(raw.filterMetafields);
  const value = (key: string): string => meta[key]?.value || '';
  const tags = (raw.tags || []).map(normalize);
  const productMaterial = unique([
    ...referenceLabels(meta['shopify.furniture-fixture-material']).flatMap(materials),
    ...referenceLabels(meta['shopify.material']).flatMap(materials),
    ...materials(value('custom.material') || value('custom.materiaux') || card.material),
    ...tags.flatMap(t => Object.keys(MATERIAL_WORDS).includes(t) || ['aluminium', 'acier', 'hetre', 'chene', 'bouleau', 'frene', 'noyer', 'teck', 'rotin', 'polypropylene'].includes(t) ? materials(t) : []),
  ]);
  const usageText = normalize(value('custom.usage'));
  const usage = unique(['interieur','exterieur'].filter(k => usageText.includes(k) || tags.includes(k)));
  const features: string[] = [];
  const featureText = referenceLabels(meta['shopify.chair-features']).map(normalize);
  const has = (candidates: string[]): boolean => [...tags, ...featureText].some(t => candidates.includes(t));
  const bool = (key: string): boolean | null => value('custom.' + key) === 'true' ? true : value('custom.' + key) === 'false' ? false : null;
  const armrests = bool('has_armrests');
  if (armrests === true || armrests === null && has(['accoudoirs','avec accoudoirs','armrests','with armrests'])) features.push('accoudoirs');
  if (armrests === false || armrests === null && has(['sans accoudoirs','armless','without armrests'])) features.push('sans-accoudoirs');
  if (bool('stackable') ?? has(['empilable','stackable'])) features.push('empilable');
  if (bool('foldable') ?? has(['pliable','pliante','pliant','foldable','folding'])) features.push('pliant');
  const dimensions = value('custom.dimensions');
  const measurements = { seat_height_cm: measure(meta, 'seat_height_cm', dimensions), width_cm: measure(meta, 'width_cm', dimensions), depth_cm: measure(meta, 'depth_cm', dimensions), height_cm: measure(meta, 'height_cm', dimensions) };
  const rawVariants = raw.variants.edges.map(e => e.node);
  const variableMaterials = unique(rawVariants.flatMap(v => (v.selectedOptions || []).filter(o => MATERIAL_AXIS.test(normalize(o.name))).flatMap(o => materials(o.value))));
  const baseMaterials = productMaterial.filter(k => variableMaterials.length < 2 || !variableMaterials.includes(k));
  const variants = card.variants.map((v, i) => {
    const vm = metaMap(rawVariants[i]?.filterMetafields);
    const canonicalColors = referenceLabels(vm['custom.color_family'] || vm['shopify.color-pattern']).flatMap(x => colors(x, card.brand));
    const variantColors = canonicalColors.length ? canonicalColors : (v.options || []).filter(o => COLOR_AXIS.test(normalize(o.name))).flatMap(o => colors(o.value, card.brand));
    const variantMaterials = (v.options || []).filter(o => MATERIAL_AXIS.test(normalize(o.name))).flatMap(o => materials(o.value));
    const canonicalMaterials = referenceLabels(vm['custom.material_family']).flatMap(materials);
    const mats = canonicalMaterials.length ? unique(canonicalMaterials) : unique([...baseMaterials, ...variantMaterials]);
    const finishOptions = (v.options || []).filter(o => COLOR_AXIS.test(normalize(o.name)));
    // Les segments explicitement nommés distinguent le bois visible d'un bois peint.
    // Ce score de présentation ne certifie pas la couleur depuis une photographie.
    const appearance = unique([...variantColors, ...finishOptions.flatMap(o => o.value.split(/\s*[/+]\s*/).flatMap(part => colors(part, card.brand)))]);
    const partialFinish = finishOptions.some(o => /\b(assise|seat|dossier|back|pietement|cadre|frame|sangle|webbing|hpl|lamifi[ée]|laminate)\b/.test(normalize(o.value)))
      || finishOptions.some(o => /assise|revetement/.test(normalize(o.name)));
    const labelOptions = (v.options || []).filter(o => o.value && o.value !== 'Default Title');
    const finishLabel: string = labelOptions.map(o => labelOptions.length > 1 ? `${o.name} : ${o.value}` : o.value).join(' · ') || (v.title === 'Default Title' ? '' : v.title || '');
    const searchWords = variantSearchWords(card, v);
    return { ...v, searchFacts: vm['custom.search_facts']?.value ?? null, finishLabel, appearance, partialFinish, searchWords, color: unique(variantColors).length ? unique(variantColors) : [UNKNOWN], material: mats.length ? mats : [UNKNOWN] };
  });
  return { card, searchFacts: meta['custom.search_facts']?.value ?? null, brand: slug(card.brand), usage: usage.length ? usage : [UNKNOWN], features, measurements, variants };
}

const LIST_KEYS: readonly ListKey[] = ['category','brand','color','material','usage','feature'];
const NUMBER_KEYS: readonly NumberKey[] = ['min','max','seat_min','seat_max'];
const SORTS: readonly Sort[] = ['pop','asc','desc','az','remise'];
const isSort = (value: unknown): value is Sort => SORTS.some(sort => sort === value);
const listParam = (params: URLSearchParams, key: ListKey): string[] => unique(params.getAll(key).flatMap(x=>x.split(',')).filter(x=>/^[a-z0-9-]{1,80}$/.test(x))).slice(0,40);
const numberParam = (params: URLSearchParams, key: NumberKey): number | null => {
  const value = params.get(key)?.trim().replace(',','.');
  return value && /^\d+(?:\.\d{1,2})?$/.test(value) && Number(value) <= (key.startsWith('seat') ? 500 : 1000000) ? Number(value) : null;
};
// Bornes inversées (min > max) : remises dans l'ordre.
const ordered = (low: number | null, high: number | null): [number | null, number | null] => (low !== null && high !== null && low > high ? [high, low] : [low, high]);
function parseFilters(input: FilterInput | null | undefined, { defaultSort = 'pop' }: { defaultSort?: Sort } = {}): FilterState {
  const params = input instanceof URLSearchParams ? input : new URLSearchParams(Object.entries(input || {}).flatMap(([k,v]): [string, string][] => Array.isArray(v) ? v.map(x=>[k,String(x)]) : [[k,String(v)]]));
  const sort = params.get('sort'), tag = params.get('tag') || '';
  // Remise minimale en % (page Promotions : « −20 % et plus ») ; 0 = sans condition.
  const discount = parseInt(params.get('discount') ?? '', 10);
  const [min, max] = ordered(numberParam(params, 'min'), numberParam(params, 'max'));
  const [seat_min, seat_max] = ordered(numberParam(params, 'seat_min'), numberParam(params, 'seat_max'));
  return {
    sort: isSort(sort) ? sort : defaultSort,
    page: Math.min(100000, Math.max(1, parseInt(params.get('page') ?? '',10) || 1)),
    tag: /^[a-z0-9-]+$/.test(tag) ? tag : '',
    stock: params.get('stock') === '1',
    q: (params.get('q') || '').trim().slice(0, 200),
    discount: Number.isInteger(discount) && discount >= 5 && discount <= 95 ? discount : 0,
    category: listParam(params, 'category'), brand: listParam(params, 'brand'), color: listParam(params, 'color'),
    material: listParam(params, 'material'), usage: listParam(params, 'usage'), feature: listParam(params, 'feature'),
    min, max, seat_min, seat_max,
  };
}
function filterParams(state: FilterState, { page = state.page, defaultSort = 'pop' }: { page?: number; defaultSort?: Sort } = {}): URLSearchParams {
  const p = new URLSearchParams();
  for (const k of LIST_KEYS) if(state[k]?.length) p.set(k, state[k].join(','));
  for (const k of NUMBER_KEYS) if(state[k] !== null) p.set(k, String(state[k]));
  if(state.stock) p.set('stock','1');
  if(state.tag) p.set('tag',state.tag);
  if(state.q) p.set('q',state.q);
  if(state.discount) p.set('discount',String(state.discount));
  if(state.sort && state.sort !== defaultSort) p.set('sort',state.sort);
  if(page > 1) p.set('page',String(page));
  return p;
}
// La même recherche est testée sur chaque fiche : la normaliser une seule fois.
let lastQuery: string | null = null, lastWords: string[] = [];
const queryWords = (q: string): string[] => q === lastQuery ? lastWords : (lastQuery = q, lastWords = normalize(q).split(' ').filter(Boolean));
const overlaps = (actual: readonly string[], wanted: readonly string[]): boolean => !wanted?.length || wanted.some(k => actual.includes(k));
function matchingVariants(product: FilterProduct, state: FilterState, omit = ''): FilterVariant[] {
  if (omit !== 'category' && !overlaps(product.category || [],state.category)) return [];
  if (omit !== 'brand' && !overlaps([product.brand],state.brand)) return [];
  if (omit !== 'usage' && !overlaps(product.usage,state.usage)) return [];
  if (omit !== 'feature' && state.feature.some(f=>!product.features.includes(f))) return [];
  if (state.tag && !product.card.tags.includes(state.tag)) return [];
  if (omit !== 'seat' && (state.seat_min !== null || state.seat_max !== null)) {
    const n = product.measurements.seat_height_cm?.value;
    if (n === undefined || (state.seat_min !== null && n < state.seat_min) || (state.seat_max !== null && n > state.seat_max)) return [];
  }
  const words = queryWords(state.q);
  return product.variants.filter(v => Number.isFinite(v.price)
    && words.every((word, i) => v.searchWords.some(actual => actual === word || i === words.length - 1 && /^[a-z]{3,}$/.test(word) && actual.startsWith(word)))
    && (omit === 'color' || overlaps(v.color,state.color))
    && (omit === 'material' || overlaps(v.material,state.material))
    && (omit === 'price' || ((state.min === null || v.price >= state.min) && (state.max === null || v.price <= state.max)))
    && (omit === 'stock' || !state.stock || (v.available && typeof v.qty === 'number' && v.qty > 0))
    && (omit === 'discount' || !state.discount || pctOff(v) >= state.discount));
}
// preferDiscount (page Idées cadeaux) : quand une finition est remisée (prix comparé), la carte la montre, avec son
// prix et son pourcentage — règle des Promotions (DESIGN.md, 22 septembre) ; sinon la couverture Shopify l'emporte.
const discounted = (v: Pick<ProductVariant, 'price' | 'compareAtPrice'>): boolean => v.compareAtPrice !== null && v.compareAtPrice > v.price;
// Remise d'une finition en %, arrondie (prix comparé strictement supérieur au prix) ; 0 sinon.
const pctOff = (v: Pick<ProductVariant, 'price' | 'compareAtPrice'>): number => v.compareAtPrice !== null && v.compareAtPrice > v.price ? Math.round((v.compareAtPrice - v.price) / v.compareAtPrice * 100) : 0;
function representativeVariants(variants: readonly FilterVariant[], state: FilterState, defaultVariantId: string | null = '', { preferDiscount = false } = {}): FilterVariant[] {
  const distance = (v: FilterVariant): number => !state.color.length ? 0 : (v.appearance || v.color).filter(c => c !== UNKNOWN && !state.color.includes(c)).length + Number(Boolean(v.partialFinish));
  // Sans filtre de finition, la carte doit commencer par la variante dont le
  // packshot correspond à la couverture Shopify. mapProduct l'a déjà résolue
  // dans card.variantId ; ne pas la perdre au profit d'un ID arbitrairement
  // plus petit, sinon la photo de survol et la finition principale divergent.
  const preferDefault = !state.color.length && !state.material.length && !state.q;
  return [...variants].sort((a,b) => Number(b.available) - Number(a.available)
    || (preferDiscount ? Number(discounted(b)) - Number(discounted(a)) : 0)
    || (preferDefault ? Number(b.id === defaultVariantId) - Number(a.id === defaultVariantId) : 0)
    || distance(a) - distance(b) || a.price - b.price || a.id.localeCompare(b.id));
}
function variantHoverImage(v: Pick<ProductVariant, 'image'>, card: Pick<CatalogCard, 'image' | 'image2' | 'images' | 'variants'>): string | null {
  const main = imageIdentity(v.image || card.image);
  const variantImages = new Set(card.variants.map(variant => imageIdentity(variant.image)).filter(Boolean));
  // La vue complémentaire appartient au modèle : ne pas montrer le packshot
  // d'une autre finition ni répéter la même photo avec une autre taille CDN.
  const image = [card.image2, ...(card.images || [])].find(url => {
    const identity = imageIdentity(url);
    return identity && identity !== main && !variantImages.has(identity);
  });
  if (!image) return null;
  const url = new URL(image);
  if (url.hostname === 'cdn.shopify.com') { url.searchParams.set('width', '600'); url.searchParams.set('format', 'webp'); }
  return url.href;
}
// Finition présentée par une carte : prix, image, disponibilité.
type PresentedVariant = Pick<ProductVariant, 'id' | 'price' | 'compareAtPrice' | 'available' | 'qty' | 'image'> & { finishLabel: string };
function variantPresentation(v: PresentedVariant, card: Pick<CatalogCard, 'brand' | 'collections' | 'tags' | 'leadTime' | 'giftCard' | 'image' | 'image2' | 'images' | 'variants'>) {
  const stock = v.available && typeof v.qty === 'number' && v.qty > 0;
  // Délai de la marque (lib/lead-time.js), calculé au rendu depuis la carte de l'index (marque, collections,
  // tags, métachamp) — jamais figé dans l'index ; le repère « Livré avant Noël » (lib/christmas.js) en découle.
  const leadTime = leadTimeFor({ vendor: card.brand, collections: card.collections, tags: card.tags, leadTime: card.leadTime });
  return { variantId: v.id, matchedVariantId: v.id, finishLabel: v.finishLabel, price: v.price, priceIsExact: true,
    image: v.image || card.image, image2: variantHoverImage(v, card), compareAt: v.compareAtPrice !== null && v.compareAtPrice > v.price ? v.compareAtPrice : null,
    available: v.available, purchaseDisabled: !v.available, inStock: Boolean(stock),
    // Article en promotion en stock : le panier ne dépasse jamais ce stock (v3/cart.mjs, lineCap).
    cartMax: stock && isPromoTagged(card.tags) ? v.qty : null,
    // Même libellé que les cartes rendues depuis Shopify (mapProduct).
    availabilityLabel: card.giftCard ? GIFT_CARD_LABEL : !v.available ? 'Indisponible' : stock ? 'En stock · livraison ' + IN_STOCK : onOrderLabel(leadTime),
    christmas: card.giftCard ? null : flagsFor(leadTime) };
}
function resultCard(product: FilterProduct, variants: readonly FilterVariant[], state: FilterState, choice: { preferDiscount?: boolean } = {}) {
  const sorted = representativeVariants(variants, state, product.card.variantId, choice), chosen = sorted[0];
  if (!chosen) throw new Error('resultCard : aucune finition pour ' + product.card.handle);
  const prices = variants.map(v=>v.price);
  const min = Math.min(...prices), max = Math.max(...prices);
  const {id,handle,name,brand,badge,giftCard} = product.card;
  // Délai du moment (lib/lead-time.js), pas celui figé dans l'index.
  const lt = leadTimeFor({ vendor: brand, collections: product.card.collections, tags: product.card.tags, leadTime: product.card.leadTime });
  const longDelay = lt.onRequest, leadTimeLabel = lt.label;
  const options: Record<string, Set<string>> = {};
  for(const v of variants) for(const o of v.options || []) (options[o.name] ||= new Set()).add(o.value);
  // Une seule carte par modèle. Les aperçus sont bornés et respectent tous les filtres.
  const choices = sorted.filter((v,i,all) => all.findIndex(other => other.finishLabel === v.finishLabel && other.image === v.image) === i);
  return { id,handle,name,brand,badge,longDelay,leadTimeLabel,giftCard: Boolean(giftCard), ...variantPresentation(chosen, product.card),
    priceMin: min, priceMax: max,
    finishChoices: choices.slice(0,4).map(v => variantPresentation(v, product.card)), finishCount: choices.length,
    variantCount: variants.length, variantOptions: Object.entries(options).map(([name,values])=>({name,count:values.size})),
  };
}
// categories : [{value,label}] dans l'ordre du menu, pour les familles et le catalogue.
export interface Facet {
  value: string;
  label: string;
  count: number;
}
export type Facets = Record<ListKey, Facet[]> & { price: { min: number; max: number }; stock: number; seat: { known: number; total: number } };
interface CatalogOptions {
  categories?: readonly { value: string; label: string }[];
  preferDiscount?: boolean;
  defaultSort?: Sort;
}
// Fiche retenue et ses finitions, avec le prix et la remise affichés (calculés à la demande pour le tri).
interface Match {
  p: FilterProduct;
  vs: FilterVariant[];
  price?: number;
  off?: number;
}
const representativeOf = (m: Match, state: FilterState, preferDiscount: boolean): FilterVariant => {
  const [first] = representativeVariants(m.vs, state, m.p.card.variantId, { preferDiscount });
  if (!first) throw new Error('filterCatalog : fiche sans finition retenue');
  return first;
};
function filterCatalog(products: readonly FilterProduct[], input: FilterInput | null | undefined, pageSize = 60, { categories = [], preferDiscount = false, defaultSort = 'pop' }: CatalogOptions = {}) {
  const state = parseFilters(input, { defaultSort });
  const listFacets: Partial<Record<ListKey, Facet[]>> = {};
  const categoryOrder = new Map(categories.map((c,i)=>[c.value,i]));
  const labels: Record<ListKey, Record<string, string>> = { category: Object.fromEntries(categories.map(c=>[c.value,c.label])), brand: Object.fromEntries(products.map(p=>[p.brand,p.card.brand])), color: COLORS, material: MATERIALS, usage: USAGES, feature: FEATURES };
  for(const key of LIST_KEYS) {
    const counts = new Map();
    for(const p of products) {
      const variants = matchingVariants(p,state,key); if(!variants.length) continue;
      const values = key === 'category' ? (p.category || []).filter(v=>categoryOrder.has(v)) : key === 'brand' ? (isOwnVendor(p.card.brand) ? [] : [p.brand]) : key === 'usage' ? p.usage : key === 'feature' ? p.features : unique(variants.flatMap(v=>v[key]));
      for(const v of values) counts.set(v,(counts.get(v)||0)+1);
    }
    if(key === 'feature') for(const value of counts.keys()) counts.set(value,products.filter(p=>matchingVariants(p,{...state,feature:unique([...state.feature,value])}).length).length);
    // Une valeur active reste retirable même quand elle donne zéro résultat.
    for(const v of state[key]) if(!counts.has(v)) counts.set(v,0);
    listFacets[key] = [...counts].map(([value,count])=>({value,label:labels[key][value] || value,count})).sort(key === 'category'
      ? (a,b)=>(categoryOrder.get(a.value) ?? 1e9)-(categoryOrder.get(b.value) ?? 1e9)
      : (a,b)=>Number(a.value===UNKNOWN)-Number(b.value===UNKNOWN)||a.label.localeCompare(b.label,'fr'));
  }
  const prices = products.flatMap(p=>matchingVariants(p,state,'price').map(v=>v.price));
  const seats = products.filter(p=>p.measurements.seat_height_cm);
  const facets: Facets = {
    category: listFacets.category || [], brand: listFacets.brand || [], color: listFacets.color || [],
    material: listFacets.material || [], usage: listFacets.usage || [], feature: listFacets.feature || [],
    price: prices.length ? {min:Math.min(...prices),max:Math.max(...prices)} : {min:0,max:0},
    stock: products.filter(p=>matchingVariants(p,{...state,stock:true}).length).length,
    seat: {known:seats.length,total:products.length},
  };
  // Les cartes complètes ne sont construites que pour la page affichée (catalogue : 4 000 fiches).
  const all = products.flatMap((p): Match[] =>{const vs=matchingVariants(p,state);return vs.length ? [{p,vs}] : [];});
  // Même variante que la carte affichée (resultCard), donc même prix.
  const shownPrice = (m: Match): number => m.price ??= representativeOf(m,state,preferDiscount).price;
  if(state.sort === 'asc') all.sort((a,b)=>shownPrice(a)-shownPrice(b));
  if(state.sort === 'desc') all.sort((a,b)=>shownPrice(b)-shownPrice(a));
  if(state.sort === 'az') all.sort((a,b)=>a.p.card.name.localeCompare(b.p.card.name,'fr'));
  // « Plus forte remise » (page Promotions) : la remise de la finition AFFICHÉE sur la carte (même choix que resultCard,
  // qui préfère une finition disponible), pas celle d'une finition épuisée ; à remise égale, l'ordre de la liste.
  const shownOff = (m: Match): number => m.off ??= pctOff(representativeOf(m,state,preferDiscount));
  if(state.sort === 'remise') all.sort((a,b)=>shownOff(b)-shownOff(a));
  const total = all.length, totalPages = Math.max(1,Math.ceil(total/pageSize));
  state.page = Math.min(state.page,totalPages);
  const items = all.slice((state.page-1)*pageSize,state.page*pageSize).map(m=>resultCard(m.p,m.vs,state,{preferDiscount}));
  return {items,total,totalPages,pageSize,state,facets};
}

export { buildFilterProduct, variantSearchWords, filterCatalog, parseFilters, filterParams, pctOff, resultCard, variantPresentation, colors, materials, measure, normalize, slug };
