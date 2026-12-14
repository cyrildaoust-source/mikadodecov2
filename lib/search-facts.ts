// Contrat partagé avec la préparation des données : aucune capacité déduite d'une cote.
import fermobTables from '../data/catalog-enrichment/fermob-tables.json' with { type: 'json' };
import artekTables from '../data/catalog-enrichment/artek-tables.json' with { type: 'json' };
import { isRecord } from './guards.ts';

const AXES = ['length','width','depth','height','diameter'] as const;
const STATES = ['verified','unknown','conflict','not_applicable'] as const;
type Axis = (typeof AXES)[number];
type Dimensions = Partial<Record<Axis, number>>;
// Capacité : vérifiée avec un maximum, ou un autre état sans maximum.
type Capacity = { status: 'verified'; max: number } | { status: Exclude<(typeof STATES)[number], 'verified'> };
export interface Configuration {
  id: string;
  label: string;
  dimensions: Dimensions;
  capacity: Capacity;
}
export type SearchFacts = { version: 1; configurations: Configuration[]; invalid?: true };
const only = (value: Record<string, unknown>, keys: readonly string[]): boolean => Object.keys(value).every(k => keys.includes(k));
const isDimensions = (value: unknown): value is Dimensions => isRecord(value) && only(value, AXES)
  && Object.values(value).every(n => typeof n === 'number' && Number.isFinite(n) && n > 0 && n <= 2000);
function capacityOf(value: unknown): Capacity | null {
  if (!isRecord(value) || !only(value,['status','max'])) return null;
  const { status, max } = value;
  if (status === 'verified') return typeof max === 'number' && Number.isInteger(max) && max >= 1 && max <= 100 ? { status, max } : null;
  if (status === 'unknown' || status === 'conflict' || status === 'not_applicable') return 'max' in value ? null : { status };
  return null;
}
function parseSearchFacts(field: unknown): SearchFacts | null {
  if (field == null) return null;
  // Un champ présent mais illisible ne réactive pas les anciennes suppositions textuelles.
  const invalid: SearchFacts = {version:1,invalid:true,configurations:[]};
  let data: unknown;
  try { data = typeof field === 'string' ? JSON.parse(field) : field; } catch { return invalid; }
  if (!isRecord(data) || data.version !== 1 || !Array.isArray(data.configurations) || !data.configurations.length || data.configurations.length > 12) return invalid;
  const ids = new Set<string>();
  const configurations: Configuration[] = [];
  for (const c of data.configurations) {
    if (!isRecord(c) || !only(c,['id','label','dimensions','capacity']) || typeof c.id !== 'string' || !/^[a-z0-9-]{1,50}$/.test(c.id) || ids.has(c.id)) return invalid;
    ids.add(c.id);
    if (typeof c.label !== 'string' || c.label.length > 100 || c.id !== 'standard' && !c.label.trim()) return invalid;
    if (!isDimensions(c.dimensions)) return invalid;
    const capacity = capacityOf(c.capacity);
    if (!capacity) return invalid;
    configurations.push({ ...c, id: c.id, label: c.label, dimensions: {...c.dimensions}, capacity });
  }
  return {version:1,configurations};
}
type DimensionFacts = Dimensions & { format?: number[]; size: number[] };
function dimensionFacts(d: Dimensions): DimensionFacts {
  const span=d.length??d.width, cross=d.length!==undefined?(d.width??d.depth):d.depth;
  const format = span !== undefined && cross !== undefined && Number.isFinite(span)&&Number.isFinite(cross) ? [span,cross,...(d.height !== undefined && Number.isFinite(d.height)?[d.height]:[])] : undefined;
  return {...d, ...(format ? { format } : {}), size:[...new Set(Object.values(d).filter(Number.isFinite))]};
}
const STANDARD: Configuration = {id:'standard',label:'',dimensions:{},capacity:{status:'unknown'}};
function configurations(facts: SearchFacts) {
  return (facts.configurations.length?facts.configurations:[STANDARD]).map(c=>({id:c.id,label:c.label,dimensions:dimensionFacts(c.dimensions),capacity:c.capacity.status==='verified'?{min:1,max:c.capacity.max}:null,capacityStatus:c.capacity.status}));
}
// Le lot de qualification est injecté uniquement dans une preview explicitement activée.
// La production lit custom.search_facts ; elle ne dépend jamais de ce lot local.
function previewFacts(card: { id: string; handle: string; name: string; brand: string }, variant: { id: string; options: unknown }, enabled = process.env.VERCEL_ENV === 'preview' && process.env.CATALOG_ENRICHMENT_PREVIEW === '1') {
  if (!enabled) return null;
  const rows: { id: string; handle: string; name: string; brand: string; facts?: unknown; binding: { status: string; variants: { id: string; options?: unknown }[] } }[] = [...fermobTables.products, ...artekTables.products];
  const row = rows.find(p=>p.id===card.id && p.handle===card.handle && p.name===card.name && p.brand===card.brand);
  if (!row?.facts || row.binding.status!=='verified') return null;
  const binding = row.binding.variants.find(v=>v.id===variant.id);
  if (!binding || JSON.stringify(binding.options)!==JSON.stringify(variant.options)) return null;
  return parseSearchFacts(row.facts);
}
export { parseSearchFacts, configurations, previewFacts };
