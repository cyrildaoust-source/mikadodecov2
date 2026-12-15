---
name: verifier-panier
description: Vérifie formellement le panier du site (aperçu des remises, quantités, plafond des promotions, délai et retrait annoncés) après une modification de v3/cart.mjs, du tiroir, de la page sélection, de lib/delivery-estimate.ts ou de lib/lead-time.ts. À lancer avant toute PR qui touche ces fichiers.
---

# Vérifier le panier

Deux vérifications gardent les promesses du panier. Détails, bornes et bugs déjà trouvés :
`verification/panier/README.md`.

1. `verification/panier/Apercu.tla` (TLA+) : la remise affichée est celle que Shopify a calculée pour le panier
   affiché, ou aucune ; au calme, la dernière réponse réussie est affichée.
2. `verification/panier/panier.check.mjs` (vrai code, grille exhaustive) : quantités de 1 à 99, une ligne par
   variante, article en promotion jamais au-delà de son stock, panier toujours accepté par le paiement, empreinte
   `cartKey` exacte, « 2–3 jours » et « prêt sous 24 h » seulement si tout est en stock, délai le plus long pour
   l'envoi groupé, délai jamais plus court que la marque.

## La modification touche-t-elle le code vérifié ?

Couverture, confirmée au commit `2ce2d89` :

| Fichier | Fonctions | Vérification |
| --- | --- | --- |
| `v3/cart.mjs` | `createCartPreview`, `cartKey`, `previewFor` | Apercu.tla, panier.check.mjs (empreinte), tests/cart-preview-order.test.mjs (rejeu des chemins TLC) |
| `v3/cart.mjs` | `readCart`, `addToCart` (dont `cart:full`), `setCartQty`, `removeFromCart`, `removeFromCartAt`, `cartQty`, `cartCount`, `lineCap`, `MAX_QTY`, `MAX_LINES` | panier.check.mjs |
| `v3/cart-drawer.mjs` | `render`, abonnement `cart:change`, boutons + et − | Apercu.tla (`Affiche`), panier.check.mjs (gestes) |
| `v3/pages/selection.js` | `render`, `schedulePreview`, saisie de quantité, boutons + et − | Apercu.tla, panier.check.mjs |
| `v3/pages/produit.js` | ajout (`max`), `isPromo` | panier.check.mjs (geste « fiche ») |
| `v3/product-card.mjs`, `v3/product-grid.mjs` | `data-max` | panier.check.mjs (geste « carte »), tests/panier-promotion.test.mjs |
| `lib/catalog-filters.ts` | `variantPresentation` (`cartMax`) | tests/panier-promotion.test.mjs |
| `lib/delivery-estimate.ts` | `normalizeItems`, `estimateDelivery` | panier.check.mjs |
| `lib/lead-time.ts` | `leadTimeFor`, `parse`, `longest`, `pickupFor`, `longestPickup` | panier.check.mjs |

Pour voir si le code couvert a changé depuis : `git diff 2ce2d89 -- v3/cart.mjs v3/cart-drawer.mjs v3/pages/selection.js v3/pages/produit.js v3/product-card.mjs v3/product-grid.mjs lib/catalog-filters.ts lib/delivery-estimate.ts lib/lead-time.ts`.
Un changement de `data/lead-times.json` (marges, fêtes) est couvert sans rien modifier : relancer suffit.

## Lancer

```sh
bash verification/panier/verifier.sh            # TLC + contrôle, < 5 s
SANS_TLC=1 bash verification/panier/verifier.sh  # sans Java : le contrôle seul (aussi dans npm test)
```

TLC vient de `tla2tools.jar` 1.7.4, téléchargé une fois dans `~/.cache/mikado-verification` (empreinte contrôlée),
avec Java 11 ou plus. Résultat attendu, trois lignes :
`Apercu : … aucune règle cassée`, `ApercuAvant : … (attendu)`, `Panier : … aucune règle cassée`.

## Lire un échec

- **TLC (`Apercu`)** : lire le chemin avec la skill pstack `/statechart`, qui le raconte en étapes. Une violation de
  `PasDePerte` après un changement du tiroir signifie souvent qu'une réponse valable est jetée.
- **`ApercuAvant` ne casse plus** : le modèle a perdu la capacité de voir le bug d'origine (règle affaiblie ou action
  modifiée pour les deux versions). Remettre le modèle d'aplomb, ne pas retirer ce contrôle.
- **`panier.check.mjs`** : il imprime la règle cassée, la suite de gestes depuis le panier de départ, et le panier.
  Rejouer la suite dans le navigateur (`npm start`, localStorage `mikado_v3_cart`) confirme le bug.

## Vrai bug ou erreur de modèle ?

`panier.check.mjs` appelle le vrai code : une casse est un vrai bug, sauf si la règle elle-même ne correspond plus à
une décision de Cyril (par exemple un nouveau plafond de quantité côté serveur) ; dans ce cas, changer la règle avec
la décision citée. Pour `Apercu.tla`, comparer chaque étape du chemin avec le tableau du README : si une étape ne
peut pas arriver dans le code (deux rappels fusionnés, une garde absente du modèle), c'est le modèle à corriger ;
sinon, écrire le même enchaînement en test contre le vrai `createCartPreview`, sur le modèle de
`tests/cart-preview-order.test.mjs` (`fetch` simulé dont le test choisit l'ordre des réponses), puis corriger le code.
Le modèle ne lit pas le code : une modification du tiroir ou de la page sélection qui retire `previewFor` de
`render()` ne fait rien casser toute seule. Relire le tableau du README à chaque changement de ces fichiers.

## Après un changement voulu

Mettre à jour le modèle ou les gestes de `panier.check.mjs` pour qu'ils décrivent le nouveau code, relancer, puis
remplacer `2ce2d89` ci-dessus par le commit de main où tu as confirmé que les deux vérifications décrivent le code. Ne
l'avance jamais sans avoir relu les fonctions de la table. Pour remettre en ligne une vérification restée en
retard sur plusieurs changements, la skill pstack `/maintain-formal-verification-skill` donne la marche.
