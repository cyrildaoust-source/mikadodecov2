import { assetHref } from './legacy';

// Module navigateur de v3/ (shell, page). Écrire la source en clair dans l'attribut `src`
// (`<ModuleScript src="/pages/contact.js" />`) : lib/assets.js repère ainsi les entrées du
// build esbuild dans src/, comme dans les pages HTML.
export function ModuleScript({ src }: { src: `/${string}.js` | `/${string}.mjs` }) {
  return <script type="module" src={assetHref(src)} />;
}
