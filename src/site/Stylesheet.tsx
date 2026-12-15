import { assetHref } from './legacy';

// Feuille de style de v3/ propre à une page. Écrire la source en clair dans l'attribut `href`
// (`<Stylesheet href="/nuancier-fermob.css" />`) : lib/assets.js en fait une entrée du build, comme
// pour <ModuleScript>. Avec `precedence`, React la place dans le <head>, avant la feuille commune.
export function Stylesheet({ href }: { href: `/${string}.css` }) {
  return <link rel="stylesheet" href={assetHref(href)} precedence="page" />;
}
