// Chemins du dépôt, résolus une fois : les modules de lib/ et routes/ ne font plus
// de `path.join(__dirname, 'v3', …)` chacun à leur profondeur.
const path = require('path');

// Sous Next.js (migration de décembre 2026), ce module est regroupé par Turbopack : __dirname
// n'y désigne plus le dépôt. Le serveur Next tourne depuis la racine du projet (en local comme
// dans la fonction Vercel, qui embarque les fichiers listés par next.config.ts).
const ROOT_DIR = process.env.NEXT_RUNTIME
  ? path.resolve(/* turbopackIgnore: true */ process.cwd())
  : path.join(__dirname, '..');
const V3_DIR = path.join(ROOT_DIR, 'v3');
const TEMPLATES_DIR = path.join(ROOT_DIR, 'templates');
const DATA_DIR = path.join(ROOT_DIR, 'data');
const DIST_DIR = path.join(ROOT_DIR, 'public');    // sortie de `npm run build` (non versionnée), servie par Next et le CDN Vercel

module.exports = { ROOT_DIR, V3_DIR, TEMPLATES_DIR, DATA_DIR, DIST_DIR };
