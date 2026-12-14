// Black Month 2026 — Mikado Deco (demande de Cyril du 9 novembre 2026)
// ---------------------------------------------------------------------
// Un seul endroit décide de l'opération : la fenêtre d'affichage (bloc `blackMonth` de data/campaigns.json,
// extinction automatique le 29 novembre au matin), le compte à rebours et les pièces réellement remisées.
//
// Les pièces ne sont jamais listées en dur : la remise automatique de Shopify (instance promotions) porte la
// liste des variantes, qui change pendant l'opération. Le site interroge Shopify (aperçu de panier) pour chaque
// variante EN STOCK de la collection de l'offre et ne retient que celles où la remise « Black Month » s'applique.
//
// Règles d'affichage du prix (instance promotions, 9 novembre 2026) :
// - prix remisé = prix normal actuel de Shopify − 20 %, arrondi au centime comme le panier ;
// - variante à moins de 200 € : jamais de prix remisé seul (faux au panier pour un achat isolé), seulement
//   « −20 % dès 200 € de mobilier » ;
// - pas de prix barré tiré d'un historique : le prix barré est le prix normal actuel.
import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR } from './paths.ts';
import { now } from './christmas.ts';
import { isRecord } from './guards.ts';
import type { CatalogIndex } from './catalog-index.ts';
import type { FilterProduct, FilterVariant } from './catalog-filters.ts';

const DAY = 86_400_000;
const BRUSSELS = 'Europe/Brussels';
const campaigns: unknown = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'campaigns.json'), 'utf8'));
const raw = isRecord(campaigns) && isRecord(campaigns.blackMonth) ? campaigns.blackMonth : {};
const rawCode = isRecord(raw.code) ? raw.code : {};
const text = (value: unknown): string => (typeof value === 'string' ? value : '');
const config = {
  enabled: raw.enabled === true,
  startsAt: Date.parse(text(raw.startsAt)),
  endsAt: Date.parse(text(raw.endsAt)),
  lastDay: text(raw.lastDay),
  collection: text(raw.collection),
  discountTitle: String(raw.discountTitle || 'Black Month'),
  percent: Number(raw.percent) || 20,
  minimum: Number(raw.minimum) || 200,
  // Code de caisse (BLACK10 depuis le 20 novembre) : annoncé dans la barre seulement à partir de sa date.
  code: rawCode.name ? { name: String(rawCode.name), percent: Number(rawCode.percent) || 10, minimum: Number(rawCode.minimum) || 200, startsAt: Date.parse(text(rawCode.startsAt)) } : null,
  heroImage: text(raw.heroImage),
  heroImageAlt: text(raw.heroImageAlt),
  // Page de l'offre : une autre photo que l'accueil (Cyril, 12 novembre 2026).
  pageImage: text(raw.pageImage) || text(raw.heroImage),
  pageImageAlt: text(raw.pageImageAlt) || text(raw.heroImageAlt),
  pageImagePosition: text(raw.pageImagePosition),
};
const PAGE = '/collections/' + config.collection;
// Date de fin affichée partout (barre, bandeau, conditions, page) : tirée de `lastDay`, jamais écrite à la main.
const MONTHS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
const [, lastMonth, lastDate] = String(config.lastDay || '').split('-').map(Number);
const lastDayShort = lastMonth ? `${String(lastDate).padStart(2, '0')}/${String(lastMonth).padStart(2, '0')}` : '';
const lastDayLong = lastMonth ? `${lastDate} ${MONTHS[lastMonth - 1] ?? ''}` : '';

// Opération terminée : la page de l'offre redirige vers Promotions (audit SEO du 10 novembre 2026 :
// pas de page périmée dans l'index).
function ended(at = now()): boolean {
  return Number.isFinite(config.endsAt) && at >= config.endsAt;
}
function active(at = now()): boolean {
  return config.enabled && Number.isFinite(config.startsAt) && Number.isFinite(config.endsAt) && at >= config.startsAt && at < config.endsAt;
}
// Jours restants, dernier jour compris (à Bruxelles) : 1 le dernier jour (`lastDay`).
const brusselsDay = (t: number): string => new Intl.DateTimeFormat('en-CA', { timeZone: BRUSSELS }).format(new Date(t));
function daysLeft(at = now()): number {
  const today = Date.parse(brusselsDay(at) + 'T00:00:00Z'), last = Date.parse(config.lastDay + 'T00:00:00Z');
  return Math.max(0, Math.round((last - today) / DAY) + 1);
}
function countdown(at = now()): string {
  const n = daysLeft(at);
  return n <= 1 ? 'Dernier jour' : `Plus que ${n} jours`;
}
const isOffer = (title: unknown): boolean => typeof title === 'string' && title.toLowerCase().includes(config.discountTitle.toLowerCase());
const cents = (n: number): number => Math.round(n * 100) / 100;
// Prix d'une variante remisée : remisé et économie seulement à partir du minimum.
export interface OfferPrice {
  price: number;
  sale: number | null;
  saving: number | null;
}
function offerPrice(price: number): OfferPrice {
  if (!Number.isFinite(price) || price < config.minimum) return { price, sale: null, saving: null };
  const sale = cents(price * (1 - config.percent / 100));
  return { price, sale, saving: cents(price - sale) };
}

// Pièces de l'offre, de la plus chère à la moins chère : la variante remisée la plus chère de chaque fiche.
// products : fiches de l'index commun ({ card, variants }) ; eligible : identifiants de variantes remisées.
export type OfferPiece = { product: FilterProduct; variant: FilterVariant } & OfferPrice;
function offerPieces(products: readonly FilterProduct[], eligible: ReadonlySet<string>): OfferPiece[] {
  return products.flatMap((product): OfferPiece[] => {
    const [first, ...rest] = product.variants.filter(v => eligible.has(v.id));
    if (!first) return [];
    const variant = rest.reduce((a, b) => (b.price > a.price ? b : a), first);
    return [{ product, variant, ...offerPrice(variant.price) }];
  }).sort((a, b) => b.price - a.price);
}

// Variantes à interroger : en stock, disponibles, avec un prix.
const candidates = (products: readonly FilterProduct[]): FilterVariant[] => products.flatMap(p => p.variants.filter(v => v.available && typeof v.qty === 'number' && v.qty > 0 && Number.isFinite(v.price)));

// Lecture complète (Shopify) : membres de la collection, fiches de l'index, puis sonde de chaque variante en stock.
// Bornée à 3 aperçus de panier en vol (alerte « Throttled » du 12 octobre 2026). Le résultat est gardé 15 min.
export interface Offer {
  pieces: OfferPiece[];
  eligible: Set<string>;
  productIds: string[];
}
interface OfferSources {
  collectionIds: (handle: string) => Promise<string[]>;
  getIndex: () => Promise<CatalogIndex>;
  probe: (variantId: string) => Promise<unknown>;
}
async function readOffer({ collectionIds, getIndex, probe }: OfferSources): Promise<Offer> {
  const [ids, index] = await Promise.all([collectionIds(config.collection), getIndex()]);
  const byId = new Map(index.products.map(p => [p.card.id, p]));
  const products = ids.flatMap(id => byId.get(id) ?? []);
  const queue = candidates(products), eligible = new Set<string>();
  let i = 0;
  const worker = async () => { for (let v = queue[i++]; v; v = queue[i++]) { if (isOffer(await probe(v.id))) eligible.add(v.id); } };
  await Promise.all(Array.from({ length: Math.min(3, queue.length) }, worker));
  return { pieces: offerPieces(products, eligible), eligible, productIds: products.map(p => p.card.id) };
}
// Même résultat à partir d'une lecture précalculée (identifiants des fiches et des variantes remisées) et de l'index.
export interface StoredOffer {
  productIds?: string[];
  eligible?: string[];
}
function offerFromStored(doc: StoredOffer, index: Pick<CatalogIndex, 'products'>): Offer {
  const byId = new Map(index.products.map(p => [p.card.id, p]));
  const products = (doc.productIds || []).flatMap(id => byId.get(id) ?? []);
  const eligible = new Set(doc.eligible || []);
  return { pieces: offerPieces(products, eligible), eligible, productIds: products.map(p => p.card.id) };
}

function codeActive(at = now()): boolean {
  return config.code !== null && active(at) && (!Number.isFinite(config.code.startsAt) || at >= config.code.startsAt);
}

export { PAGE, active, lastDayLong, lastDayShort, codeActive, ended, config, countdown, daysLeft, isOffer, offerFromStored, offerPieces, offerPrice, readOffer };
