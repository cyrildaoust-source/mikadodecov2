// Mesure depuis un composant React : un événement DOM que le module de page relaie à
// v3/tracking.mjs, pour garder une seule instance du consentement et des balises par page.
export const TRACK_EVENT = 'mikado:track';

export type TrackDetail = {
  readonly name: 'generate_lead';
  readonly data: { readonly form: string };
};
