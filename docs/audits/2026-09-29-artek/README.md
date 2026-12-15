# Audit de la marque Artek — 29 septembre 2026

Audit complet de la marque Artek sur Mikado Deco, produit par produit et variante par variante : photos, variantes, prix, tags, métachamps, textes, SEO, classement, canaux, logistique et rendu public. Le même jour, avec l'accord du propriétaire, les corrections ont été appliquées dans Shopify et sur le site, en deux lots.

Décisions du propriétaire :
- **Montrer ce qu'on a** pour les coloris et combinaisons simples (Rival, Karuselli, Zebra).
- **Kiki et lit 710 vendus par classe de tissu Artek** : ce sont des achats sur devis ou en caisse. La structure par classe (F40 à F200, L40 et L60, sans housse) est conservée, et les photos sont présentées comme des exemples de revêtement.
- **Un produit arrêté chez Artek ne doit pas être en vente en ligne.** Le tissu H55 et le miroir 124° sont donc retirés des canaux en ligne ; ils restent disponibles en caisse.

## Fichiers

- [rapport.md](rapport.md) : les 26 constats critiques, les constats de marque, puis une fiche par produit (162) avec la référence Artek, un verdict et les constats avec leur statut.
- [constats.csv](https://github.com/cyrildaoust-source/mikadodecov2/blob/9ef53a900c04e5b06cfdcd04e10521830d71b71c/docs/audits/2026-09-29-artek/constats.csv) : les 2 627 constats avec leur statut en fin de journée (corrigé, partiel, à faire), la preuve et la correction.
- [produits.csv](https://github.com/cyrildaoust-source/mikadodecov2/blob/9ef53a900c04e5b06cfdcd04e10521830d71b71c/docs/audits/2026-09-29-artek/produits.csv), [variantes.csv](https://github.com/cyrildaoust-source/mikadodecov2/blob/9ef53a900c04e5b06cfdcd04e10521830d71b71c/docs/audits/2026-09-29-artek/variantes.csv), [photos.csv](https://github.com/cyrildaoust-source/mikadodecov2/blob/9ef53a900c04e5b06cfdcd04e10521830d71b71c/docs/audits/2026-09-29-artek/photos.csv) : état initial. Les numéros de photos (#n) cités dans le rapport renvoient à cet état.
- [reference-artek.csv](https://github.com/cyrildaoust-source/mikadodecov2/blob/9ef53a900c04e5b06cfdcd04e10521830d71b71c/docs/audits/2026-09-29-artek/reference-artek.csv) : nom officiel, créateur, année, « Made in », matières, dimensions et variantes Artek, relevés pour chaque produit.
- [preuves/](preuves) et [preuves/apres/](preuves/apres) : planches-contacts avant et après correction, et captures du site en ligne.

## Résultat

| | Avant | Après |
| --- | ---: | ---: |
| Constats critiques | 26 | 0 ouvert : 16 corrigés, 9 acceptés (Kiki et lit 710 vendus par classe, sur devis), 1 réglé par le retrait du H55 |
| Constats élevés | 368 | 106 à faire, 3 partiels |
| Contrôles automatiques (mêmes règles avant et après) | 1 668, dont 210 élevés | 838, dont 93 élevés (y compris les alertes attendues : H55 et miroir hors du site, classes Kiki conservées) |

Informations renseignées :

| Donnée | Avant (160 actives) | Après (162 actives) |
| --- | ---: | ---: |
| Créateur | 138 | 150 |
| Année | 64 | 140 |
| Dimensions | 42 | 119 |
| Matière | 24 | 105 |
| Usage | 108 | 162 |
| Origine | 109 | 149 |

Le nombre de fiches actives passe de 160 à 162 : le matelas et les coussins du lit 710 sont publiés, vendus par classe de tissu. Le tissu H55 reste actif en caisse uniquement.

## Corrections appliquées

Toutes les modifications Shopify ont été précédées d'une sauvegarde. L'état complet d'origine est conservé dans l'espace de travail (`.context/artek-audit/backups/`, non versionné). Aucun fichier de la médiathèque n'a été supprimé : les photos retirées d'une fiche restent disponibles. Aucune commande ne contenait les variantes supprimées. Aucun stock ni statut de commande n'a été touché.

### Photos

- **11 fiches dont des variantes montraient une autre finition** : console Kaari REB006, table Kaari REB004, tables Aalto 90A et 81B, suspension A330S, lampadaire A811, chaise Rival, fauteuil Domus rembourré, tabouret de bar Atelier H75, tabouret de bar 64 H65, table pliante DL81C.
  - La bonne photo déjà présente a été reliée, ou une photo officielle Artek importée. Toutes ont été revérifiées à l'œil.
  - Pour la REB004, deux finitions sont illustrées par la photo Artek du Ø 80 cm de même finition : Artek ne publie pas le Ø 110 dans ces finitions.
  - Le fichier de la médiathèque « Rival…3D-knit-light-grey-cream_web.jpg » contient en réalité du cuir caramel (erreur à l'import) ; la bonne photo a été importée.
- **Galeries : 49 photos retirées ou déplacées**
  - éditions non vendues : banc 153B Kivet et Seireeni, lampadaire A810 Helsinki ;
  - tables enfant et chambres d'enfant sur les tables adultes ;
  - finitions non proposées (tabouret rose, Lukki beige, banc 167 cuir noir, Kiki linoléum, Tea Trolley 901 claire) ;
  - autre modèle au premier plan (fauteuil 402 sur la fiche 401) ;
  - doublon et fauteuil seul sur la fiche du repose-pieds Karuselli ;
  - ambiances de Domus rembourrées déplacées vers la bonne fiche, pot du petit modèle déplacé sur sa fiche.
- **Textes alternatifs** : 146 photos de variantes reprennent « produit — finition ». 426 photos d'ambiance ont reçu une description de ce qu'elles montrent, rédigée après examen de chaque image. Les fichiers partagés entre fiches n'ont pas été modifiés.

### Revêtements et gammes

- **Kiki** (fauteuil, canapés 2 et 3 places, bancs 1, 2 et 3 places) : les 8 classes de prix Artek sont conservées (tissus F40 à F200, cuirs L40 et L60), avec leurs prix, coûts et SKU d'origine.
  - Un premier passage les avait remplacées par des coloris photographiés. Il a été annulé à la demande du propriétaire, et les fiches sont revenues à l'identique.
  - La description explique les classes (par exemple Vitra Aura en F80, Kvadrat Hallingdal en F140, cuirs Sørensen Prestige en L40 et Elegance en L60).
  - Elle précise que les photos montrent un exemple de revêtement, et que le tissu et sa couleur se choisissent sur devis ou en boutique.
  - Les textes alternatifs le disent aussi (« exemple en tissu Aura 07 vert chasseur »).
  - Les photos officielles Artek en haute définition sont conservées pour les tissus des bancs.
- **Lit de repos 710** : le matelas et les coussins de dossier sont publiés, vendus par classe (sans housse, F40 à F200) comme à l'origine. Les photos du lit en Hallingdal 65 bleu et gris servent d'exemple. La fiche du cadre indique « cadre seul » et renvoie vers eux. Leur coût d'achat reste à saisir.
- **Tissu H55** : absent des textiles d'artek.fi et des 304 produits de la boutique officielle Artek, il est considéré comme arrêté. Il est retiré du site, de l'Online Store et de Facebook & Instagram, et reste disponible en caisse uniquement.
- **Miroir 124°** : il n'a pas de page produit sur artek.fi, n'apparaît ni dans les 94 produits de son catalogue ni dans sa boutique officielle, et le « 124° » était un espace éphémère d'Artek à Stockholm en 2017. Il est retiré de la vente en ligne (stock à zéro) et reste disponible en caisse.
- **Tables enfant** : l'audit se trompait sur ce point. La boutique officielle Artek vend bien les 80A, 80B, 80C, 81A, 81B, 81C et 90A enfant, au même prix que les tables adultes (sauf la 80C, 9 € moins chère chez Artek). Chaque fiche porte les photos officielles de son propre modèle ; les 80A et 81B se ressemblent parce qu'Artek utilise des visuels presque identiques pour ces deux tables de 120 cm. Rien à corriger.
- **Chaise Rival** : chaque variante indique son piètement photographié (asphalte ou bouleau naturel). Les combinaisons non vendues sont sorties de la galerie.
- **Karuselli et gamme Zebra** : le coloris vendu est indiqué (coque blanche et cuir noir ; noir/blanc).

### Informations fausses et données complétées

**Créateurs**
- Applique A910 : n'est plus attribuée à Alvar Aalto (Artek : « design Artek »).
- Zebra : « par Aino Aalto » retiré (motif anonyme).
- Tag `alvar-aalto` retiré de 8 affiches d'autres créateurs, de la sangle et des patins.
- Créateurs ajoutés : TSTO, Elissa Aalto (H55), Daniel Rybakken (miroir 124°), Bouroullec (Rivi), Alvar Aalto (Siena).

**Années**
- Aslak : 1958. A330S : 1937.
- 72 années ajoutées.

**Origines, selon le « Made in » Artek**
- Tables Aalto adultes et enfant : Finlande ; Finlande ou Allemagne pour les plateaux plaqués bouleau.
- Gamme Kaari : Allemagne et Pologne.
- A440 : Finlande et Pologne.
- Tables basses Kiki : Hongrie et Danemark.
- 25 autres origines ajoutées.

**Données complétées**
- 77 dimensions et 81 matières.
- Usage « Intérieur » sur toutes les fiches, selon le guide d'entretien Artek.
- Les valeurs marquées « à confirmer » n'ont pas été saisies.

**Libellés (136 sur 58 fiches)**
- Tabouret 60 et E60 : « Verni naturel / laqué orange », etc. pour l'assise seule laquée.
- Tables Aalto : « Lamifié blanc » et « Linoléum noir » harmonisés ; noyer « pieds bouleau, plateau placage chêne ».
- DL81C : « Linoléum bicolore argile/noyer », etc.
- Kaari : « Chêne laqué noir » ; références REB sur les étagères.
- Tea Trolley 901 : « Bouleau verni / plateaux…, roues blanches », et « Version Hella Jongerius ».
- Kiila, Mademoiselle (« Teinté noir »), tables basses Kiki.
- Luminaires : anneau, câble, « thermolaqué ».
- Objets et outils traduits : Secrets of Finland, cartes postales, outils d'architecte, patins.
- Bancs 153 : doublon de finition fusionné, plateau « Plein ».

**Types et titres**
- Tea Trolley → Desserte.
- Bar Stool 64 et Atelier sans dossier → Tabouret de bar.
- Fauteuil 43 → Chaise longue 43.
- Porte-revues Kanto ; lit de repos 710 « cadre seul » ; titres traduits.

**Textes**
- 27 descriptions corrigées :
  - banc 153B (décrivait l'édition Marimekko) ;
  - hauteurs des tabourets de bar ;
  - Kori (socle en zinc) ;
  - anneaux des A110 et AMA500 (acier laitonné) ;
  - Kiki (plateau HPL) ;
  - tissus au mètre ;
  - housses (garnissage vendu séparément) ;
  - Rope (patins) ;
  - miroir 124°, H55, Secrets of Finland, sangle (lien vers le guide Artek)…
- 37 textes SEO corrigés : mots anglais, années, longueur.

**Tags**
- 260 tags retirés : références anglaises, codes, recopies de libellés, « idee-cadeau » sur les pièces à plus de 1 000 €.
- 30 tags de décennie ajoutés.
- Conservés : les tags lus par le site (filtres, menu, créateurs, règles de collections).

**Divers**
- Poids de 3 g remis à 0.

### Classement et page marque

- Le paravent n'est plus dans Jardin (règle « Parasols & ombrages ») ; il rejoint Décoration avec les deux autres paravents d'intérieur (String, Serax).
- Types ajoutés aux règles du menu : Affiche, Housse de coussin, Étagère murale, Console, Porte-parapluie, Plafonnier. Cela concerne aussi 8 étagères murales d'autres marques.
- Produits Artek visibles par famille, vérifiés en ligne : Décoration 6 → 20, Rangement 8 → 14, Luminaires 19 → 20, Jardin 1 → 0.
- Collection « Alvar Aalto » : basée sur le tag créateur et les vases Aalto (42 → 89 produits, sans la verrerie d'Aino Aalto).
- Collection de travail « Claude — Modifs 2026-05-16 » dépubliée.
- Page marque Artek : présentation (fondation en 1935), SEO et alt de l'image.

### Code du site (PR #143 et #144)

- `v3/designers-data.json` : pages créateurs Ilmari Tapiovaara, TAF Studio, Yrjö Kukkapuro, Konstantin Grcic et Daniel Rybakken. Leurs noms deviennent cliquables sur les fiches. Artek est ajouté aux marques d'Alvar et Aino Aalto, d'Eero Aarnio et des Bouroullec.
- `v3/mega-menu-brands.json` : sous-entrées Artek remises sur des tags existants. Elles ne sont pas affichées par le menu actuel.

### Vérifications

- `node --test tests/*.test.*` : 170 réussis, 1 ignoré, 0 échec, dont les suites familles, tables et caractéristiques.
- Site en production, sans erreur console, contrôlé sur ordinateur (1440 px) et sur mobile (390 et 360 px) :
  - page créateur Tapiovaara ;
  - page marque Artek ;
  - canapé Kiki 3 places ;
  - console REB006, tabouret H75, table 90A.
- Aucun débordement horizontal.
- `scripts/detect-eyebrows.cjs` : aucun surtitre, ni sur les pages standard ni sur les pages Artek modifiées.
- La preview Vercel étant protégée par authentification, le contrôle visuel des pages créateurs a été fait sur la production, juste après la fusion.

## Ce qui reste à faire

### Décisions du propriétaire

1. **19 fiches sans rubrique du menu** : tissus au mètre et coupons, sacs, pochettes, sangle, patins, cartes postales, outils d'architecte, céramiques Secrets of Finland, lit de repos 710 et son matelas. Il faut soit créer des rubriques (« Sacs & pochettes », « Tissus & mercerie », « Papeterie »), soit les laisser sur la seule page Artek.
2. **Secrets of Finland et outils d'architecte** : faut-il un produit par objet, comme chez Artek ? Aujourd'hui, une seule fiche par collection.

### À confirmer avec Artek

- Dimensions non saisies :
  - chaises 65, 66, 68, 69, 611, Domus, Aslak, Lukki, Atelier, Rope, Rival (largeur et profondeur incertaines) ;
  - Tupla, REB007, Buffet 250, AMA500, Kori lampadaire et lampe de table, applique A330S, lit 710, repose-pieds Karuselli.
- Libellés à vérifier : A811 (laiton ou acier nickelé), accoudoirs du Fauteuil 45.
- Coût d'achat du matelas et des coussins du lit 710.

### Données fournisseur

- Poids d'expédition : manquants sur la quasi-totalité des variantes, ce qui bloque la grille de livraison au poids.
- Codes EAN et codes douaniers.
- Données électriques des 15 luminaires qui n'en ont pas.

### Code du site

- `lib/shopify/product-mapper.js` : le champ `category` renvoie « objets » pour plusieurs types (canapés, suspensions, tabourets de bar…). Il n'est lu par aucune page aujourd'hui.

## Méthode

1. **Contrôles automatiques** sur l'Admin Shopify : environ 60 règles, calquées sur le fonctionnement réel du site (photo de carte, variante ouverte par défaut, galerie, dessins).
2. **Examen produit par produit** : chaque photo comparée à sa variante ; chaque fiche confrontée à artek.fi et aux fiches techniques PDF. Couverture complète : 162 produits, 645 variantes, 1 041 photos.
3. **Arbitrage, puis corrections par lots.** Pour chaque lot : simulation, sauvegarde, application, relecture dans Shopify, vérification visuelle et en ligne.

## Limites

- Les exemples de tissus par classe cités dans les fiches Kiki viennent de la grille Artek publiée par des revendeurs.
- Les prix n'ont pas été comparés au tarif Artek, qui n'est pas public.
- Le statut « arrêté » repose sur l'absence du produit sur artek.fi, dans son catalogue et dans sa boutique officielle.
- Relevé et corrections du 29 septembre 2026.
