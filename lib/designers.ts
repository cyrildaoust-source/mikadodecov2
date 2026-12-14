// Lecture mémorisée de v3/designers-data.json.
import fs from 'node:fs';
import path from 'node:path';
import { V3_DIR } from './paths.ts';

// Une fiche de designers-data.json (forme détaillée dans docs/DESIGNERS.md) : seul le slug est
// garanti ; le reste est lu par chaque appelant.
export type Designer = { readonly slug: string; readonly [field: string]: unknown };

function isDesigner(value: unknown): value is Designer {
  return typeof value === 'object' && value !== null && 'slug' in value && typeof value.slug === 'string';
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
