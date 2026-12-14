// Pages servies par Next.js. Toute autre URL retombe sur Express (next.config.ts).
// Migrer une page : l'ajouter ici, dans le `matcher` de src/proxy.ts et sous src/app/(site)/.
import type { SiteRel, TrailStep } from './legacy';

export type NextPage = {
  readonly rel: SiteRel;
  readonly path: `/${string}`;
  readonly title: string;
  readonly description: string;
  // Données structurées du magasin (lib/store.js) dans le <head>, comme <!--STORE-JSONLD--> d'Express.
  readonly storeJsonLd: boolean;
};

export const NEXT_PAGES = [
  {
    rel: 'contact.html',
    path: '/contact.html',
    title: 'Contact, horaires et accès de la boutique à Uccle · Mikado Deco',
    description: 'Boutique Mikado Deco à Uccle (Bruxelles), rue du Doyenné 75, du mardi au samedi de 10 h 30 à 18 h 30. Adresse, horaires, accès et contact.',
    storeJsonLd: true,
  },
] as const satisfies readonly NextPage[];

export type NextPageRel = (typeof NEXT_PAGES)[number]['rel'];

export function pageForPath(pathname: string): NextPage | undefined {
  return NEXT_PAGES.find((page) => page.path === pathname);
}

export function pageForRel(rel: string): NextPage | undefined {
  return NEXT_PAGES.find((page) => page.rel === rel);
}

export type { TrailStep };
