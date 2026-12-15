// Textes éditoriaux des pages de marque, modifiables dans Shopify sans toucher au code (session marketing,
// 25 novembre 2026) : métaobjets de type `texte_marque` — champs `marque` (handle de la page, ex. « vitra »),
// `titre` (facultatif) et `texte` (paragraphes séparés par une ligne vide). La définition doit être lisible par
// la Storefront API. Sans métaobjet pour une marque, le site garde le texte de data/brand-texts.json.
import { shopifyFetch } from '../shopify/client.ts';
import { bucket } from '../cache.ts';
import { errorMessage } from '../guards.ts';
import type { BrandTextOverride } from '../brand-texts.ts';
import type { PageInfo } from '../shopify/types.ts';

interface EditorialPage {
  metaobjects?: { pageInfo?: PageInfo | null; nodes?: { fields?: { key: string; value?: string | null }[] | null }[] } | null;
}

const QUERY = `query BrandEditorial($after: String) {
  metaobjects(type: "texte_marque", first: 250, after: $after) {
    pageInfo { hasNextPage endCursor }
    nodes { fields { key value } }
  }
}`;

const paragraphs = (text: unknown): string[] => String(text || '').replace(/\r/g, '').split(/\n\s*\n/).map(p => p.replace(/\s*\n\s*/g, ' ').trim()).filter(Boolean);

const editorialCache = bucket<Record<string, BrandTextOverride>>('brand-editorial:v1');

async function readAll(): Promise<Record<string, BrandTextOverride>> {
  const out: Record<string, BrandTextOverride> = {};
  let after: string | null = null;
  for (let i = 0; i < 4; i++) {
    const data: EditorialPage | null = await shopifyFetch<EditorialPage | null>(QUERY, { after });
    const page: EditorialPage['metaobjects'] = data?.metaobjects;
    for (const node of page?.nodes || []) {
      const f = Object.fromEntries((node.fields || []).map(x => [x.key, x.value]));
      const handle = String(f.marque || '').trim().toLowerCase();
      const body = paragraphs(f.texte);
      if (handle && body.length) out[handle] = { title: String(f.titre || '').trim(), paragraphs: body };
    }
    if (!page?.pageInfo?.hasNextPage) break;
    after = page.pageInfo.endCursor ?? null;
  }
  return out;
}

// Jamais bloquant : en cas d'erreur Shopify, la page garde le texte du fichier.
async function getBrandEditorial(): Promise<Record<string, BrandTextOverride>> {
  try { return await editorialCache.cached('', readAll, 10 * 60 * 1000); }
  catch (error) { console.warn('[brand-editorial]', errorMessage(error)); return {}; }
}

export { getBrandEditorial, paragraphs };
