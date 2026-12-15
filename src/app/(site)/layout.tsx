// Document commun des pages Next.js : même enveloppe que templates/layout.html et le même chrome
// qu'Express (lib/render/chrome.js → chromeParts). La page et le nonce viennent de src/proxy.ts.
import { headers } from 'next/headers';
import type { ReactNode } from 'react';
import { breadcrumb, chromeFor, contentTrail, storeJsonLd } from '../../site/legacy';
import { pageForRel } from '../../site/pages';
import { SiteHead } from '../../site/SiteHead';

export default async function SiteLayout({ children }: { children: ReactNode }) {
  const requestHeaders = await headers();
  const nonce = requestHeaders.get('x-nonce') ?? undefined;
  const page = pageForRel(requestHeaders.get('x-mikado-rel') ?? '');
  const chrome = page ? await chromeFor(page.rel) : null;
  const trail = page ? contentTrail(page.rel) : null;
  const crumbs = page && trail ? await breadcrumb(trail, page.path) : null;

  return (
    <html lang="fr">
      <head>
        {page?.storeJsonLd ? <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: storeJsonLd(page.storeJsonLd) }} /> : null}
        {page?.stylesheets.map((sheet) => <link key={sheet.href} rel="stylesheet" href={sheet.href} integrity={sheet.integrity} crossOrigin="" />)}
        <SiteHead nonce={nonce} />
        {crumbs ? <script type="application/ld+json" id="navigation-breadcrumb" dangerouslySetInnerHTML={{ __html: crumbs.jsonLd }} /> : null}
      </head>
      <body className={chrome?.nonHero ? 'has-topnav' : undefined}>
        <div id="site-header" dangerouslySetInnerHTML={{ __html: chrome?.header ?? '' }} />
        {children}
        <div id="site-footer" dangerouslySetInnerHTML={{ __html: chrome?.footer ?? '' }} />
        {chrome ? <script type="application/json" id="site-data" dangerouslySetInnerHTML={{ __html: chrome.siteDataJson }} /> : null}
      </body>
    </html>
  );
}
