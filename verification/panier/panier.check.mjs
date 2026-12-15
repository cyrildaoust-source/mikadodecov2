// Vérification bornée et exhaustive du panier, sur le vrai code (pas un modèle) :
//   1. v3/cart.mjs : toutes les suites d'actions de l'interface jusqu'à PROFONDEUR, depuis des paniers
//      enregistrés propres ou anciens (doublons, quantités hors bornes) ;
//   2. cartKey : l'empreinte distingue exactement les paniers (l'hypothèse dont dépend Apercu.tla) ;
//   3. lib/delivery-estimate.ts + lib/lead-time.ts : délai et retrait annoncés au panier, sur une grille de
//      stocks, de quantités et de sources de délai, pendant et hors allongement des fêtes.
// Sortie 1 au premier contre-exemple, avec la suite d'actions qui y mène. Voir verification/panier/README.md.
import { createRequire } from "node:module";
import assert from "node:assert/strict";

const require = createRequire(import.meta.url);

// ── Navigateur minimal pour v3/cart.mjs : localStorage et document (événements ignorés). ──
const store = new Map();
globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
};
const events = [];
globalThis.document = { dispatchEvent: (e) => events.push(e.type), querySelectorAll: () => [] };

const cart = await import("../../v3/cart.mjs");
const { normalizeItems, estimateDelivery } = require("../../lib/delivery-estimate.ts");
const { IN_STOCK, PICKUP_READY, leadTimeFor, parse } = require("../../lib/lead-time.ts");

let checks = 0;
function fail(what, trace, detail) {
  console.error(`Règle cassée : ${what}`);
  if (trace) console.error("Suite d'actions :\n  " + trace.join("\n  "));
  if (detail !== undefined) console.error("État : " + JSON.stringify(detail));
  process.exit(1);
}

// ═══ 1. Panier : suites d'actions de l'interface ═══════════════════════════════════════════════
const PROFONDEUR = Number(process.env.PROFONDEUR || 6);
const gid = (n) => `gid://shopify/ProductVariant/${n}`;
const NORMAL = { variantId: gid(1), handle: "chaise", name: "Chaise", price: 100 };
const PROMO = { variantId: gid(2), handle: "lampe", name: "Lampe", price: 50, max: 3 };   // promotion, 3 en stock

// Chaque action reproduit un geste réel et la fonction que le front appelle pour lui.
const actions = [
  ["fiche : ajouter 1 chaise", () => cart.addToCart(NORMAL, 1)],
  ["fiche : ajouter 10 chaises", () => cart.addToCart(NORMAL, 10)],
  ["fiche : ajouter 60 chaises", () => cart.addToCart(NORMAL, 60)],
  ["fiche : ajouter 2 lampes en promotion (stock 3)", () => cart.addToCart(PROMO, 2)],
  ["carte : ajouter 1 lampe en promotion", () => cart.addToCart({ ...PROMO }, 1)],
  ["fiche : la lampe n'est plus en promotion", () => cart.addToCart({ ...PROMO, max: null }, 1)],
  ["tiroir : + chaise", () => cart.setCartQty(NORMAL.variantId, cart.cartQty(NORMAL.variantId) + 1)],
  ["tiroir : + lampe", () => cart.setCartQty(PROMO.variantId, cart.cartQty(PROMO.variantId) + 1)],
  ["sélection : saisir 100 chaises", () => cart.setCartQty(NORMAL.variantId, 100)],
  ["sélection : saisir 7 lampes", () => cart.setCartQty(PROMO.variantId, 7)],
  ["sélection : saisir « abc »", () => cart.setCartQty(NORMAL.variantId, "abc")],
  ["tiroir : − chaise", () => { const n = cart.cartQty(NORMAL.variantId); if (n > 1) cart.setCartQty(NORMAL.variantId, n - 1); else cart.removeFromCartAt(cart.readCart().findIndex((i) => i.variantId === NORMAL.variantId)); }],
  ["carte : retirer la lampe", () => cart.removeFromCart(PROMO.variantId)],
  ["tiroir : retirer la première ligne", () => cart.removeFromCartAt(0)],
  ["carte : ajouter un autre article", () => cart.addToCart({ variantId: gid(1000 + cart.readCart().length), name: "Autre", price: 10 }, 1)],
];
// Paniers enregistrés au départ : vide, propre, et ceux qu'ont pu laisser les anciennes versions.
const departs = [
  ["panier vide", []],
  ["panier propre", [{ ...NORMAL, qty: 2 }]],
  ["ancien panier : doublon de variante", [{ ...NORMAL, qty: 60 }, { ...NORMAL, qty: 60 }]],
  ["ancien panier : 500 chaises", [{ ...NORMAL, qty: 500 }]],
  ["ancien panier : quantité texte, lampe au-delà du stock", [{ ...NORMAL, qty: "3" }, { ...PROMO, qty: 9 }]],
  ["ancien panier : ligne sans variante", [{ name: "x", qty: 1 }, { ...NORMAL }]],
  ["panier de 49 articles différents", Array.from({ length: 49 }, (_, k) => ({ variantId: gid(500 + k), qty: 1 }))],
  ["ancien panier : 60 articles différents", Array.from({ length: 60 }, (_, k) => ({ variantId: gid(500 + k), qty: 1 }))],
];

function checkCart(trace) {
  const items = cart.readCart();
  checks++;
  const seen = new Set();
  for (const i of items) {
    if (!Number.isInteger(i.qty) || i.qty < 1 || i.qty > cart.MAX_QTY) fail("quantité entière entre 1 et 99", trace, items);
    if (Number.isInteger(i.max) && i.max >= 1 && i.qty > i.max) fail("article en promotion au-delà de son stock", trace, items);
    if (seen.has(i.variantId)) fail("une ligne par variante", trace, items);
    if (items.length > cart.MAX_LINES) fail("50 lignes au plus", trace, items.length);
    seen.add(i.variantId);
  }
  // Ce que le bouton « Finaliser » envoie à POST /api/cart/create doit passer la validation du serveur.
  if (items.length) {
    try { normalizeItems(items.map((i) => ({ variantId: i.variantId, qty: i.qty || 1 }))); }
    catch (e) { fail(`le paiement accepte le panier (${e.message})`, trace, items); }
  }
  if (cart.cartCount() !== items.reduce((s, i) => s + i.qty, 0)) fail("le badge compte les articles du panier", trace, items);
}

const explored = new Set();
for (const [nom, depart] of departs) {
  let frontier = [{ raw: JSON.stringify(depart), trace: [nom] }];
  for (let d = 0; d <= PROFONDEUR && frontier.length; d++) {
    const next = [];
    for (const { raw, trace } of frontier) {
      store.set(cart.CART_KEY, raw);
      checkCart(trace);
      if (d === PROFONDEUR) continue;
      for (const [label, act] of actions) {
        store.set(cart.CART_KEY, raw);
        const avant = cart.readCart().length;
        events.length = 0;
        act();
        const after = store.get(cart.CART_KEY);
        // Un ajout refusé parce que le panier est plein se dit (cart:full ouvre le tiroir avec une explication).
        if (label.startsWith("carte : ajouter un autre") && avant >= cart.MAX_LINES && !events.includes("cart:full")) fail("un ajout refusé (panier plein) est expliqué", [...trace, label], cart.readCart().length);
        if (events.includes("cart:full") && avant < cart.MAX_LINES) fail("cart:full seulement quand le panier est plein", [...trace, label], avant);
        if (explored.has(after)) { store.set(cart.CART_KEY, after); checkCart([...trace, label]); continue; }
        explored.add(after);
        next.push({ raw: after, trace: [...trace, label] });
      }
    }
    frontier = next;
  }
}
const etatsPanier = explored.size;

// ═══ 2. cartKey distingue exactement les paniers ═══════════════════════════════════════════════
const lignes = [];
for (const v of [1, 2, 3]) for (const q of [0, 1, 2, 11]) if (q) lignes.push({ variantId: gid(v), qty: q });
const paniers = [[]];
for (const a of lignes) { paniers.push([a]); for (const b of lignes) if (b.variantId !== a.variantId) { paniers.push([a, b]); for (const c of lignes) if (c.variantId !== a.variantId && c.variantId !== b.variantId) paniers.push([a, b, c]); } }
const contenu = (p) => JSON.stringify([...p].map((i) => [i.variantId, i.qty]).sort());
for (const a of paniers) for (const b of paniers) {
  checks++;
  if ((cart.cartKey(a) === cart.cartKey(b)) !== (contenu(a) === contenu(b))) fail("cartKey identique si et seulement si même contenu", null, { a, b });
}
const apercu = { key: cart.cartKey([{ variantId: gid(1), qty: 2 }]), discount: 10 };
assert.equal(cart.previewFor(apercu, [{ variantId: gid(1), qty: 2 }]), apercu);
assert.equal(cart.previewFor(apercu, [{ variantId: gid(1), qty: 3 }]), null);
assert.equal(cart.previewFor(null, []), null);

// ═══ 3. Délai et retrait annoncés au panier ════════════════════════════════════════════════════
// Durée en jours calendaires de la borne haute d'un délai affiché.
const calendaire = (lt) => lt.range[1] * (lt.unit === "semaines" ? 7 : lt.unit === "jours ouvrés" ? 7 / 5 : 1);
// Délai de la marque (borne haute, jours calendaires) pour un texte de métachamp.
const MARQUE = { "10 jours": 10, "10 jours ouvrés": 14, "2-3 semaines": 21, "6-10 semaines": 70, "1 mois": 365.25 / 12, "2 à 3 mois": 3 * 365.25 / 12, "6 mois": 6 * 365.25 / 12, "12 mois": 365.25 };
const sources = [
  { name: "marque en jours", vendor: "HAY", collections: [], tags: [], leadTime: "", marque: 10 * 7 / 5 },
  { name: "marque en semaines", vendor: "Fermob", collections: [], tags: [], leadTime: "", marque: 5 * 7 },
  { name: "défaut", vendor: "Inconnue", collections: [], tags: [], leadTime: "", marque: 3 * 7 },
  { name: "délai long", vendor: "HAY", collections: [], tags: ["delai-long"], leadTime: "", marque: null },
  { name: "sur demande", vendor: "HAY", collections: [], tags: [], leadTime: "Sur demande", marque: null },
  ...Object.entries(MARQUE).map(([texte, marque]) => ({ name: `métachamp « ${texte} »`, vendor: "HAY", collections: [], tags: [], leadTime: texte, marque })),
];
const HORLOGES = ["2026-11-15T12:00:00+01:00", "2026-12-14T12:00:00+01:00"];   // hors fêtes, pendant l'allongement des fêtes
for (const horloge of HORLOGES) {
  process.env.MIKADO_CLOCK = horloge;
  // Promesse d'une fiche : jamais plus court que la marque.
  for (const s of sources) {
    const lt = leadTimeFor(s);
    checks++;
    if (lt.onRequest) { if (s.marque !== null) fail(`délai chiffré pour ${s.name}`, null, lt); continue; }
    if (!(lt.range[0] <= lt.range[1])) fail(`plage croissante (${s.name})`, null, lt);
    if (calendaire(lt) < s.marque) fail(`jamais plus court que la marque (${s.name} → « ${lt.label} », marque ${Math.ceil(s.marque)} jours)`, null, { horloge, lt });
  }
  // Paniers de 1 à 3 lignes (doublons compris) sur des variantes de stocks et de sources variés.
  const variantes = [];
  let n = 100;
  for (const qa of [null, 0, 1, 2]) for (const s of [sources[0], sources[1], sources[3], sources[7]]) variantes.push({ id: gid(n++), quantityAvailable: qa, requiresShipping: true, product: { vendor: s.vendor, tags: s.tags, collections: { nodes: [] }, metafield: s.leadTime ? { value: s.leadTime } : null } });
  variantes.push({ id: gid(n++), quantityAvailable: null, requiresShipping: false, product: { vendor: "Mikado", tags: [], collections: { nodes: [] } } });   // carte cadeau
  const lignesPanier = variantes.flatMap((v) => [1, 2].map((qty) => ({ variantId: v.id, qty })));
  const essais = [];
  for (const a of lignesPanier) { essais.push([a]); for (const b of lignesPanier) { essais.push([a, b]); } }
  for (let k = 0; k < lignesPanier.length; k += 3) for (const b of lignesPanier) for (const c of lignesPanier.slice(0, 12)) essais.push([lignesPanier[k], b, c]);
  for (const items of essais) {
    checks++;
    const r = estimateDelivery(items, variantes);
    const total = new Map();
    for (const i of items) total.set(i.variantId, (total.get(i.variantId) || 0) + i.qty);
    const phys = r.lines.filter((l) => l.physical);
    const tousEnStock = phys.length > 0 && phys.every((l) => l.inStock);
    for (const l of r.lines) {
      const v = variantes.find((x) => x.id === l.variantId);
      if (l.quantity !== total.get(l.variantId)) fail("quantité d'une variante = somme de ses lignes", null, { horloge, items, r });
      if (l.inStock && l.physical && !(v.quantityAvailable >= total.get(l.variantId))) fail("« en stock » seulement si le stock couvre toute la quantité", null, { horloge, items, r });
    }
    if ((r.label === IN_STOCK) !== tousEnStock) fail("« 2–3 jours » si et seulement si tout est en stock", null, { horloge, items, r });
    if ((r.pickupStatus === "ready") !== tousEnStock || (r.pickup === PICKUP_READY) !== tousEnStock) fail("« prêt sous 24 h » si et seulement si tout est en stock", null, { horloge, items, r });
    if (r.onOrder) {
      const lts = phys.filter((l) => !l.inStock).map((l) => l.leadTime);
      const demande = lts.some((lt) => lt.onRequest);
      if (demande && r.pickupStatus !== "tbc") fail("un délai sur demande rend le retrait « à confirmer »", null, { horloge, items, r });
      if (!demande) {
        const commande = lts.find((lt) => lt.label === r.label);
        if (!commande || lts.some((lt) => calendaire(lt) > calendaire(commande))) fail("l'envoi groupé annonce le délai le plus long", null, { horloge, items, r });
      }
    }
  }
}
// Le texte « mois » d'un métachamp se lit en semaines sans raccourcir le délai.
for (const [texte, mois] of [["1 mois", 1], ["2 à 3 mois", 3], ["6 mois", 6], ["12 mois", 12]]) {
  checks++;
  if (parse(texte).range[1] * 7 < mois * 365.25 / 12) fail(`« ${texte} » lu sans raccourcir le délai`, null, parse(texte));
}

console.log(`Panier : ${etatsPanier} paniers atteints en ${PROFONDEUR} actions, ${checks} contrôles, aucune règle cassée.`);
