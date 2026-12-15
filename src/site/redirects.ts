// Redirections propres aux pages servies par Next.js, décidées avant la page (src/proxy.ts).
// Sans import : tests/family-pages.test.cjs le charge directement.

// Anciens liens du répertoire par famille (/marques.html?collection=<famille>) : retour à la famille,
// 302 comme le faisait Express. Le clic sur une carte marque mène directement au catalogue filtré.
export function marquesRedirect(pathname: string, params: URLSearchParams): string | null {
  if (pathname !== '/marques.html' || !params.has('collection')) return null;
  const values = params.getAll('collection');
  const [handle] = values;
  return values.length === 1 && handle !== undefined && /^[a-z0-9-]+$/.test(handle) ? '/collections/' + handle : '/marques.html';
}
