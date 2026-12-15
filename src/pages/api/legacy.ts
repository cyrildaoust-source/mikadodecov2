// Repli vers l'application Express historique (migration vers Next.js, décembre 2026).
// next.config.ts envoie ici toute URL que Next ne sert pas encore : Express y répond
// exactement comme avant (mêmes routes, en-têtes, CSP, cache, redirections).
import type { IncomingMessage, ServerResponse } from 'node:http';
import legacyApp from '../../../app.ts';

export const config = { api: { bodyParser: false, externalResolver: true, responseLimit: false } };

// Next pose sur la requête et la réponse ses propres méthodes (`res.send`, `res.status`,
// `req.query`…). Elles masqueraient celles d'Express, qui les définit sur ses prototypes :
// Express calculerait alors un autre ETag et perdrait son Content-Type.
const NEXT_REQUEST_KEYS = ['query', 'cookies', 'body', 'env', 'preview', 'previewData', 'draftMode'] as const;
const NEXT_RESPONSE_KEYS = ['status', 'send', 'json', 'redirect', 'revalidate', 'setDraftMode', 'setPreviewData', 'clearPreviewData'] as const;

function dropOwnKeys(target: object, keys: readonly string[]): void {
  for (const key of keys) {
    if (Object.hasOwn(target, key)) Reflect.deleteProperty(target, key);
  }
}

// Paramètre de la réécriture de repli (next.config.ts), ajouté à l'URL par le routage de Vercel.
const REWRITE_PARAM = '__legacyPath';

export function withoutRewriteParam(url: string): string {
  const queryStart = url.indexOf('?');
  if (queryStart < 0) return url;
  const kept = url.slice(queryStart + 1).split('&').filter((pair) => pair !== '' && pair.split('=')[0] !== REWRITE_PARAM);
  return url.slice(0, queryStart) + (kept.length ? '?' + kept.join('&') : '');
}

export default function handler(req: IncomingMessage, res: ServerResponse): void {
  if (req.url) req.url = withoutRewriteParam(req.url);
  dropOwnKeys(req, NEXT_REQUEST_KEYS);
  dropOwnKeys(res, NEXT_RESPONSE_KEYS);
  legacyApp(req, res);
}
