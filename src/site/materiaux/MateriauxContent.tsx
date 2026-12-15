// Matières (ex-v3/materiaux.html) : comment vieillissent et s'entretiennent les six matières du mobilier.
// Les {'\n'} gardent l'espace entre éléments en ligne de l'ancien HTML (écart entre boutons, extrait markdown).
export function MateriauxContent({ breadcrumbHtml }: { breadcrumbHtml: string }) {
  return (
    <main id="contenu">
      <section className="subhero">
        <img className="subhero__img" src="/images/ref-split-1.webp" srcSet="/images/ref-split-1-800.webp 800w, /images/ref-split-1.webp 1440w" sizes="100vw" alt="Les matières" />
        <div className="subhero__scrim"></div>
        <div className="subhero__in">
          <h1>Six matières.<br />Six manières de vieillir.</h1>
          <p>Le beau vieillissement n'est pas un défaut, c'est une promesse.</p>
        </div>
      </section>
      <div className="wrap" data-breadcrumb="" dangerouslySetInnerHTML={{ __html: breadcrumbHtml }} />

      <section className="feature">
        <div className="feature__media"><img src="/images/ref-tile-1.webp" alt="Acier poudré" /></div>
        <div className="feature__body"><h2 className="serif">Acier poudré</h2><p>Robuste, coloré, fait pour la pluie belge. Un revêtement cuit au four qui protège des années sans s'écailler. Un coup de chiffon humide suffit.</p></div>
      </section>
      <section className="feature feature--rev">
        <div className="feature__media"><img src="/images/ref-tile-2.webp" alt="Chêne massif" /></div>
        <div className="feature__body"><h2 className="serif">Chêne massif</h2><p>Il fonce, se patine, raconte. Huilé plutôt que verni, il se répare et gagne en caractère. Nourrissez-le une à deux fois par an.</p></div>
      </section>
      <section className="feature">
        <div className="feature__media"><img src="/images/ref-tile-3.webp" alt="Lin lavé" /></div>
        <div className="feature__body"><h2 className="serif">Lin lavé</h2><p>Froissé d'origine, donc jamais froissé. Une fibre fraîche, respirante, qui s'adoucit au fil des lavages. Tout simplement vivant.</p></div>
      </section>
      <section className="feature feature--rev">
        <div className="feature__media"><img src="/images/ref-tile-4.webp" alt="Bouclé" /></div>
        <div className="feature__body"><h2 className="serif">Bouclé</h2><p>Texture en relief, douceur immédiate, allure d'atelier. Aspirez régulièrement, traitez les accrocs sans tirer.</p></div>
      </section>
      <section className="feature feature--accent">
        <div className="feature__media"><img src="/images/ref-tile-5.webp" alt="Terre cuite" /></div>
        <div className="feature__body"><h2 className="serif">Terre cuite</h2><p>Brute ou émaillée, elle réchauffe une étagère. Chaque pièce porte la main qui l'a tournée. Aucune n'est tout à fait identique.</p></div>
      </section>
      <section className="feature feature--rev">
        <div className="feature__media"><img src="/images/ref-cat-2.webp" alt="Verre soufflé" /></div>
        <div className="feature__body"><h2 className="serif">Verre soufflé</h2><p>La lumière y entre et s'y trouble. Soufflé à la bouche, il garde de fines irrégularités, signature de l'artisan.</p></div>
      </section>

      <section className="section wrap" style={{ textAlign: 'center' }}>
        <h2 className="serif" style={{ fontSize: 'clamp(28px,3vw,44px)', marginBottom: '20px' }}>Une matière en tête ?</h2>
        <a href="/rendez-vous.html" className="btn btn--blue">Venez les toucher au showroom</a>{'\n'}
        <a href="/produits.html" className="btn btn--outline" style={{ marginLeft: '10px' }}>Voir le catalogue</a>
      </section>
    </main>
  );
}
