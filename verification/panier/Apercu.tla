---------------------------- MODULE Apercu ----------------------------
(***************************************************************************)
(* Aperçu des remises du panier (tiroir et page sélection).               *)
(*                                                                         *)
(* Code couvert :                                                          *)
(*   v3/cart.mjs        createCartPreview (minuterie de 500 ms, compteur   *)
(*                      seq, requête POST /api/cart/preview), cartKey,     *)
(*                      previewFor                                         *)
(*   v3/cart-drawer.mjs render() du tiroir, abonnement cart:change         *)
(*   v3/pages/selection.js render() de la page, abonnement cart:change     *)
(*                                                                         *)
(* Le navigateur exécute un rappel à la fois : chaque action ci-dessous    *)
(* est un rappel entier (clic, minuterie, réponse réseau). Les réponses    *)
(* arrivent dans n'importe quel ordre, en succès ou en échec (429, panne). *)
(*                                                                         *)
(* Règle : la remise affichée est toujours celle calculée par Shopify pour *)
(* le panier affiché, ou aucune (totaux locaux avant remise).              *)
(*                                                                         *)
(* Avant = TRUE décrit le code d'avant la correction (commit 2f7e87e) :    *)
(* pas d'empreinte du panier, et un panier vidé ne périme pas la requête   *)
(* en vol. TLC doit alors trouver une violation (verifier.sh le contrôle). *)
(***************************************************************************)
EXTENDS Naturals, FiniteSets

CONSTANTS Paniers,   \* contenus possibles du panier (variantes × quantités), dont Vide
          Vide,
          MaxSeq,    \* borne du compteur seq de createCartPreview
          Avant      \* TRUE : code d'avant la correction

VARIABLES panier,    \* readCart() : le contenu courant (localStorage)
          minuterie, \* setTimeout de schedule() en attente
          seq,       \* compteur seq de createCartPreview
          enVol,     \* requêtes /api/cart/preview sans réponse : [s, c]
          apercu,    \* lastPreview : le panier pour lequel il a été calculé, ou Vide = null
          dernier    \* sort de la réponse de la requête la plus récente

vars == <<panier, minuterie, seq, enVol, apercu, dernier>>

Requetes == [s : 1..MaxSeq, c : Paniers \ {Vide}]

TypeOK ==
  /\ panier \in Paniers
  /\ minuterie \in BOOLEAN
  /\ seq \in 0..MaxSeq
  /\ enVol \subseteq Requetes
  /\ apercu \in Paniers
  /\ dernier \in {"aucun", "ok", "echec"}

Init ==
  /\ panier \in Paniers
  /\ minuterie = TRUE           \* chargement de la page : schedulePreview()
  /\ seq = 0
  /\ enVol = {}
  /\ apercu = Vide
  /\ dernier = "aucun"

(* Ajout, quantité, retrait, autre onglet : writeCart → cart:change → schedule(). *)
Changer(c) ==
  /\ c # panier
  /\ panier' = c
  /\ minuterie' = TRUE
  /\ UNCHANGED <<seq, enVol, apercu, dernier>>

(* La minuterie expire : lecture du panier, puis requête (ou null si vide). *)
Expirer ==
  /\ minuterie
  /\ seq < MaxSeq
  /\ minuterie' = FALSE
  /\ IF panier = Vide
       THEN /\ apercu' = Vide                              \* onUpdate(null)
            /\ seq' = IF Avant THEN seq ELSE seq + 1       \* correction : ++seq avant le test du panier vide
            /\ dernier' = "aucun"
            /\ UNCHANGED enVol
       ELSE /\ seq' = seq + 1
            /\ enVol' = enVol \cup {[s |-> seq + 1, c |-> panier]}
            /\ dernier' = "aucun"
            /\ UNCHANGED apercu
  /\ UNCHANGED panier

(* Réponse réussie : gardée seulement si aucune requête plus récente n'est partie. *)
Reussir(r) ==
  /\ r \in enVol
  /\ enVol' = enVol \ {r}
  /\ IF r.s = seq
       THEN /\ apercu' = r.c                               \* onUpdate({ ...data, key })
            /\ dernier' = "ok"
       ELSE UNCHANGED <<apercu, dernier>>
  /\ UNCHANGED <<panier, minuterie, seq>>

(* Échec (429, 500, réseau) : totaux locaux si c'est la requête la plus récente. *)
Echouer(r) ==
  /\ r \in enVol
  /\ enVol' = enVol \ {r}
  /\ IF r.s = seq
       THEN /\ apercu' = Vide
            /\ dernier' = "echec"
       ELSE UNCHANGED <<apercu, dernier>>
  /\ UNCHANGED <<panier, minuterie, seq>>

Next ==
  \/ \E c \in Paniers : Changer(c)
  \/ Expirer
  \/ \E r \in enVol : Reussir(r) \/ Echouer(r)

Spec == Init /\ [][Next]_vars

(* Ce que render() affiche : previewFor(lastPreview, readCart()) après la correction,
   lastPreview tel quel avant. Un panier vide n'affiche jamais de remise. *)
Affiche ==
  IF panier = Vide THEN Vide
  ELSE IF Avant THEN apercu
  ELSE IF apercu = panier THEN apercu ELSE Vide

(* La remise affichée est celle du panier affiché, ou aucune. *)
AffichageFidele == Affiche # Vide => Affiche = panier

(* Pas de perte : au calme, si la dernière requête a réussi, sa remise est affichée. *)
PasDePerte ==
  (~minuterie /\ enVol = {} /\ dernier = "ok") => Affiche = panier

=============================================================================
