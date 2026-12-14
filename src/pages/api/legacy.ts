// Repli vers l'application Express historique (migration vers Next.js, décembre 2026).
// next.config.ts envoie ici toute URL que Next ne sert pas encore : Express y répond
// exactement comme avant (mêmes routes, en-têtes, CSP, cache, redirections).
import type { IncomingMessage, ServerResponse } from 'node:http';
import legacyApp from '../../../app.js';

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

export default function handler(req: IncomingMessage, res: ServerResponse): void {
  dropOwnKeys(req, NEXT_REQUEST_KEYS);
  dropOwnKeys(res, NEXT_RESPONSE_KEYS);
  legacyApp(req, res);
}
