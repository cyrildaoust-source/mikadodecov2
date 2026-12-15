// CSP des pages Next.js : la même politique qu'Express (lib/csp.ts), avec un nonce par requête.
// Module à part de legacy.ts : src/proxy.ts l'importe sans charger tout le code serveur.
export { cspHeader, newNonce } from '../../lib/csp.ts';
