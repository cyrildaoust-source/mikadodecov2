// Lecture mémorisée de v3/designers-data.json.
import fs from 'node:fs';
import path from 'node:path';
import { V3_DIR } from './paths.ts';
import { isRecord } from './guards.ts';

// Une fiche de designers-data.json (forme détaillée dans docs/DESIGNERS.md).
export type Designer = {
  readonly slug: string;
  readonly name: string;
  readonly sortKey?: string;
  readonly bio?: string;
  readonly photo?: string;
  readonly tags?: readonly string[];
  readonly brands?: readonly string[];
  readonly featured?: boolean;
  readonly hidden?: boolean;
};

const optional = (value: unknown, type: 'string' | 'boolean'): boolean => value === undefined || typeof value === type;
const optionalList = (value: unknown): boolean => value === undefined || Array.isArray(value) && value.every(item => typeof item === 'string');
// Fiche complète et bien typée ; une fiche mal formée est écartée.
function isDesigner(value: unknown): value is Designer {
  return isRecord(value) && typeof value.slug === 'string' && typeof value.name === 'string'
    && optional(value.sortKey, 'string') && optional(value.bio, 'string') && optional(value.photo, 'string')
    && optional(value.featured, 'boolean') && optional(value.hidden, 'boolean')
    && optionalList(value.tags) && optionalList(value.brands);
}

function designerList(data: unknown): unknown[] {
  if (Array.isArray(data)) return data;
  if (typeof data === 'object' && data !== null && 'designers' in data && Array.isArray(data.designers)) return data.designers;
  return [];
}

// designers-data.json mis en cache module — on ne mémorise QUE le succès non
// vide : un échec de lecture transitoire (cold start, bundle partiel) renvoie
// [] sans être figé, et la lecture suivante réessaie (≠ d'un [] collant).
let designers: Designer[] | null = null;
export function getDesigners(): Designer[] {
  if (designers) return designers;
  try {
    const data: unknown = JSON.parse(fs.readFileSync(path.join(V3_DIR, 'designers-data.json'), 'utf8'));
    const list = designerList(data).filter(isDesigner);
    if (list.length) designers = list;
    return list;
  } catch {
    return [];
  }
}
