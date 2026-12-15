import type { Metadata } from 'next';
import { pageContent } from '../../../site/PageContent';
import { pageMetadata } from '../../../site/metadata';
import { ModuleScript } from '../../../site/ModuleScript';
import { registeredPage } from '../../../site/pages';

const page = registeredPage('rendez-vous.html');

export const metadata: Metadata = pageMetadata(page);

export default async function RendezVousPage() {
  return (
    <>
      <link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css" integrity="sha256-p4NxAoJBhIIN+hmNHrzRCf9tD/miZyoHS5obTRR9BMY=" crossOrigin="" precedence="page" />
      {await pageContent(page)}
      {/* Carte Leaflet : chargée avant le module de page, qui la pose dans #mikado-map. */}
      <script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js" integrity="sha256-20nQCchB9co0qIjJZRGuk2/Z9VM+kNiyxNV1lvTlZBo=" crossOrigin="" />
      <ModuleScript src="/pages/rendez-vous.js" />
    </>
  );
}
