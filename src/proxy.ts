// Pages servies par Next.js : négociation de contenu et CSP, comme Express le fait pour les siennes.
// - Un agent qui préfère text/markdown reçoit l'extrait markdown (src/pages/api/agents.ts).
// - Un navigateur reçoit la page React avec un nonce CSP propre à la requête (lib/csp.js).
import Negotiator from 'negotiator';
import { NextResponse, type NextRequest } from 'next/server';
import { cspHeader, newNonce } from './site/csp';
import { pageForAlias, pageForPath } from './site/pages';
import { marquesRedirect } from './site/redirects';

// Même cache qu'Express pour ses pages. `Vary: Accept` n'est pas repris : Next réécrit Vary sur ses
// pages, et max-age=0 sans s-maxage interdit déjà au CDN de servir l'une pour l'autre.
const PAGE_HEADERS = {
  'Cache-Control': 'public, max-age=0, must-revalidate',
} as const;

function wantsMarkdown(accept: string | null): boolean {
  const negotiator = new Negotiator({ headers: { accept: accept ?? undefined } });
  return negotiator.mediaType(['text/html', 'text/markdown']) === 'text/markdown';
}

export function proxy(request: NextRequest): NextResponse {
  const redirect = marquesRedirect(request.nextUrl.pathname, request.nextUrl.searchParams);
  if (redirect) return NextResponse.redirect(new URL(redirect, request.url), 302);

  const alias = pageForAlias(request.nextUrl.pathname);
  const page = pageForPath(request.nextUrl.pathname) ?? alias;
  if (!page) return NextResponse.next();

  if (wantsMarkdown(request.headers.get('accept'))) {
    const target = new URL('/api/agents', request.url);
    target.searchParams.set('page', page.rel);
    return NextResponse.rewrite(target);
  }

  const nonce = newNonce();
  const policy = cspHeader(nonce);
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set('x-nonce', nonce);
  requestHeaders.set('x-mikado-rel', page.rel);
  // Next lit le nonce dans cet en-tête de requête et le pose sur ses propres scripts.
  requestHeaders.set('Content-Security-Policy', policy);

  // Alias (/about) : la page servie à cette adresse, sans redirection (comme Express le faisait).
  const response = alias
    ? NextResponse.rewrite(new URL(page.path, request.url), { request: { headers: requestHeaders } })
    : NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set('Content-Security-Policy', policy);
  for (const [name, value] of Object.entries(PAGE_HEADERS)) response.headers.set(name, value);
  return response;
}

export const config = {
  matcher: ['/contact.html', '/studio.html', '/materiaux.html', '/rendez-vous.html', '/mentions-legales.html', '/conditions-generales-de-vente.html', '/politique-cookies.html', '/politique-et-vie-privee.html', '/marques.html', '/designers.html', '/nuancier-fermob.html', '/about', '/privacy'],
};
