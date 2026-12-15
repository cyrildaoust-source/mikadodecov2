// Mikado Studio (ex-v3/studio.html) : trois formules, la méthode, l'appel au rendez-vous.
export function StudioContent({ breadcrumbHtml }: { breadcrumbHtml: string }) {
  return (
    <main id="contenu">
      <section className="subhero">
        <img className="subhero__img" src="/images/studio-hero.jpg" srcSet="/images/studio-hero-800.webp 800w, /images/studio-hero-1600.webp 1600w, /images/studio-hero.jpg 1900w" sizes="100vw" alt="Mikado Studio" style={{ objectPosition: 'center 32%' }} />
        <div className="subhero__scrim"></div>
        <div className="subhero__in">
          <h1>Mikado Studio.</h1>
          <p>On pense votre intérieur avec vous : de la première idée à la pièce posée.</p>
        </div>
      </section>
      <div className="wrap" data-breadcrumb="" dangerouslySetInnerHTML={{ __html: breadcrumbHtml }} />

      <section className="section wrap">
        <div className="shead"><h2 className="serif">Trois façons de travailler ensemble</h2><a href="/rendez-vous.html">Prendre rendez-vous</a></div>
        <p style={{ maxWidth: '62ch', color: 'var(--muted)', margin: '-10px 0 30px', fontSize: '17px' }}>Le conseil en aménagement de la boutique : le même œil que pour notre sélection, appliqué à votre intérieur. Pour une seule pièce comme pour une maison entière.</p>
        <div className="formwrap formwrap--three">
          <div className="form-aside">
            <h3 className="serif">Le conseil d'une heure</h3>
            <p>En boutique ou en visio. Vous arrivez avec vos photos, vos mesures, vos envies, vous repartez avec une direction claire et une première sélection.</p>
          </div>
          <div className="form-aside">
            <h3 className="serif">Le plan d'aménagement</h3>
            <p>On dessine la pièce : implantation, circulation, lumière, matières. Un document simple, des références précises, prêtes à commander.</p>
          </div>
          <div className="form-aside">
            <h3 className="serif">L'accompagnement complet</h3>
            <p>Pour un projet entier. On coordonne la sélection, les délais et la livraison, jusqu'à la pièce posée chez vous.</p>
          </div>
        </div>
      </section>

      <section className="feature feature--accent">
        <div className="feature__media"><img src="/images/studio-methode.jpg" srcSet="/images/studio-methode-800.webp 800w, /images/studio-methode.jpg 1100w" sizes="(max-width: 760px) 100vw, 50vw" alt="La méthode" /></div>
        <div className="feature__body">
          <h2 className="serif">Comprendre, proposer, poser.</h2>
          <p>On commence par écouter comment vous vivez. On propose une direction, jamais un catalogue. Puis on s'occupe de l'intendance, pour que vous gardiez le plaisir et nous le travail.</p>
          <a href="/rendez-vous.html" className="btn btn--blue">Réserver une séance</a>
        </div>
      </section>

      <section className="section wrap" style={{ textAlign: 'center' }}>
        <h2 className="serif" style={{ fontSize: 'clamp(28px,3vw,44px)', marginBottom: '16px' }}>Un projet en tête ?</h2>
        <p style={{ color: 'var(--muted)', maxWidth: '50ch', margin: '0 auto 24px' }}>Parlez-nous-en. La première conversation est sans engagement.</p>
        <a href="/rendez-vous.html" className="btn btn--blue">Réserver avec le studio</a>
      </section>
    </main>
  );
}
