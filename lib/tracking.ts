// Réglages de mesure (data/tracking.json) : identifiants publics transmis au navigateur dans #site-data.
// Les variables d'environnement GA4_ID, GOOGLE_ADS_ID, META_PIXEL_ID remplacent le fichier (Preview).
import file from '../data/tracking.json' with { type: 'json' };

export type GoogleAds = { id: string; leadLabel: string; addToCartLabel: string; beginCheckoutLabel: string };

export type TrackingConfig = {
  version: number;
  ga4: string;
  googleAds: GoogleAds;
  metaPixel: string;
  enabled: boolean;
  demo?: true;
};

type Env = Readonly<Record<string, string | undefined>>;

export function trackingConfig(env: Env = process.env): TrackingConfig {
  const ads = { ...file.googleAds, ...(env.GOOGLE_ADS_ID ? { id: env.GOOGLE_ADS_ID } : {}) };
  const ids = {
    version: Number(file.consentVersion) || 1,
    ga4: String(env.GA4_ID || file.ga4 || '').trim(),
    googleAds: { id: String(ads.id || '').trim(), leadLabel: ads.leadLabel || '', addToCartLabel: ads.addToCartLabel || '', beginCheckoutLabel: ads.beginCheckoutLabel || '' },
    metaPixel: String(env.META_PIXEL_ID || file.metaPixel || '').trim(),
  };
  const cfg: TrackingConfig = { ...ids, enabled: Boolean(ids.ga4 || ids.googleAds.id || ids.metaPixel) };
  // Préversion sans identifiants : le bandeau s'affiche pour validation, mais aucune balise n'est chargée.
  if (!cfg.enabled && env.VERCEL_ENV === 'preview') return { ...cfg, enabled: true, demo: true, ga4: 'G-DEMO', googleAds: { ...cfg.googleAds, id: 'AW-DEMO' }, metaPixel: 'DEMO' };
  return cfg;
}
