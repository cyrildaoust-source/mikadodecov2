// Rendez-vous (ex-v3/rendez-vous.html) : demande de visite au showroom, puis « Nous trouver ».
// La carte Leaflet est posée par v3/pages/rendez-vous.js dans #mikado-map. Les {'\n'} gardent
// l'espace entre éléments en ligne de l'ancien HTML (extrait markdown pour les agents).
import { RendezVousForm } from './RendezVousForm';

// Zone remplie par Leaflet avant l'hydratation : React n'en possède pas les enfants (sinon il les
// compare à un div vide, échoue et redessine la page sans la carte).
const NOT_REACT = { __html: '' };

export function RendezVousContent({ breadcrumbHtml }: { breadcrumbHtml: string }) {
  return (
    <main id="contenu">
      <section className="rdv-hero">
        <img className="rdv-hero__img" src="/images/rdv-hero.jpg" srcSet="/images/rdv-hero-800.webp 800w, /images/rdv-hero.jpg 1600w" sizes="100vw" alt="Le showroom Mikado Deco" />
        <div className="rdv-hero__scrim"></div>
        <div className="rdv-hero__in">
          <div className="rdv-hero__text">
            <h1>Sur <span style={{ whiteSpace: 'nowrap' }}>rendez-vous.</span></h1>
            <p>Trente minutes, rien que pour votre projet. On vous montre les matières, on vous fait asseoir. Sans engagement.</p>
          </div>

          <RendezVousForm />
        </div>
      </section>
      <div className="wrap" data-breadcrumb="" dangerouslySetInnerHTML={{ __html: breadcrumbHtml }} />

      {/* Nous trouver : adresse, horaires, carte (v3/pages/rendez-vous.js) et devanture. */}
      <section className="locate" id="nous-trouver" aria-labelledby="locate-title">
        <div className="locate__head">
          <h2 className="serif" id="locate-title">Nous trouver</h2>
        </div>

        <div className="locate__grid">
          <aside className="locate__rail">
            <p className="locate__addr">75 Rue du Doyenné<br />1180 Uccle</p>
            <p className="locate__sub">Bruxelles, Belgique</p>

            <div className="locate__rule" aria-hidden="true"></div>

            <table className="hours">
              <tbody>
                <tr><td>Mardi – Samedi</td><td>10h30 – 18h30</td></tr>
                <tr><td>Dimanche et lundi</td><td>Fermé</td></tr>
              </tbody>
            </table>

            <p className="locate__studio">Un projet d'aménagement ? <a href="/studio.html">Mikado Studio</a> vous reçoit sur rendez-vous.</p>

            <div className="locate__actions">
              <a className="btn btn--blue btn--block" href="https://www.google.com/maps/dir/?api=1&destination=75%20Rue%20du%20Doyenn%C3%A9%2C%201180%20Uccle" target="_blank" rel="noopener">Itinéraire</a>{'\n'}
              <a className="btn btn--outline btn--block" href="https://www.google.com/maps/search/?api=1&query=75%20Rue%20du%20Doyenn%C3%A9%2C%201180%20Uccle" target="_blank" rel="noopener">Ouvrir dans Maps</a>
            </div>
          </aside>

          <div className="locate__map-wrap">
            <div className="locate__map" id="mikado-map" role="img" aria-label="Carte de la boutique Mikado Deco, 75 Rue du Doyenné, 1180 Uccle" dangerouslySetInnerHTML={NOT_REACT} />
            <div className="locate__frame" aria-hidden="true"></div>
            <figure className="locate__photo">
              <img src="/images/boutique-uccle.jpg" alt="Devanture de la boutique Mikado Deco à Uccle" loading="lazy" />{'\n'}
              <figcaption>La boutique · Uccle</figcaption>
            </figure>
          </div>
        </div>
      </section>
    </main>
  );
}
