# Vérification formelle du panier

Deux vérifications, lancées par `bash verification/panier/verifier.sh` (moins de 5 s). La seconde tourne aussi
dans `npm test` (`tests/verification-panier.test.cjs`).

## 1. Aperçu des remises : `Apercu.tla` (TLA+, TLC)

**Règle.** La remise affichée dans le tiroir et sur la page sélection est celle que Shopify a calculée pour le
panier affiché, ou aucune (totaux locaux avant remise). Et rien ne se perd : au calme, si la dernière requête a
réussi, sa remise est affichée.

**Préjudice évité.** Un client retire l'article remisé ou change une quantité ; la réponse de l'ancienne requête
arrive ensuite et le site affiche « Vous économisez 40 € » et un total réduit pour un panier qui n'y a plus droit.

**Pourquoi TLA+.** La question est l'ordre des événements (clics, minuterie de 500 ms, réponses réseau dans
n'importe quel ordre, échecs 429). Un vérificateur de modèle parcourt tous ces ordres ; un test n'en essaie qu'un.

**Ce que modélise chaque action** (un rappel du navigateur = une action, le navigateur n'en exécute qu'un à la fois) :

| Action TLA+ | Code |
| --- | --- |
| `Changer(c)` | `writeCart` → `cart:change` → `schedule()` (`v3/cart.mjs`, `v3/cart-drawer.mjs`, `v3/pages/selection.js`) |
| `Expirer` | rappel du `setTimeout` de `createCartPreview` : `++seq`, panier vide → `onUpdate(null)`, sinon `fetch` |
| `Reussir(r)` | réponse 200 : gardée si `mySeq === seq`, avec `key = cartKey(panier envoyé)` |
| `Echouer(r)` | réponse en erreur : `onUpdate(null)` si `mySeq === seq` |
| `Affiche` | `previewFor(lastPreview, readCart())` dans `render()` |

**Bornes.** 4 contenus de panier (vide, A, B, AA : même article, autre quantité), 4 requêtes, toutes les
réponses en succès ou en échec, dans tous les ordres : 5 599 états. Le modèle confond deux paniers de même contenu ;
`panier.check.mjs` vérifie que `cartKey` les confond exactement de la même façon.

**Bug trouvé (corrigé).** Code d'avant (`ApercuAvant.cfg`, `Avant = TRUE`) :
1. le panier contient A, la minuterie part, la requête pour A est en vol ;
2. le client modifie le panier (B) ; la nouvelle minuterie n'a pas encore expiré, donc `seq` n'a pas bougé ;
3. la réponse pour A arrive avec le `seq` courant et devient `lastPreview` ;
4. `render()` affiche la remise de A sous le panier B, jusqu'à la réponse suivante, ou indéfiniment si elle échoue
   et qu'une requête plus ancienne répond après elle.

Variante du même défaut : un panier vidé n'incrémentait pas `seq`, la requête en vol répondait ensuite.
Correction : chaque réponse porte l'empreinte du panier qu'elle a calculé (`cartKey`) et `render()` ne l'affiche
que sur ce panier (`previewFor`) ; un panier vidé incrémente `seq`. La page sélection utilise maintenant le même
`createCartPreview` que le tiroir au lieu de sa copie.

**Peut casser.** `verifier.sh` exige que `ApercuAvant` casse `AffichageFidele` à chaque lancement. `PasDePerte` a
été vue casser en inversant le test `r.s = seq` de `Reussir`.

## 2. Panier et délais sur le vrai code : `panier.check.mjs` (contrôle exhaustif borné)

Aucun vérificateur ne tourne sur ce JavaScript ; le contrôle appelle donc les vraies fonctions sur toutes les
entrées d'une grille.

**Panier (`v3/cart.mjs`).** Toutes les suites de 6 gestes réels (ajout depuis la fiche ou une carte, + et − du
tiroir, saisie sur la page sélection, retraits), depuis 6 paniers enregistrés dont ceux qu'ont pu laisser les
anciennes versions, dont un panier de 49 articles et un ancien de 60 : 10 190 paniers distincts. Règles :
- quantité entière de 1 à 99 sur chaque ligne ;
- un article en promotion ne dépasse jamais son stock (`max`) ;
- une ligne par variante ;
- `normalizeItems` (`lib/delivery-estimate.js`), la validation de `POST /api/cart/create`, accepte le panier ;
- le badge compte les articles ;
- 50 lignes au plus (la borne du paiement) ; un ajout refusé parce que le panier est plein déclenche `cart:full`,
  qui ouvre le tiroir avec une explication.

**Bugs trouvés (corrigés).**
- *Paiement refusé.* Fiche : ajouter 10 chaises, puis page sélection : saisir 100, ou dix ajouts de 10 depuis la
  fiche. Le panier gardait 100 et plus ; le serveur refuse au-delà de 99 et le client lisait « Le paiement n'a pas pu
  démarrer », sans moyen de comprendre. Correction : `MAX_QTY = 99` appliqué par `addToCart`, `setCartQty` et `readCart`.
- *Promotion au-delà du stock.* La fiche plafonnait l'ajout au stock, mais le + du tiroir et la saisie de la page
  sélection ne le savaient pas : 2 lampes en promotion (stock 3), puis + et + donnent 4. Correction : la ligne garde
  `max` (stock posé par la fiche et par la carte, `data-max`) et toutes les écritures le respectent.
- *Promotion reconnue sur de mauvaises balises.* La fiche cherchait `promo`, `promotion` ou `sale` ; le contrat
  (`lib/promo-tags.js`) dit `promotion`, `alignement-concurrent`, `promo-marque-alignee`, `fin-de-serie-marque`.
  Une fin de série n'était donc pas plafonnée. Correction : `mapProduct` pose `promoTagged` avec la règle du contrat.
- *Anciens paniers.* Deux lignes de la même variante restaient deux lignes (aperçu compté deux fois). `readCart` les fusionne.
- *Panier de plus de 50 articles différents.* Le paiement le refusait sans explication. Le 51e ajout est refusé et
  le tiroir dit pourquoi ; le + du tiroir et de la page sélection se désactive au plafond (99 ou le stock).

**Empreinte (`cartKey`).** Pour 3 variantes et 3 quantités, deux paniers ont la même empreinte si et seulement si
ils ont le même contenu, quel que soit l'ordre des lignes.

**Délai et retrait (`lib/delivery-estimate.js`, `lib/lead-time.js`).** Paniers de 1 à 3 lignes (doublons compris)
sur 17 variantes (stock inconnu, 0, 1, 2 ; délai de marque en jours, en semaines, sur demande, métachamp en mois ;
carte cadeau), hors fêtes et pendant l'allongement des fêtes. Règles :
- « 2–3 jours » et « prêt sous 24 h » si et seulement si chaque article physique est en stock pour toute sa quantité ;
- l'envoi groupé annonce le délai le plus long, et un délai sur demande rend le retrait « à confirmer » ;
- le délai annoncé d'une fiche n'est jamais plus court que celui de la marque.

**Bug trouvé (corrigé).** Un métachamp « 2 à 3 mois » se lisait 8–12 semaines (un mois = 4 semaines) ; le site
annonçait 13 semaines, moins que les 3 mois de la marque (91,3 jours). Un mois compte maintenant 365,25 / 12 jours.

**Peut casser.** Avec l'ancien `v3/cart.mjs`, le contrôle s'arrête sur « quantité entière entre 1 et 99 »
(fiche : ajouter 10 chaises ; sélection : saisir 100 chaises). Avec l'ancien `parse`, sur « jamais plus court que la marque ».

## Hors champ

- Le prix des lignes vient de l'ajout (`price` en localStorage) ; seul Shopify fait foi au paiement.
- Le montant des remises (calcul de Shopify) et la route `POST /api/cart/preview` côté serveur.
- Deux onglets qui écrivent en même temps dans localStorage (le dernier écrit gagne).
