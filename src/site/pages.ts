// Pages servies par Next.js. Toute autre URL retombe sur Express (next.config.ts).
// Migrer une page : l'ajouter ici, dans le `matcher` de src/proxy.ts et sous src/app/(site)/.
// Les balises <link> propres à une page (préconnexion, feuille de style) vont dans sa page.tsx :
// React les place dans le <head>, avant la feuille commune, comme le <template data-head> d'Express.
import legal from '../../data/legal-pages.json' with { type: 'json' };
import manifest from '../../data/pages.manifest.json' with { type: 'json' };
import type { SiteRel, StoreGraph, TrailStep } from './legacy';

export type NextPage = {
  readonly rel: SiteRel;
  readonly path: `/${string}`;
  readonly title: string;
  readonly description: string;
  // Données structurées du <head>, comme <!--STORE-JSONLD--> d'Express : le magasin, avec ou sans
  // le service Mikado Studio ; null = aucune.
  readonly storeJsonLd: StoreGraph | null;
};

// Titre et description d'une page légale : data/legal-pages.json, comme le corps de la page.
const legalHead = (rel: keyof typeof legal.pages) => ({ title: legal.pages[rel].title, description: legal.pages[rel].desc });

export const NEXT_PAGES = [
  {
    rel: 'contact.html',
    path: '/contact.html',
    title: 'Contact, horaires et accès de la boutique à Uccle · Mikado Deco',
    description: 'Boutique Mikado Deco à Uccle (Bruxelles), rue du Doyenné 75, du mardi au samedi de 10 h 30 à 18 h 30. Adresse, horaires, accès et contact.',
    storeJsonLd: 'store',
  },
  {
    rel: 'studio.html',
    path: '/studio.html',
    title: 'Mikado Studio, aménagement intérieur à Bruxelles · Mikado Deco',
    description: "Mikado Studio, le conseil en aménagement de Mikado Deco à Uccle : séance d'une heure, plan d'aménagement ou accompagnement complet, jusqu'à la pièce posée.",
    storeJsonLd: 'studio',
  },
  {
    rel: 'materiaux.html',
    path: '/materiaux.html',
    title: 'Entretien des matières du mobilier design · Mikado Deco',
    description: 'Acier poudré, chêne massif, lin, bouclé… Comment les matières de notre mobilier design vieillissent, et comment les entretenir.',
    storeJsonLd: null,
  },
  {
    rel: 'rendez-vous.html',
    path: '/rendez-vous.html',
    title: 'Rendez-vous · Mikado Deco',
    description: 'Prenez rendez-vous en boutique à Uccle pour être conseillé sur votre projet mobilier et design.',
    storeJsonLd: null,
  },
  {
    rel: 'marques.html',
    path: '/marques.html',
    title: 'Marques de design — Fermob, Vitra, Blomus… · Mikado Deco',
    description: 'Les marques de design de Mikado Deco : en ligne, le plus large choix de leurs collections ; en boutique à Uccle, une sélection à découvrir.',
    storeJsonLd: null,
  },
  {
    rel: 'designers.html',
    path: '/designers.html',
    title: 'Designers de mobilier — Eames, Panton, Urquiola… · Mikado Deco',
    description: 'Charles et Ray Eames, Verner Panton, Alvar Aalto, Patricia Urquiola… Les designers du mobilier de notre sélection, en ligne et en boutique à Uccle.',
    storeJsonLd: null,
  },
  {
    rel: 'nuancier-fermob.html',
    path: '/nuancier-fermob.html',
    title: 'Nuancier Fermob · Mikado Deco',
    description: 'Le nuancier complet Fermob 2026 — 25 nuances signature, leurs ambiances, leurs harmonies.',
    storeJsonLd: null,
  },
  { rel: 'mentions-legales.html', path: '/mentions-legales.html', ...legalHead('mentions-legales.html'), storeJsonLd: null },
  { rel: 'conditions-generales-de-vente.html', path: '/conditions-generales-de-vente.html', ...legalHead('conditions-generales-de-vente.html'), storeJsonLd: null },
  { rel: 'politique-cookies.html', path: '/politique-cookies.html', ...legalHead('politique-cookies.html'), storeJsonLd: null },
  { rel: 'politique-et-vie-privee.html', path: '/politique-et-vie-privee.html', ...legalHead('politique-et-vie-privee.html'), storeJsonLd: null },
] as const satisfies readonly NextPage[];

export type RegisteredPage = (typeof NEXT_PAGES)[number];
export type NextPageRel = RegisteredPage['rel'];
export type LegalRel = keyof typeof legal.pages;

export function pageForPath(pathname: string): RegisteredPage | undefined {
  return NEXT_PAGES.find((page) => page.path === pathname);
}

// Adresses de confiance attendues par les agents IA (/about, /privacy) : le contenu d'une page
// migrée, à son alias (data/pages.manifest.json, `aliases`), avec la canonical de la page.
export function pageForAlias(pathname: string): RegisteredPage | undefined {
  const target: unknown = Object.entries(manifest.aliases).find(([alias]) => alias.startsWith('/') && alias === pathname)?.[1];
  return typeof target === 'string' ? pageForRel(target) : undefined;
}

export function pageForRel(rel: string): RegisteredPage | undefined {
  return NEXT_PAGES.find((page) => page.rel === rel);
}

// Page du registre, pour une page.tsx : une page absente est une erreur de déclaration.
export function registeredPage<R extends NextPageRel>(rel: R): Extract<RegisteredPage, { rel: R }> {
  const page = NEXT_PAGES.find((entry): entry is Extract<RegisteredPage, { rel: R }> => entry.rel === rel);
  if (!page) throw new Error(`${rel} : page absente de src/site/pages.ts`);
  return page;
}

export type { TrailStep };
