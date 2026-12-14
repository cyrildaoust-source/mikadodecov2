// CSP des pages Next.js : la même politique qu'Express (lib/csp.js), avec un nonce par requête.
// Module à part de legacy.ts : src/proxy.ts l'importe sans charger tout le code serveur.
import csp from '../../lib/csp.js';

export function newNonce(): string {
  return csp.newNonce();
}

export function cspHeader(nonce: string): string {
  return csp.cspHeader(nonce);
}
