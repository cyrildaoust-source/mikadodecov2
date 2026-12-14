import type { Metadata } from 'next';
import { ORIGIN } from './legacy';
import type { NextPage } from './pages';

const OG_DEFAULT_IMAGE = '/images/og-default.jpg';

// Mêmes balises que lib/render/layout.js (renderPage) pour une page indexable.
export function pageMetadata(page: NextPage): Metadata {
  const url = ORIGIN + page.path;
  const image = { url: ORIGIN + OG_DEFAULT_IMAGE, width: 1200, height: 630 };
  return {
    metadataBase: new URL(ORIGIN),
    title: page.title,
    description: page.description,
    alternates: { canonical: url },
    icons: {
      icon: [{ url: '/favicon.ico', sizes: '32x32' }, { url: '/favicon.svg', type: 'image/svg+xml' }],
      apple: '/apple-touch-icon.png',
    },
    openGraph: {
      type: 'website',
      siteName: 'Mikado Deco',
      locale: 'fr_BE',
      title: page.title,
      description: page.description,
      url,
      images: [image],
    },
    twitter: {
      card: 'summary_large_image',
      title: page.title,
      description: page.description,
      images: [image.url],
    },
  };
}
