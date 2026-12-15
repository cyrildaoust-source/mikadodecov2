// Marques (ex-v3/marques.html) : la grille des marques actives, rendue par le serveur avec la carte
// partagée (v3/brand-card.mjs). Sans liste (Shopify indisponible), quatre squelettes que
// v3/pages/marques.js remplace : la grille et le compteur restent hors de React (innerHTML).
import type { BrandsIndex } from '../legacy';

const BRAND_SKELETONS = '<div class="brandcard"><div class="pcard__skel" style="aspect-ratio:1/1"></div></div>'.repeat(4);

export function MarquesContent({ breadcrumbHtml, index }: { breadcrumbHtml: string; index: BrandsIndex | null }) {
  return (
    <main id="contenu">
      <section className="subhero">
        <picture>
          <source type="image/webp" srcSet="/images/marques-hero-640.webp 640w, /images/marques-hero-960.webp 960w, /images/marques-hero-1280.webp 1280w, /images/marques-hero-1500.webp 1500w" sizes="100vw" />
          <img className="subhero__img" src="/images/marques-hero.jpg" width="1500" height="1875" alt="Les marques Mikado Deco" fetchPriority="high" />
        </picture>
        <div className="subhero__scrim"></div>
        <div className="subhero__in">
          <h1>Nos marques</h1>
          <p>En ligne, le plus large choix de leurs collections. En boutique à Uccle, une sélection à voir et à essayer.</p>
        </div>
      </section>

      <div className="wrap" data-breadcrumb="" dangerouslySetInnerHTML={{ __html: breadcrumbHtml }} />

      <section className="section wrap">
        <div className="shead"><h2 className="serif">Toutes les marques</h2><span className="plp-count" data-brand-count="" dangerouslySetInnerHTML={{ __html: index ? `${index.count} marques` : '' }} /></div>
        {index
          ? <div className="brandgrid" data-brandgrid="" data-ssr="1" dangerouslySetInnerHTML={{ __html: index.cards }} />
          : <div className="brandgrid" data-brandgrid="" dangerouslySetInnerHTML={{ __html: BRAND_SKELETONS }} />}
      </section>

      <section className="feature feature--accent">
        <div className="feature__media"><img src="/images/marques-choisi.jpg" srcSet="/images/marques-choisi-800.webp 800w, /images/marques-choisi.jpg 1200w" sizes="(max-width: 760px) 100vw, 50vw" alt="Notre sélection" /></div>
        <div className="feature__body">
          <h2 className="serif">Choisi, pas seulement vendu.</h2>
          <p>Chaque marque entre dans la sélection parce qu'elle tient debout : un dessin juste, des matériaux honnêtes, un savoir-faire qui dure. Nous préférons défendre peu de marques, mais bien.</p>
          <a href="/produits.html" className="btn btn--blue">Voir le catalogue</a>
        </div>
      </section>
    </main>
  );
}
