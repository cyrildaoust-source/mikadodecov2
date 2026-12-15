// Politique de sécurité du contenu (CSP) — Mikado Deco
// ------------------------------------------------------
// Avant : un en-tête global dans vercel.json avec `script-src 'unsafe-inline'`, imposé
// par les scripts inline des pages et les gestionnaires `onload`/`onerror` dans le HTML.
// Une injection HTML (XSS) pouvait donc exécuter du script.
//
// Maintenant : l'en-tête est posé par le serveur pour chaque page HTML, avec un NONCE
// propre à la réponse. Seuls les scripts qui portent ce nonce (ajouté par injectChrome
// sur les scripts inline légitimes : gardes anti-flash, petits modules, données) et les
// scripts servis par le site (ou unpkg pour Leaflet) s'exécutent. Plus de 'unsafe-inline'
// pour les scripts ; les styles le gardent (attributs style= et blocs <style> des pages).
//
// Les hôtes autorisés reprennent exactement l'ancien en-tête de vercel.json.
import crypto from 'node:crypto';

// Mesure publicitaire (décembre 2026) : Google (gtag, GA4, Ads) et Meta (pixel). Ces hôtes ne reçoivent
// rien sans l'accord donné dans le bandeau de cookies (v3/consent.mjs, v3/tracking.mjs).
const GOOGLE = ['https://www.googletagmanager.com', 'https://www.google-analytics.com', 'https://*.google-analytics.com', 'https://*.analytics.google.com', 'https://www.google.com', 'https://www.google.be', 'https://googleads.g.doubleclick.net', 'https://www.googleadservices.com'];
const META = ['https://connect.facebook.net', 'https://www.facebook.com'];

const DIRECTIVES: Readonly<Record<string, readonly string[]>> = {
  'default-src': ["'self'"],
  'script-src': ["'self'", 'https://unpkg.com', 'https://www.googletagmanager.com', 'https://www.googleadservices.com', 'https://googleads.g.doubleclick.net', 'https://connect.facebook.net'],               // + 'nonce-…' par requête
  'style-src': ["'self'", "'unsafe-inline'", 'https://use.typekit.net', 'https://p.typekit.net', 'https://unpkg.com'],
  'img-src': ["'self'", 'data:', 'https://cdn.shopify.com', 'https://www.fermob.com', 'https://use.typekit.net', 'https://p.typekit.net', 'https://unpkg.com', 'https://tile.openstreetmap.org', ...GOOGLE, ...META],
  'font-src': ["'self'", 'data:', 'https://use.typekit.net'],
  'connect-src': ["'self'", 'https://use.typekit.net', 'https://p.typekit.net', ...GOOGLE, ...META],
  'frame-src': ["'self'", 'https://td.doubleclick.net', 'https://www.googletagmanager.com'],
  'frame-ancestors': ["'self'"],
  'base-uri': ["'self'"],
  'form-action': ["'self'"],
  'object-src': ["'none'"],
};

export function newNonce(): string {
  return crypto.randomBytes(16).toString('base64');
}

// Barre d'outils Vercel (commentaires) : Vercel l'injecte dans les pages Next.js des Previews. Ses
// sources, sur une Preview seulement (doc Vercel « Managing the toolbar », section CSP) ; la prod
// garde la politique stricte.
const VERCEL_TOOLBAR: Readonly<Record<string, readonly string[]>> = {
  'script-src': ['https://vercel.live'],
  'style-src': ['https://vercel.live'],
  'img-src': ['https://vercel.live', 'https://vercel.com', 'blob:'],
  'font-src': ['https://vercel.live', 'https://assets.vercel.com'],
  'connect-src': ['https://vercel.live', 'wss://ws-us3.pusher.com'],
  'frame-src': ['https://vercel.live'],
};

export function cspHeader(nonce?: string, env: string | undefined = process.env.VERCEL_ENV): string {
  const preview = env === 'preview';
  return Object.entries(DIRECTIVES).map(([name, values]) => {
    const toolbar = preview ? VERCEL_TOOLBAR[name] ?? [] : [];
    const list = name === 'script-src' && nonce ? [...values, ...toolbar, `'nonce-${nonce}'`] : [...values, ...toolbar];
    return `${name} ${list.join(' ')}`;
  }).join('; ');
}

// Pose le nonce sur chaque <script> exécutable sans src (les blocs JSON et JSON-LD ne
// s'exécutent pas et n'en ont pas besoin ; les scripts avec src sont couverts par 'self').
// Idempotent : un script déjà pourvu d'un nonce n'est pas touché.
const INLINE_SCRIPT = /<script(?![^>]*\bsrc=)(?![^>]*\bnonce=)(?![^>]*type="application\/(?:ld\+)?json")([^>]*)>/g;
export function addNonce(html: string, nonce: string): string {
  return html.replace(INLINE_SCRIPT, (_m, attrs: string) => `<script nonce="${nonce}"${attrs}>`);
}
