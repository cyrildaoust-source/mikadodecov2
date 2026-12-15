// Contenu (<main>) de chaque page Next.js, pour sa page.tsx et pour l'extrait markdown des agents
// (src/pages/api/agents.tsx) : une seule source par page.
import { ContactContent } from './contact/ContactContent';
import { breadcrumb, contentTrail } from './legacy';
import { LegalContent } from './legal/LegalContent';
import { MateriauxContent } from './materiaux/MateriauxContent';
import type { NextPage, NextPageRel } from './pages';
import { RendezVousContent } from './rendez-vous/RendezVousContent';
import { StudioContent } from './studio/StudioContent';

// Fil d'Ariane de la page (lib/render/navigation.ts) ; une page de contenu en a toujours un.
export async function breadcrumbHtml(page: NextPage): Promise<string> {
  const trail = contentTrail(page.rel);
  if (!trail) throw new Error(`${page.rel} : fil d’Ariane absent de lib/render/navigation.ts`);
  return (await breadcrumb(trail, page.path)).html;
}

export function PageContent({ rel, breadcrumbHtml: crumbs }: { rel: NextPageRel; breadcrumbHtml: string }) {
  switch (rel) {
    case 'contact.html': return <ContactContent breadcrumbHtml={crumbs} />;
    case 'studio.html': return <StudioContent breadcrumbHtml={crumbs} />;
    case 'materiaux.html': return <MateriauxContent breadcrumbHtml={crumbs} />;
    case 'rendez-vous.html': return <RendezVousContent breadcrumbHtml={crumbs} />;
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
