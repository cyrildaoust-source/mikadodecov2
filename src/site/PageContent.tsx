// Contenu (<main>) de chaque page Next.js, pour sa page.tsx et pour l'extrait markdown des agents
// (src/pages/api/agents.tsx) : une seule source par page. Les données (fil d'Ariane, marques,
// designers, nuancier) sont lues ici, avant le rendu, pour que les agents reçoivent la même page.
import type { ReactElement } from 'react';
import { ContactContent } from './contact/ContactContent';
import { DesignersContent } from './designers/DesignersContent';
import { brandsIndex, breadcrumb, contentTrail, designersIndex, nuancier } from './legacy';
import { LegalContent } from './legal/LegalContent';
import { MarquesContent } from './marques/MarquesContent';
import { MateriauxContent } from './materiaux/MateriauxContent';
import { NuancierContent } from './nuancier/NuancierContent';
import type { RegisteredPage } from './pages';
import { RendezVousContent } from './rendez-vous/RendezVousContent';
import { StudioContent } from './studio/StudioContent';

// Fil d'Ariane de la page (lib/render/navigation.ts) ; une page migrée en a toujours un.
async function breadcrumbHtml(page: RegisteredPage): Promise<string> {
  const trail = contentTrail(page.rel);
  if (!trail) throw new Error(`${page.rel} : fil d’Ariane absent de lib/render/navigation.ts`);
  return (await breadcrumb(trail, page.path)).html;
}

export async function pageContent(page: RegisteredPage): Promise<ReactElement> {
  const crumbs = await breadcrumbHtml(page);
  const rel = page.rel;
  switch (rel) {
    case 'contact.html': return <ContactContent breadcrumbHtml={crumbs} />;
    case 'studio.html': return <StudioContent breadcrumbHtml={crumbs} />;
    case 'materiaux.html': return <MateriauxContent breadcrumbHtml={crumbs} />;
    case 'rendez-vous.html': return <RendezVousContent breadcrumbHtml={crumbs} />;
    case 'marques.html': return <MarquesContent breadcrumbHtml={crumbs} index={await brandsIndex()} />;
    case 'designers.html': return <DesignersContent breadcrumbHtml={crumbs} index={await designersIndex()} />;
    case 'nuancier-fermob.html': return <NuancierContent breadcrumbHtml={crumbs} view={await nuancier()} />;
    case 'mentions-legales.html':
    case 'conditions-generales-de-vente.html':
    case 'politique-cookies.html':
    case 'politique-et-vie-privee.html':
      return <LegalContent rel={rel} breadcrumbHtml={crumbs} />;
    default: {
      const unknown: never = rel;
      throw new Error(`page sans contenu : ${String(unknown)}`);
    }
  }
}
