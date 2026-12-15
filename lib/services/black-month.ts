// Pièces du Black Month (lib/black-month.js), gardées 15 minutes par instance. Lecture rapide : le cron du catalogue
// (toutes les 10 min) les précalcule dans Blob ; sans lecture récente, interrogation directe de Shopify. Sans réponse,
// la page garde son bandeau : l'opération ne bloque jamais le site.
import { bucket, del } from '../cache.ts';
import { active, offerFromStored, readOffer, type Offer, type OfferPiece } from '../black-month.ts';
import { errorMessage, isRecord } from '../guards.ts';
import type { PieceView } from '../render/black-month.ts';
import { fetchPromoForVariant, getCollectionProducts } from './catalog.ts';
import * as store from './catalog-index-store.ts';
import { getCatalogIndex } from './catalog-scope.ts';

const OFFER_TTL = 15 * 60_000;
const STORED_MAX_AGE = 30 * 60_000;
const BLOB_NAME = 'black-month.json';
const index = () => getCatalogIndex();

// Accueil : nombre de pièces et les plus grandes (complètes, ou allégées depuis Blob).
type BlackMonthHome = { count: number; pieces: PieceView[] };
// Lecture précalculée écrite par storeBlackMonth.
type StoredDoc = { builtAt: number; productIds?: string[]; eligible?: string[]; count?: number; top?: PieceView[] };
const homeCache = bucket<BlackMonthHome>('black-month:home');
const offerCache = bucket<Offer | null>('black-month:offer');
const isStringList = (value: unknown): value is string[] => Array.isArray(value) && value.every(item => typeof item === 'string');
const isNumberOrNull = (value: unknown): value is number | null => value === null || typeof value === 'number';
function isPieceView(value: unknown): value is PieceView {
  if (!isRecord(value) || !isRecord(value.product) || !isRecord(value.variant)) return false;
  const card = value.product.card;
  return isRecord(card) && ['handle', 'name', 'brand', 'image'].every(field => typeof card[field] === 'string')
    && typeof value.variant.id === 'string' && (value.variant.image == null || typeof value.variant.image === 'string')
    && typeof value.price === 'number' && isNumberOrNull(value.sale) && isNumberOrNull(value.saving);
}
function storedDoc(value: unknown): StoredDoc | null {
  if (!isRecord(value) || typeof value.builtAt !== 'number') return null;
  const { productIds, eligible, count, top } = value;
  return {
    builtAt: value.builtAt,
    ...(isStringList(productIds) ? { productIds } : {}),
    ...(isStringList(eligible) ? { eligible } : {}),
    ...(typeof count === 'number' ? { count } : {}),
    ...(Array.isArray(top) && top.every(isPieceView) ? { top } : {}),
  };
}

const readLive = () => readOffer({
  collectionIds: async handle => (await getCollectionProducts(handle, 100))?.items.map(p => p.id) || [],
  getIndex: index,
  probe: fetchPromoForVariant,
});
async function readStored(): Promise<Offer | null> {
  if (!store.blobConfigured()) return null;
  const doc = storedDoc(await store.readJson(BLOB_NAME).catch(error => { console.warn('[black-month] Blob', errorMessage(error)); return null; }));
  if (!doc || !(Date.now() - doc.builtAt < STORED_MAX_AGE)) return null;
  return offerFromStored(doc, await index());
}
// Pièce réduite aux champs du bandeau « Les grandes pièces » (lib/render/black-month.js, pieceHTML).
const light = ({ product, variant, price, sale, saving }: OfferPiece): PieceView & { product: { card: { id: string } } } => ({
  product: { card: { id: product.card.id, handle: product.card.handle, name: product.card.name, brand: product.card.brand, image: product.card.image } },
  variant: { id: variant.id, image: variant.image }, price, sale, saving,
});
// Accueil : nombre de pièces et 8 plus grandes, lus dans Blob en une fraction de seconde (sans l'index du catalogue,
// pas encore chargé au démarrage d'une instance) ; sinon tirés de la lecture complète.
function getBlackMonthHome(): Promise<BlackMonthHome | null> {
  if (!active()) return Promise.resolve(null);
  return homeCache.cached('', async () => {
    const doc = store.blobConfigured() ? storedDoc(await store.readJson(BLOB_NAME).catch(() => null)) : null;
    if (doc && Date.now() - doc.builtAt < STORED_MAX_AGE && doc.top) return { count: doc.count ?? doc.top.length, pieces: doc.top };
    const offer = await getBlackMonth();
    if (!offer) throw new Error('pièces indisponibles');   // rien gardé en cache : réessayé à la visite suivante
    return { count: offer.pieces.length, pieces: offer.pieces.slice(0, 8) };
  }, 5 * 60_000);
}
function getBlackMonth(): Promise<Offer | null> {
  if (!active()) return Promise.resolve(null);
  return offerCache.cached('', async () => (await readStored()) || readLive(), OFFER_TTL);
}
// Appelé par le cron du catalogue, après la construction de l'index.
async function storeBlackMonth(): Promise<number | null> {
  if (!active() || !store.blobConfigured()) return null;
  const offer = await readLive();
  // `top` : de quoi afficher « Les grandes pièces » sur l'accueil sans attendre l'index (démarrage à froid).
  await store.writeJson(BLOB_NAME, { builtAt: Date.now(), productIds: offer.productIds, eligible: [...offer.eligible], count: offer.pieces.length, top: offer.pieces.slice(0, 8).map(light) });
  del('black-month:offer'); del('black-month:home');
  return offer.pieces.length;
}
export { getBlackMonth, getBlackMonthHome, homeCache as blackMonthHomeCache, storeBlackMonth };
