// Chemins du dépôt, résolus une fois : les modules de lib/ et routes/ ne font plus
// de `path.join(__dirname, 'v3', …)` chacun à leur profondeur.
import path from 'node:path';

// Sous Next.js (ADR 0020), ce module est regroupé par Turbopack : son dossier n'y désigne plus
// le dépôt. Le serveur Next tourne depuis la racine du projet (en local comme dans la fonction
// Vercel, qui embarque les fichiers listés par next.function-files.json).
export const ROOT_DIR: string = process.env.NEXT_RUNTIME
  ? path.resolve(/* turbopackIgnore: true */ process.cwd())
  : path.join(import.meta.dirname, '..');
export const V3_DIR = path.join(ROOT_DIR, 'v3');
export const TEMPLATES_DIR = path.join(ROOT_DIR, 'templates');
export const DATA_DIR = path.join(ROOT_DIR, 'data');
export const DIST_DIR = path.join(ROOT_DIR, 'public');    // sortie de `npm run build` (non versionnée), servie par Next et le CDN Vercel
