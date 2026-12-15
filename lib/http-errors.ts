// Gestion des erreurs HTTP — Mikado Deco
// ----------------------------------------
// Branché dans app.js :
//
// Express 5 transmet lui-même les promesses rejetées des handlers à next(err) : plus besoin
// du patch installAsyncErrorForwarding() qu'Express 4 imposait (retiré au passage à la v5).
//
// createErrorHandler({ renderHtml }) — le dernier middleware de l'application.
//    Il journalise une ligne JSON (lib/log.ts) puis répond proprement :
//    - JSON `{ error }` pour /api/* ou quand le client préfère application/json ;
//    - sinon la page 500.html habillée du chrome (renderHtml), ou un texte brut
//      si même ce rendu échoue.
//    Le statut vient de `err.status` quand il est légitime (400 d'express.json,
//    413 trop volumineux…), 500 sinon. Le message interne n'est JAMAIS renvoyé
//    au client : il ne vit que dans le log.
import type { ErrorRequestHandler, Request } from 'express';
import { logEvent, shortStack, type LogLevel } from './log.ts';

const ERROR_CODES: Readonly<Record<number, string>> = { 400: 'bad_request', 403: 'forbidden', 404: 'not_found', 413: 'payload_too_large', 415: 'unsupported_media_type', 429: 'too_many_requests' };

type ErrorLike = { readonly status?: unknown; readonly statusCode?: unknown; readonly message?: unknown; readonly stack?: string };

function asErrorLike(error: unknown): ErrorLike | null {
  return typeof error === 'object' && error !== null ? error : null;
}

export function statusOf(error: unknown): number {
  const like = asErrorLike(error);
  const candidate = Number(like?.status || like?.statusCode);
  return Number.isInteger(candidate) && candidate >= 400 && candidate < 600 ? candidate : 500;
}

type RequestLike = Pick<Request, 'headers'> & { readonly path?: string; readonly originalUrl?: string };

export function wantsJson(req: RequestLike): boolean {
  if (String(req.path || req.originalUrl || '').startsWith('/api/')) return true;
  const accept = String(req.headers?.accept || '');
  if (!accept) return false;
  return accept.includes('application/json') && !accept.includes('text/html');
}

type ErrorHandlerOptions = {
  renderHtml?: (status: number, req: Request) => string | null | undefined;
  log?: (level: LogLevel, fields: Record<string, unknown>) => void;
};

export function createErrorHandler({ renderHtml, log = logEvent }: ErrorHandlerOptions = {}): ErrorRequestHandler {
  // Les 4 paramètres sont obligatoires : c'est à leur nombre qu'Express
  // reconnaît un middleware d'erreur.
  return function errorHandler(err: unknown, req, res, next) {
    const status = statusOf(err);
    const like = asErrorLike(err);
    log(status >= 500 ? 'error' : 'warn', {
      msg: like?.message || String(err),
      status,
      method: req.method,
      path: req.originalUrl || req.url,
      requestId: req.headers?.['x-vercel-id'] || null,
      stack: status >= 500 ? shortStack(like) : undefined,
    });
    if (res.headersSent) return next(err);                 // réponse déjà partie : on laisse Express fermer
    res.status(status).set('Cache-Control', 'no-store');
    if (wantsJson(req)) return res.json({ error: ERROR_CODES[status] || 'server_error' });
    let html: string | null | undefined = null;
    if (typeof renderHtml === 'function') {
      try { html = renderHtml(status, req); } catch { html = null; }
    }
    if (html) return res.type('html').send(html);
    return res.type('text').send(status >= 500 ? 'Une erreur est survenue. Réessayez dans un instant.' : 'Requête invalide.');
  };
}
