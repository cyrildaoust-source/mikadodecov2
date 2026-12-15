# ADR 0020 — Migration vers TypeScript, Next.js et React, page par page

Date : 14 décembre 2026. Statut : accepté, étapes 1 et 2 faites, étape 3 commencée.

## Contexte

Le site est un serveur Express en JavaScript (≈ 15 000 lignes, 30 pages) qui assemble des fragments HTML (ADR 0012), pose une CSP par nonce (ADR 0004), réécrit les assets hachés (ADR 0010) et répond en markdown aux agents. Cyril a demandé le 14 décembre 2026 de passer le site en TypeScript, Next.js et React (« TYPE SCRIPT NEXT.JS REACT »). Réécrire tout d'un coup bloquerait la prod plusieurs semaines et ferait perdre des règles (SEO, CSP, délais, panier) qui ne vivent que dans le code.

## Décision

- **Next.js 16 (App Router), React 19, TypeScript strict** dans le même dépôt. Vercel construit le projet en Next.js (`vercel.json` → `framework: "nextjs"`).
- **Express en repli** : toute URL que Next ne sert pas (aucune page de `src/app`, aucun fichier de `public/`) va à `src/pages/api/legacy.ts`, qui passe la requête à `app.js` sans y toucher (`next.config.ts`, réécriture `fallback`). Les réponses d'Express sont identiques à celles d'avant (statut, en-têtes, CSP, corps), vérifié URL par URL.
- **Une page migrée** se déclare à trois endroits, contrôlés par `tests/next-pages.test.cjs` : `data/pages.manifest.json` (`"next": true`, `ssr: false`, sitemap inchangé), `src/site/pages.ts` (titre, description, JSON-LD), `matcher` de `src/proxy.ts`. Sa page vit dans `src/app/(site)/<fichier>/page.tsx` ; son ancien fragment `v3/` est supprimé.
- **Mêmes règles que les pages d'Express** : le proxy pose la CSP de `lib/csp.js` avec un nonce par requête (Next le reporte sur ses scripts) et envoie les agents qui préfèrent `text/markdown` vers `src/pages/api/agents.tsx` (même conversion `htmlToMarkdown`). Le layout `src/app/(site)/layout.tsx` rend le même `<head>` que `templates/layout.html` et le même chrome (`chromeParts` de `lib/render/chrome.js`). Le code de `lib/` reste la source unique : `src/site/legacy.ts` en est le pont typé.
- **Modules navigateur** : la page charge toujours son module de `v3/pages/` (`<ModuleScript src="/pages/contact.js" />`) pour le chrome (`initShell`) et la mesure (`tracking.mjs`, une instance par page). Un composant React signale un événement de mesure par `mikado:track`.
- **Build** : `npm run build` = `scripts/build.mjs` (statiques et assets hachés, désormais dans `public/` au lieu de `dist/`) puis `next build`. `npm start` lance Next ; `npm run start:legacy` lance Express seul.

## Étapes

1. Fait : socle Next.js, repli Express, CSP, page de contact en React.
2. Les modules de `lib/` en TypeScript, en commençant par ceux que les pages Next importent (`chrome`, `navigation`, `store`, `assets`, `csp`).
3. Fait pour les pages de contenu : studio, matières, rendez-vous (formulaire en composant React, carte Leaflet dans `v3/pages/rendez-vous.js`) et les quatre pages légales (onglets des CGV en composant React), avec leurs alias `/about` et `/privacy` réécrits par `src/proxy.ts`. Le contenu de chaque page vit dans `src/site/PageContent.tsx`, partagé avec l'extrait markdown des agents. Marques et designers suivent : leurs grilles (cartes de marque, grandes cartes et annuaire A-Z) sont rendues par le serveur dans des blocs `dangerouslySetInnerHTML`, parce que leurs modules de `v3/pages/` les redessinent sans React quand les données manquent ; `/marques.html?collection=` est redirigé par `src/site/redirects.ts`. Le nuancier Fermob aussi : nuancier complet et couleurs écrits par le serveur, interactions dans `v3/pages/nuancier-fermob.js`. Les balises `<link>` propres à une page (préconnexion, feuille de style avec `precedence`, `<Stylesheet>` pour une feuille de `v3/`) sont écrites dans sa `page.tsx` ; React les place dans le `<head>`, avant la feuille commune. Restent l'accueil, familles, catalogue, fiche produit, sélection et les pages d'erreur.
4. Le chrome (en-tête, pied, tiroir) en composants React, puis les modules de `v3/`.
5. Retrait d'Express quand plus aucune URL ne passe par lui.

## Conséquences

- `Vary: Accept` n'est pas posé sur les pages Next (Next réécrit `Vary`) ; leur `Cache-Control: public, max-age=0, must-revalidate` empêche déjà le CDN de servir le HTML à un agent ou l'inverse.
- Une page Next pèse plus lourd (charge utile React) ; à surveiller sur Lighthouse quand les grosses pages migreront.
- `tsc` (`npm run typecheck`) contrôle `src/` en mode strict ; la CI le joue avec `npm run check` et `npm test`.
