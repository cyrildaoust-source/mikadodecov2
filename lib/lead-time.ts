// Délais de livraison des articles sur commande — Mikado Deco (ADR 0015)
// ----------------------------------------------------------------------
// Un seul endroit décide du délai annoncé d'une fiche hors stock, à partir de données que
// chaque fiche porte déjà (marque, collections, tags, métachamp) et d'une table de règles
// par marque et famille (data/lead-times.json). Aucune saisie fiche par fiche.
//
// La table donne le délai de la MARQUE vers Mikado (article en stock chez elle) ; le site ajoute
// la marge Mikado et affiche le résultat en jours ouvrés quand c'est court, en semaines sinon.
//
// Résolution, du plus précis au plus général :
//   1. métachamp custom.lead_time de la fiche (exception par fiche : délai de la MARQUE vers Mikado en texte libre,
//      « 6-10 semaines », « 10 jours ouvrés » ; la marque livre jusqu'à la boutique → le site ajoute 2–3 jours ouvrés de réception
//      et d'envoi (margin.metafieldDays) ; « sur demande » affiché tel quel)
//   2. tag delai-long → « délai sur demande »
//   3. marque + sous-catégorie (handle de collection)   ex. Vitra + canapes
//   4. marque + famille                                  ex. Vitra + sieges
//   5. marque                                            ex. Vitra
//   6. défaut de la table
// Le stock Mikado (« 2–3 jours ») se décide ailleurs, au panier, sur le stock réel de la variante.
import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR } from './paths.ts';
import { errorMessage, isRecord } from './guards.ts';

export type Range = [number, number];
export type LeadUnit = 'jours' | 'jours ouvrés' | 'semaines';
// Délai résolu d'une fiche : sur demande, ou une plage dans une unité.
export type LeadTime =
  | { onRequest: true; label: string; source: string }
  | { onRequest: false; range: Range; unit: LeadUnit; label: string; source: string };
type Span = { range: Range; unit: LeadUnit };
// Règle de la table : { days: [a,b] } ou { weeks: [a,b] } (weeks: true pour le défaut, compté en semaines).
type Rule = Record<string, unknown>;
interface Rules {
  margin: Range;
  marginWeeks: Range;
  metafieldMargin: Range;
  maxBusinessDays: number;
  default: Range;
  brands: Record<string, Rule>;
  holiday: { days: Range; startsAt: number; endsAt: number } | null;
}

const SCHEMA = 'mikado.lead-times@1';
const ON_REQUEST = 'délai sur demande';
// Promesse pour un article EN STOCK Mikado (décision de Cyril, 12 oct. 2026) : préparation + poste.
// Le front (v3/product-card.mjs, v3/pdp-view.mjs) porte le même texte en dur, faute de pouvoir importer ce module.
const IN_STOCK_RANGE: Range = [2, 3];
const IN_STOCK = IN_STOCK_RANGE[0] + '–' + IN_STOCK_RANGE[1] + ' jours';
const DASH = '–';
const BUSINESS_DAYS_PER_WEEK = 5;
const WEEKS_PER_MONTH = 365.25 / 12 / 7;

const validRange = (r: unknown): Range | null => {
  if (!Array.isArray(r) || r.length !== 2) return null;
  const a = Number(r[0]), b = Number(r[1]);
  return Number.isInteger(a) && Number.isInteger(b) && a >= 0 && b >= a ? [a, b] : null;
};
// Une règle de la table : { days: [a,b] } ou { weeks: [a,b] } → délai fournisseur en jours ouvrés.
const supplierDays = (rule: unknown): Range | null => {
  if (!isRecord(rule)) return null;
  const d = validRange(rule.days), w = validRange(rule.weeks);
  if (d) return d;
  if (w) return [w[0] * BUSINESS_DAYS_PER_WEEK, w[1] * BUSINESS_DAYS_PER_WEEK];
  return null;
};

// Horloge : MIKADO_CLOCK (tests, Preview) sinon maintenant. Copie de christmas.now() : christmas.js importe ce module.
function clock(): number {
  const c = process.env.MIKADO_CLOCK;
  if (c) { const t = Date.parse(c); if (Number.isFinite(t)) return t; }
  return Date.now();
}

const field = (value: unknown, key: string): unknown => (isRecord(value) ? value[key] : undefined);
const rulesOf = (value: unknown): Record<string, Rule> =>
  Object.fromEntries(Object.entries(isRecord(value) ? value : {}).filter((entry): entry is [string, Rule] => isRecord(entry[1])));

let RULES: Rules = { margin: [3, 4], marginWeeks: [1, 1], metafieldMargin: [2, 3], maxBusinessDays: 15, default: [10, 15], brands: {}, holiday: null };
try {
  const raw: unknown = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'lead-times.json'), 'utf8'));
  if (!isRecord(raw) || raw.schema !== SCHEMA) throw new Error(`schéma ${String(field(raw, 'schema') || 'absent')} (attendu ${SCHEMA})`);
  const maxBusinessDays = field(raw.display, 'maxBusinessDays');
  const holidayDays = validRange(field(raw.holidayExtra, 'days'));
  RULES = {
    margin: validRange(field(raw.margin, 'days')) || [3, 4],
    marginWeeks: validRange(field(raw.margin, 'weeks')) || [1, 1],
    metafieldMargin: validRange(field(raw.margin, 'metafieldDays')) || [2, 3],   // réception + envoi, le délai de la marque allant jusqu'à la boutique
    maxBusinessDays: typeof maxBusinessDays === 'number' && Number.isInteger(maxBusinessDays) ? maxBusinessDays : 15,
    default: supplierDays(raw.default) || [10, 15],
    brands: rulesOf(raw.brands),
    // Allongement des fêtes (fermetures d'usines) : jours ouvrés ajoutés au délai fournisseur, sur une période seulement.
    holiday: field(raw.holidayExtra, 'enabled') === true && holidayDays
      ? { days: holidayDays, startsAt: Date.parse(String(field(raw.holidayExtra, 'startsAt'))), endsAt: Date.parse(String(field(raw.holidayExtra, 'endsAt'))) }
      : null,
  };
} catch (e) { console.warn('[lead-time] table ignorée :', errorMessage(e)); }

// Jours ouvrés ajoutés pendant les fêtes à l'instant `at`, sinon [0, 0].
function holidayExtra(at = clock(), h = RULES.holiday): Range {
  return h && at >= h.startsAt && at < h.endsAt ? h.days : [0, 0];
}
const extend = (supplier: Range, at: number): Range => { const x = holidayExtra(at); return [supplier[0] + x[0], supplier[1] + x[1]]; };

// Délai client à partir du délai fournisseur (jours ouvrés) : marge Mikado, puis affichage.
// Court → « 5–7 jours ouvrés » ; long → semaines (jours ouvrés / 5, arrondis vers le haut).
function customer(supplier: Range, rule: Rule): Span {
  const weekly = !rule.days && rule.weeks;
  const [m0, m1]: Range = weekly ? [RULES.marginWeeks[0] * BUSINESS_DAYS_PER_WEEK, RULES.marginWeeks[1] * BUSINESS_DAYS_PER_WEEK] : RULES.margin;
  const days: Range = [supplier[0] + m0, supplier[1] + m1];
  if (days[1] <= RULES.maxBusinessDays) return { range: days, unit: 'jours ouvrés' };
  return { range: [Math.ceil(days[0] / BUSINESS_DAYS_PER_WEEK), Math.ceil(days[1] / BUSINESS_DAYS_PER_WEEK)], unit: 'semaines' };
}

// Libellé lisible : [5, 7] jours ouvrés → « 5–7 jours ouvrés », [6, 6] semaines → « 6 semaines ».
function label(range: Range, unit: LeadUnit = 'semaines'): string {
  const [a, b] = range;
  const n = a === b ? String(a) : `${a}${DASH}${b}`;
  const one = a === b && a === 1;
  if (unit === 'jours') return `${n} ${one ? 'jour' : 'jours'}`;
  if (unit === 'jours ouvrés') return `${n} ${one ? 'jour ouvré' : 'jours ouvrés'}`;
  return `${n} ${one ? 'semaine' : 'semaines'}`;
}

// Texte libre d'un métachamp → plage (délai de la marque vers Mikado) ; « sur demande » → demande ; sinon null.
function parse(text: unknown): { onRequest: true } | (Span & { onRequest?: undefined }) | null {
  const t = String(text || '').trim().toLowerCase();
  if (!t) return null;
  if (/demande|nous consulter|sur devis/.test(t)) return { onRequest: true };
  const m = t.match(/(\d+)\s*(?:[-–à]\s*(\d+))?\s*(semaine|jour|mois)/);
  if (!m) return null;
  let a = Number(m[1]), b = Number(m[2] || m[1]);
  // Un mois = 365,25 / 12 jours (4,35 semaines) : borne basse arrondie vers le bas, borne haute vers le haut. « × 4 »
  // raccourcissait le délai de la marque (« 2 à 3 mois » → 13 semaines affichées, moins que 3 mois ; verification/panier).
  if (m[3] === 'mois') { a = Math.floor(a * WEEKS_PER_MONTH); b = Math.ceil(b * WEEKS_PER_MONTH); }
  const unit: LeadUnit = m[3] === 'jour' ? (/ouvr/.test(t) ? 'jours ouvrés' : 'jours') : 'semaines';
  return a <= b ? { range: [a, b], unit } : null;
}

const norm = (s: unknown): string => String(s || '').trim().toLowerCase();
const result = (c: Span, source: string): LeadTime => ({ onRequest: false, range: c.range, unit: c.unit, label: label(c.range, c.unit), source });

// Délai d'une fiche sur commande. `collections` = handles des collections de la fiche.
export interface LeadTimeInput {
  vendor?: string | null;
  collections?: string[];
  tags?: string[] | null;
  leadTime?: unknown;
  at?: number;
}
function leadTimeFor({ vendor, collections = [], tags = [], leadTime = '', at = clock() }: LeadTimeInput = {}): LeadTime {
  const exception = parse(leadTime);
  if (exception?.onRequest) return { onRequest: true, label: ON_REQUEST, source: 'metafield' };
  if (exception) {
    // Délai de la marque jusqu'à la boutique (décision de Cyril du 14 oct. 2026) + 2–3 jours ouvrés de réception et d'envoi.
    // Jours calendaires → jours ouvrés (5/7, arrondis vers le haut). En semaines, la plage reste en semaines : borne basse
    // arrondie vers le bas, borne haute vers le haut (« 6-10 semaines » → 6–11), jamais moins que la marque.
    const weekly = exception.unit === 'semaines';
    const toBusiness = (d: number): number => (exception.unit === 'jours' ? Math.ceil(d * BUSINESS_DAYS_PER_WEEK / 7) : d);
    const [low, high] = exception.range;
    const supplier = extend(weekly ? [low * BUSINESS_DAYS_PER_WEEK, high * BUSINESS_DAYS_PER_WEEK] : [toBusiness(low), toBusiness(high)], at);
    const days: Range = [supplier[0] + RULES.metafieldMargin[0], supplier[1] + RULES.metafieldMargin[1]];
    if (weekly) return result({ range: [Math.floor(days[0] / BUSINESS_DAYS_PER_WEEK), Math.ceil(days[1] / BUSINESS_DAYS_PER_WEEK)], unit: 'semaines' }, 'metafield');
    if (days[1] <= RULES.maxBusinessDays) return result({ range: days, unit: 'jours ouvrés' }, 'metafield');
    return result({ range: [Math.ceil(days[0] / BUSINESS_DAYS_PER_WEEK), Math.ceil(days[1] / BUSINESS_DAYS_PER_WEEK)], unit: 'semaines' }, 'metafield');
  }
  if ((tags || []).some((t) => /^delai[-_ ]?long$/i.test(t))) return { onRequest: true, label: ON_REQUEST, source: 'tag' };
  const brandKey = Object.keys(RULES.brands).find((k) => norm(k) === norm(vendor));
  const brand = brandKey ? RULES.brands[brandKey] : null;
  if (brand) {
    for (const handle of collections) {            // sous-catégorie ou famille, dans l'ordre des collections de la fiche
      const rule = brand[handle];
      const s = supplierDays(rule);
      if (s && isRecord(rule)) return result(customer(extend(s, at), rule), 'brand+' + handle);
    }
    const s = supplierDays(brand);
    if (s) return result(customer(extend(s, at), brand), 'brand');
  }
  return result(customer(extend(RULES.default, at), { weeks: true }), 'default');
}

// Le plus long de plusieurs délais (envoi groupé) : une demande l'emporte, sinon la borne haute en jours.
const days = (lt: Extract<LeadTime, { onRequest: false }>): number => (lt.unit === 'semaines' ? lt.range[1] * 7 : lt.range[1] * (lt.unit === 'jours ouvrés' ? 7 / 5 : 1));
function longest(list: readonly (LeadTime | null | undefined)[]): LeadTime | null {
  const items = list.filter((lt): lt is LeadTime => Boolean(lt));
  const request = items.find((lt) => lt.onRequest);
  if (request) return request;
  let top: Extract<LeadTime, { onRequest: false }> | null = null;
  for (const lt of items) if (!lt.onRequest && (!top || days(lt) > days(top))) top = lt;
  return top;
}

// Retrait en boutique (demande de Cyril du 17 oct. 2026). Le point de retrait Shopify annonce « prêt sous 24 h » pour tout
// le magasin ; le site, lui, suit le stock : en stock → prêt sous 24 h ; à commander → le MÊME délai que la livraison
// (« c'est littéralement le même temps », Cyril) ; délai sur demande → confirmé après commande. Jamais « 24 h » sans stock.
// `leadTime` = le délai résolu par leadTimeFor (règles ou métachamp, avec la marge).
const PICKUP_READY = 'Retrait en boutique : prêt sous 24 h';
const PICKUP_TBC = 'Retrait en boutique : délai confirmé après commande';
export interface Pickup {
  status: 'ready' | 'tbc' | 'delay';
  confirmed: boolean;
  days: number | null;
  label: string;
}
function pickupFor({ inStock = false, leadTime = null }: { inStock?: boolean; leadTime?: LeadTime | null } = {}): Pickup {
  if (inStock) return { status: 'ready', confirmed: true, days: 1, label: PICKUP_READY };
  if (!leadTime || leadTime.onRequest) return { status: 'tbc', confirmed: false, days: null, label: PICKUP_TBC };
  return { status: 'delay', confirmed: true, days: days(leadTime), label: 'Retrait en boutique : ' + leadTime.label };
}
// Retrait d'une commande : l'article le plus long ; un délai à confirmer l'emporte.
function longestPickup(list: readonly (Pickup | null | undefined)[]): Pickup | null {
  const items = list.filter((p): p is Pickup => Boolean(p));
  const [first, ...rest] = items;
  if (!first) return null;
  return items.find((p) => !p.confirmed) || rest.reduce((a, b) => ((b.days ?? 0) > (a.days ?? 0) ? b : a), first);
}

const defaultLabel = (): string => leadTimeFor({}).label;
// Libellé de carte d'un article hors stock : « Livraison 5–7 jours ouvrés » ou « Sur commande · délai sur demande ».
const onOrderLabel = (lt: LeadTime): string => (lt.onRequest ? 'Sur commande · ' + ON_REQUEST : 'Livraison ' + lt.label);
export { IN_STOCK, IN_STOCK_RANGE, ON_REQUEST, PICKUP_READY, PICKUP_TBC, SCHEMA, defaultLabel, holidayExtra, label, leadTimeFor, longest, longestPickup, onOrderLabel, parse, pickupFor };
