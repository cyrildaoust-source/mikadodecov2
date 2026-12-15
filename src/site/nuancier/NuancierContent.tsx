// Nuancier Fermob (ex-v3/nuancier-fermob.html) : le nuancier complet, ouvert sur sa première couleur,
// rendu par le serveur avec la vue partagée (v3/nuancier-view.mjs), et les couleurs dans la page pour
// v3/pages/nuancier-fermob.js, qui branche les interactions et redessine la zone (innerHTML).
// Sans nuancier (fichier illisible), la zone reste vide et le module la remplit seul.
import type { NuancierView } from '../legacy';

export function NuancierContent({ breadcrumbHtml, view }: { breadcrumbHtml: string; view: NuancierView | null }) {
  return (
    <>
      <main id="contenu" className="page wrap">
        <div data-breadcrumb="" dangerouslySetInnerHTML={{ __html: breadcrumbHtml }} />
        <h1 className="serif">Nuancier Fermob 2026 — 25 nuances signature</h1>
        {view
          ? <>
              <div id="nf-root" className="nf-root" data-ssr={view.slug} dangerouslySetInnerHTML={{ __html: view.html }} />
              <script type="application/json" id="nf-data" dangerouslySetInnerHTML={{ __html: view.colorsJson }} />
            </>
          : <div id="nf-root" dangerouslySetInnerHTML={{ __html: '' }} />}
      </main>

      <section className="section wrap nf-more">
        <h2 className="serif nf-more__title">Envie d'aller plus loin ?</h2>
        <p className="nf-more__text">Toutes les pièces Fermob disponibles.</p>
        <div className="nf-more__cta">
          <a href="/collections/fermob" className="btn btn--blue">Voir les pièces Fermob</a>
        </div>
      </section>
    </>
  );
}
