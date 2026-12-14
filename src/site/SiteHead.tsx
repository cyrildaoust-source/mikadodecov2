// Balises communes du <head>, reprises de templates/layout.html (le titre, la description,
// Open Graph, Twitter et le canonical viennent de `metadata`, voir src/site/metadata.ts).
import { assetHref } from './legacy';

const TYPEKIT_CSS = 'https://use.typekit.net/gqc3ska.css';
const TYPEKIT_FONT = 'https://use.typekit.net/af/912d1e/00000000000000007735bb33/31/l?primer=7cdcb44be4a7db8877ffa5c0007b8dd865b3bbc383831fe2ea177f62257a9191&fvd=n4&v=3';
// Feuilles chargées en media="print" basculées en "all", et images de repli notées avant shell.mjs.
const HEAD_SCRIPT = '(function(){for(var l of document.querySelectorAll(\'link[rel="stylesheet"][media="print"]\')){if(l.sheet){l.media="all"}else{l.addEventListener("load",function(){l.media="all"},{once:true})}}window.__imgErrors=[];document.addEventListener("error",function(e){var t=e.target;if(t&&t.tagName==="IMG"&&t.dataset.fallback){window.__imgErrors.push(t)}},true)})()';

export function SiteHead({ nonce }: { nonce: string | undefined }) {
  return (
    <>
      <link rel="preconnect" href="https://use.typekit.net" />
      <link rel="preconnect" href="https://p.typekit.net" crossOrigin="" />
      <link rel="stylesheet" href={TYPEKIT_CSS} media="print" />
      <noscript><link rel="stylesheet" href={TYPEKIT_CSS} /></noscript>
      <link rel="preload" as="font" type="font/woff2" crossOrigin="" href={TYPEKIT_FONT} />
      <link rel="preload" as="font" type="font/woff2" crossOrigin="" href="/fonts/cormorant-garamond-latin-600-normal.woff2" />
      <link rel="stylesheet" href={assetHref('/styles.css')} />
      <script id="mikado-head" nonce={nonce} dangerouslySetInnerHTML={{ __html: HEAD_SCRIPT }} />
    </>
  );
}
