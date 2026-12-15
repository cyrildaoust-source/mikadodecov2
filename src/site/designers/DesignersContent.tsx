// Designers (ex-v3/designers.html) : grandes cartes et annuaire A-Z rendus par le serveur
// (lib/render/pages.ts, designersIndex), dans le même HTML que v3/pages/designers.js. Sans index,
// 20 squelettes (ex-script inline de la page) que le module remplace : ces blocs restent hors de
// React (innerHTML).
import type { DesignersIndex } from '../legacy';

const FEATURED_SKELETONS = ('<div class="designer-card designer-card--lg designer-card--skel">'
  + '<div class="designer-card__skel-photo"></div>'
  + '<div class="designer-card__skel-name"></div>'
  + '<div class="designer-card__skel-brand"></div>'
  + '</div>').repeat(20);

export function DesignersContent({ breadcrumbHtml, index }: { breadcrumbHtml: string; index: DesignersIndex | null }) {
  return (
    <main id="contenu">
      <section className="subhero">
        <picture>
          <source type="image/webp" srcSet="/images/marques-hero-640.webp 640w, /images/marques-hero-960.webp 960w, /images/marques-hero-1280.webp 1280w, /images/marques-hero-1500.webp 1500w" sizes="100vw" />
          <img className="subhero__img" src="/images/marques-hero.jpg" width="1500" height="1875" alt="Designers Mikado Deco" fetchPriority="high" />
        </picture>
        <div className="subhero__scrim"></div>
        <div className="subhero__in">
          <h1>Designers.</h1>
          <p>Charles et Ray Eames, Verner Panton, Alvar Aalto, Patricia Urquiola… Les créateurs du mobilier de notre sélection, à découvrir en ligne et dans notre boutique d’Uccle.</p>
        </div>
      </section>

      <div className="wrap" data-breadcrumb="" dangerouslySetInnerHTML={{ __html: breadcrumbHtml }} />

      {/* Les grands noms : grandes cartes, ou 20 squelettes qui réservent la hauteur du bloc (CLS). */}
      <section className="section wrap" style={{ paddingBottom: 'clamp(28px, 3vw, 44px)' }}>
        <div className="shead"><h2 className="serif">Les grands noms du design</h2></div>
        <div className="designer-grid" data-featured-grid="" dangerouslySetInnerHTML={{ __html: index?.featured || FEATURED_SKELETONS }} />
      </section>

      {/* Annuaire complet A-Z (tous les designers visibles) */}
      <section className="section wrap" style={{ paddingTop: 'clamp(28px, 3vw, 44px)' }}>
        <div className="shead"><h2 className="serif">Tous les designers</h2><span className="plp-count" data-designer-count="" dangerouslySetInnerHTML={{ __html: index ? `${index.count} designers` : '' }} /></div>
        <nav className="az-bar" data-az-bar="" aria-label="Index alphabétique des designers" dangerouslySetInnerHTML={{ __html: index?.bar ?? '' }} />
        <div className="az-index" data-az-index="" dangerouslySetInnerHTML={{ __html: index?.index ?? '' }} />
      </section>
    </main>
  );
}
