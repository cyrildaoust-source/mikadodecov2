// Journal des requêtes + Server-Timing — Mikado Deco
// ---------------------------------------------------
// Un middleware Express (le premier de la chaîne) qui, pour chaque requête :
//  - ouvre un contexte AsyncLocalStorage où lib/shopify/client.js compte ses appels
//    et leur durée (recordShopifyCall) ;
//  - pose l'en-tête `Server-Timing` juste avant l'envoi des en-têtes
//    (`total;dur=…, shopify;dur=…;desc="N appel(s)"`), lisible dans l'onglet Réseau
//    des DevTools sans aucun outil ;
//  - écrit une ligne JSON à la fin (lib/log.ts) : méthode, chemin, statut, durée,
//    appels Shopify, identifiant de requête Vercel. Les fichiers statiques servis en
//    local (css, js, images, fonts…) ne sont pas journalisés : sur Vercel ils ne
//    passent pas par la fonction, et en local ils noieraient le journal.
import { AsyncLocalStorage } from 'node:async_hooks';
import type { Request, RequestHandler } from 'express';
import { cspHeader, newNonce } from './csp.ts';
import { logEvent, type LogLevel } from './log.ts';

export type RequestTiming = { shopifyCalls: number; shopifyMs: number; nonce?: string };

const als = new AsyncLocalStorage<RequestTiming>();
const STATIC_FILE = /\.(css|js|mjs|map|png|jpe?g|gif|webp|avif|svg|ico|woff2?|ttf|eot|txt)(\?.*)?$/i;

// Appelé par le client Shopify : ne fait rien hors d'une requête (scripts, tests unitaires).
export function recordShopifyCall(ms: number): void {
  const store = als.getStore();
  if (store) { store.shopifyCalls++; store.shopifyMs += ms; }
}

export function currentTiming(): RequestTiming | null { return als.getStore() || null; }

// Nonce CSP de la requête en cours (créé à la première demande, par injectChrome).
// Hors requête (tests unitaires d'un rendu), un nonce jetable est renvoyé.
export function requestNonce(): string {
  const store = als.getStore();
  if (!store) return newNonce();
  return store.nonce || (store.nonce = newNonce());
}

export function serverTimingHeader(store: RequestTiming, totalMs: number): string {
  const parts = [`total;dur=${totalMs.toFixed(1)}`];
  if (store.shopifyCalls) parts.push(`shopify;dur=${store.shopifyMs.toFixed(1)};desc="${store.shopifyCalls} appel(s)"`);
  return parts.join(', ');
}

type LoggerOptions = {
  log?: (level: LogLevel, fields: Record<string, unknown>) => void;
  skip?: (req: Request) => boolean;
};

export function requestLogger({ log = logEvent, skip = (req) => STATIC_FILE.test(req.path) }: LoggerOptions = {}): RequestHandler {
  return function requestLog(req, res, next) {
    const t0 = performance.now();
    const store: RequestTiming = { shopifyCalls: 0, shopifyMs: 0 };
    als.run(store, () => {
      const writeHead = res.writeHead;
      // Même signature que writeHead (surcharges comprises) : les arguments passent tels quels.
      const patchedWriteHead = function (this: typeof res, ...args: unknown[]): typeof res {
        if (!res.headersSent) {
          const existing = res.getHeader('Server-Timing');
          const timing = serverTimingHeader(store, performance.now() - t0);
          res.setHeader('Server-Timing', existing ? `${String(existing)}, ${timing}` : timing);
          // CSP : sur les documents HTML, avec le nonce posé par injectChrome ; sans nonce
          // sinon (aucun script inline n'y est alors autorisé). Pas sur les autres réponses.
          if (!res.getHeader('Content-Security-Policy') && /text\/html/i.test(String(res.getHeader('Content-Type') || ''))) {
            res.setHeader('Content-Security-Policy', cspHeader(store.nonce));
          }
        }
        return Reflect.apply(writeHead, this, args);
      };
      res.writeHead = patchedWriteHead;
      res.on('finish', () => {
        if (skip(req)) return;
        log(res.statusCode >= 500 ? 'error' : 'info', {
          msg: 'request',
          method: req.method,
          path: req.originalUrl || req.url,
          status: res.statusCode,
          ms: Math.round(performance.now() - t0),
          shopifyCalls: store.shopifyCalls,
          shopifyMs: Math.round(store.shopifyMs),
          requestId: req.headers['x-vercel-id'] || undefined,
        });
      });
      next();
    });
  };
}
