// Page légale (ADR 0013) : en-tête de page, puis la prose rendue depuis docs/legal/*.md par
// lib/render/legal.ts (texte échappé avant balisage), d'un seul tenant ou en onglets (CGV).
import { legalContent } from '../legacy';
import type { LegalRel } from '../pages';
import { LegalTabs } from './LegalTabs';

export function LegalContent({ rel, breadcrumbHtml }: { rel: LegalRel; breadcrumbHtml: string }) {
  const view = legalContent(rel);
  return (
    <main id="contenu" className="page wrap">
      <div data-breadcrumb="" dangerouslySetInnerHTML={{ __html: breadcrumbHtml }} />
      <div className="pagehead">
        <h1 className="serif">{view.h1}</h1>
        <p>{view.intro}</p>
      </div>
      {view.layout === 'tabs'
        ? <LegalTabs panels={view.panels} />
        : <div className="prose" dangerouslySetInnerHTML={{ __html: view.html }} />}
    </main>
  );
}
