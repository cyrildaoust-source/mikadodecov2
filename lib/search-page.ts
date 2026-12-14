// Page de recherche rendue par le serveur : le gabarit du catalogue, sans ses scripts, avec les
// résultats déjà rendus et leurs données pour v3/search-page.js.
export type SearchView<Data, Card> = {
  searchContent(data: Data, renderCard: Card): string;
};

export function renderSearchPage<Data, Card>(html: string, data: Data, view: SearchView<Data, Card>, renderCard: Card): string {
  return html.replace('<html lang="fr">', '<html lang="fr" data-search-page>')
    .replace('<body>', '<body class="has-topnav">')
    .replace(/<script>[\s\S]*?<\/script>/g, '')
    .replace(/<main id="contenu">[\s\S]*?<\/main>/, () => `<main id="contenu" class="search-page">${view.searchContent(data, renderCard)}</main>`)
    .replace(/<script type="module"(?: src="\/pages\/produits\.js")?>[\s\S]*?<\/script>/, () => `<script type="application/json" id="search-initial">${JSON.stringify(data).replace(/</g, '\\u003c')}</script><script type="module" src="/search-page.js"></script>`);
}
