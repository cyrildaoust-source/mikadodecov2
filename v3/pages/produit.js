/* produit.html · script de page (ex-inline, sorti dans ce fichier en octobre 2026 : cache navigateur,
   syntaxe vérifiée par npm run check, prêt pour une CSP sans 'unsafe-inline').
   Comportement identique : un module inline s'exécute lui aussi après l'analyse du document. */
import { initShell } from "/shell.mjs";
import { track } from "/tracking.mjs";
import { fetchProducts, fetchPromos, applyPromos, loadNavigation, paintBreadcrumb } from "/catalog-data.mjs";
import { productCard } from "/product-grid.mjs";
import { addToCart, cartQty } from "/cart.mjs";
import { priceLabel, escapeHtml, slugify, stockLabel, euro } from "/format.mjs";
import { siteData } from "/site-data.mjs";
import { productTrail, sourceSelection, productBrandDestination, designerSlug } from "/navigation.mjs";
import { pdpView, optionValue, variantForOption } from "/pdp-view.mjs";
import "/product-variant.js";
const { selectInitialVariant, latestVariantSelection } = globalThis.MikadoProductVariant;
initShell({ active: "Mobilier", hero: false });

const params = new URLSearchParams(location.search);
const handle = params.get("handle");
const id     = params.get("id");
// Adresse d'arrivée (avec ?from= / ?returnTo= posés par les cartes) : seule source du fil
// d'Ariane contextuel et du lien de retour. La barre d'adresse est ensuite nettoyée pour qu'un
// lien copié ou partagé reste court : /produit.html?handle=… (et ?variant= d'un coloris).
// L'adresse d'arrivée reste dans l'historique : un retour arrière sur la fiche retrouve son fil.
const saved = history.state?.mikadoArrival;
const restored = !params.has("from") && !params.has("returnTo") && typeof saved === "string"
  && new URL(saved, location.origin).searchParams.get("handle") === params.get("handle");
const arrival = new URL(restored ? saved : location.href, location.origin);
{
  const clean = new URL(location.pathname, location.origin);
  for (const key of ["handle", "id", "variant"]) if (params.has(key)) clean.searchParams.set(key, params.get(key));
  history.replaceState({ ...history.state, mikadoArrival: arrival.pathname + arrival.search }, "", clean.pathname + clean.search + location.hash);
}
const host = document.querySelector("[data-pdp]");
// Fiche envoyée complète par le serveur : produit, lien marque et lien créateur
// sont dans la page ; ni relecture du produit ni données de navigation à charger.
const served = (() => { try { return JSON.parse(document.querySelector("#product-initial")?.textContent || "null"); } catch { return null; } })();
const ssrKey = (handle || "") + "|" + (params.get("variant") || "");

// Prefer ?handle= (unbounded by the /api/products 250-product cap).
// Falls back to the legacy id lookup so bookmarked ?id= URLs still
// resolve for products within the cap.
async function loadProduct() {
  if (served && handle && served.handle === handle) return served;
  if (handle) {
    const r = await fetch(`/api/product/${encodeURIComponent(handle)}`);
    if (r.status === 404) return null;
    if (!r.ok) throw new Error("HTTP " + r.status);
    return r.json();
  }
  const all = await fetchProducts();
  return all.find((x) => x.id === id || encodeURIComponent(x.id) === id) || null;
}

async function buildContextualBreadcrumb(p) {
  const nav = await loadNavigation();
  paintBreadcrumb(productTrail(p, arrival, nav), sourceSelection(arrival));
}

Promise.all([loadProduct(), served ? null : loadNavigation(), served ? { designers: [] } : fetch("/designers-data.json", { cache: "force-cache" }).then((r) => (r.ok ? r.json() : { designers: [] })).catch(() => ({ designers: [] }))]).then(([p, navigation, designersData]) => {
  // Répertoire des créateurs chargé EN PARALLÈLE du produit → le lien designer est rendu
  // dès le 1er paint (fin de la recoloration gris→bleu post-rendu).
  if (!p) { host.innerHTML = `<p class="plp-empty">Cette pièce est introuvable. <a href="/produits.html" style="color:var(--accent-ink)">Retour au catalogue</a>.</p>`; return; }
  document.title = p.seoTitle || `${p.name} · Mikado Deco`;

  // Brand collection URL — curated /collections/<handle> when known (joined
  // via mega-menu-brands.json), else the ?brand= filter fallback.
  const brandHref = typeof p.brandHref === "string" ? p.brandHref : productBrandDestination(p, arrival, navigation);

  // Fil d'Ariane CONTEXTUEL — reflète le chemin réel d'arrivée (encodé en
  // ?from=<type:valeur> par productCard). Repli neutre si from absent/inconnu
  // — on n'invente jamais la marque.
  if (!served || restored) buildContextualBreadcrumb(p);

  // Fiche : même balisage que le serveur (pdp-view.mjs). Déjà présente dans la
  // page envoyée par le serveur : on la garde et on branche seulement les interactions.
  const view = pdpView(p, { requestedVariant: params.get("variant"), selectInitialVariant, brandHref,
    designerSlug: typeof p.designerSlug === "string" ? p.designerSlug : designerSlug(p.designer, designersData.designers || []) });
  const { imgs, srcsetFor, MAIN_SIZES, variants, norm, ambiances, pickAxes, axisLabel, variantImg, variantState, availInline, availStore } = view;
  let current = view.current;
  if (host.dataset.ssr !== ssrKey) host.innerHTML = view.html;

  const main = host.querySelector("[data-main]");
  const priceEl = host.querySelector("[data-price-el]");
  const cta = host.querySelector("[data-add]");
  // Produit vu (mesure publicitaire, après accord seulement : tracking.mjs).
  track("view_item", { value: current.price || p.price || 0, items: [{ id: String(current.id || p.variantId || "").split("/").pop(), name: p.name, brand: p.brand, price: current.price || p.price || 0 }] });
  const status = host.querySelector("[data-cart-status]");
  const qtyLabel = host.querySelector("[data-qty-label]");

  // ── Colonne d'achat collante, jamais coupée : si elle dépasse l'écran, son accroche remonte
  // pour que sa fin (« L'essentiel ») reste lisible pendant la lecture de la description à gauche.
  const info = host.querySelector(".pdp__info");
  if (info && "ResizeObserver" in window) {
    const fitSticky = () => { info.style.top = Math.min(130, window.innerHeight - info.offsetHeight - 24) + "px"; };
    new ResizeObserver(fitSticky).observe(info);
    window.addEventListener("resize", fitSticky, { passive: true });
    fitSticky();
  }

  // ── Accordéon specs : single-open, replié via l'attribut natif `hidden` ──
  // Un seul panneau ouvert à la fois. L'état est porté UNIQUEMENT par
  // aria-expanded + `hidden` (aucun montage paresseux, aucun max-height:0).
  // Le focus ne rentre JAMAIS dans le panneau (APG) : il reste sur le bouton
  // activé ; avant de replier un panneau qui contient le focus (ex. futur lien
  // du groupe Documents), on ramène le focus sur SON en-tête.
  const accRoot = host.querySelector("[data-accordion]");
  if (accRoot) {
    const accBtns = [...accRoot.querySelectorAll(".pdp-acc__btn")];
    const setOpen = (btn, open) => {
      const panel = host.querySelector("#" + btn.getAttribute("aria-controls"));
      if (!open && panel && panel.contains(document.activeElement)) btn.focus();
      btn.setAttribute("aria-expanded", open ? "true" : "false");
      if (panel) panel.hidden = !open;
    };
    accBtns.forEach((btn) => {
      btn.addEventListener("click", () => {
        const willOpen = btn.getAttribute("aria-expanded") !== "true";
        if (willOpen) accBtns.forEach((o) => { if (o !== btn) setOpen(o, false); });
        setOpen(btn, willOpen);
      });
    });
  }

  // local "how many to add" (cap 1–10) — séparé de la quantité stockée au panier.
  // Choisie via le tiroir Quantité (.qtyd) ; reflétée dans [data-qty-label].
  let pickQty = 1;
  // Choix de 1 à 10 ; réduire au stock réel pour les produits en solde.
  // Balises de raison du contrat « Prix et promotions » (lib/promo-tags.js), décidées par le serveur (mapProduct).
  const isPromo = p.promoTagged === true;
  const qtyCap = () => { const s = (typeof current.qty === "number") ? current.qty : 0; return (isPromo && s >= 1) ? Math.min(s, 10) : 10; };
  const setPick = (n) => {
    pickQty = Math.max(1, Math.min(qtyCap(), parseInt(n) || 1));   // cap au stock si solde, sinon 10
    if (qtyLabel) qtyLabel.textContent = pickQty;
  };

  const updateStatus = () => {
    const n = cartQty(current.id);
    status.innerHTML = n > 0
      ? `Dans la sélection : <strong>${n}</strong> · <a href="/selection.html">Ma sélection <span aria-hidden="true">›</span></a>`
      : "";
    const stock = (typeof current.qty === "number") ? current.qty : 0;
    const atMax = isPromo && stock >= 1 && n >= stock;
    const unavailable = current.available === false;   // variante non commandable : pas d'ajout possible
    if (cta) { cta.disabled = atMax || unavailable; cta.textContent = unavailable ? "Indisponible" : atMax ? `Maximum en stock (${stockLabel(stock)})` : "Ajouter à la sélection"; }
  };
  updateStatus();
  document.addEventListener("cart:change", updateStatus);

  // Auto-discover any Shopify automatic discount that applies to this
  // variant. We probe with qty=100 — large enough to trigger most tier
  // rules (e.g. "buy 5 get 1 free"). If Shopify returns a discount, we
  // surface its title as a baby-blue badge top-left of the main image.
  const promoEl = host.querySelector("[data-promo]");
  let promoSeq = 0;
  async function probePromo(variantId) {
    if (!variantId || !promoEl) return;
    const mySeq = ++promoSeq;
    try {
      const r = await fetch("/api/cart/preview", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ items: [{ variantId, qty: 100 }] }),
      });
      if (!r.ok) throw new Error("preview " + r.status);
      const data = await r.json();
      if (mySeq !== promoSeq) return; // a newer probe started (variant change)
      if (data.discounts && data.discounts.length > 0) {
        promoEl.textContent = String(data.discounts[0].title).replace(/(\d) (?=€|%)/g, "$1\u00a0");
        promoEl.hidden = false;
        // Offre du moment (Black Month, #site-data.offer) : prix remisé et économie sous le prix, seulement à
        // partir du minimum d'achat (en dessous, le prix remisé serait faux au panier pour un achat isolé).
        const offer = siteData("offer"), line = data.lines?.[0];
        promoEl.classList.toggle("pdp__promo--bm", Boolean(offer && String(data.discounts[0].title).includes(offer.title)));
        const unit = line?.qty ? Math.round(line.total / line.qty * 100) / 100 : null;
        if (offer && String(data.discounts[0].title).includes(offer.title) && current.id === variantId && unit && unit < current.price && current.price >= offer.minimum)
          priceEl.innerHTML = priceLabel({ price: unit, priceIsExact: true, compareAt: current.price }) + `<span class="price-save">${euro(Math.round((current.price - unit) * 100) / 100)} d’économie</span>`;
      } else {
        promoEl.hidden = true;
        promoEl.textContent = "";
      }
    } catch (e) {
      // silent — promo badge is optional decoration
      if (mySeq === promoSeq && promoEl) { promoEl.hidden = true; promoEl.textContent = ""; }
    }
  }
  probePromo(current.id);
  // Une autre variante est choisie : l'offre de la précédente disparaît tout de suite (la nouvelle n'est confirmée
  // qu'après le chargement de sa photo et la réponse de Shopify, plusieurs secondes : #300, chaise Moca).
  const forgetPromo = () => { promoSeq++; if (promoEl) { promoEl.hidden = true; promoEl.textContent = ""; } };
  // Choix abandonné (photo illisible) : l'offre de la variante restée affichée est vérifiée à nouveau.
  const chooseVariant = (v) => { forgetPromo(); applyVariant(v).then((done) => { if (!done) probePromo(current.id); }); };

  // Précharge les AMBIANCES (à la bonne résolution via srcset) pour un changement
  // de photo instantané — différé pour ne pas gêner le LCP.
  const preloadGallery = () => {
    ambiances.forEach((src) => {
      if (!src) return;
      const im = new Image();
      im.sizes = MAIN_SIZES;
      im.srcset = srcsetFor(src);
      im.src = src;
    });
  };
  if ("requestIdleCallback" in window) requestIdleCallback(preloadGallery, { timeout: 1500 });
  else setTimeout(preloadGallery, 700);

  // Précharge les images de TOUTES les variantes (largeur vignette 160 + aperçu 720)
  // pour que survol ET clic du tiroir soient instantanés. Déclenché par l'intention
  // (survol, toucher ou focus du bouton des coloris) plutôt qu'à chaque visite :
  // jusqu'à 50 images de moins par fiche pour qui n'ouvre pas le tiroir.
  let variantsPreloaded = false;
  const preloadVariants = () => {
    if (variantsPreloaded || variants.length <= 1) return;
    variantsPreloaded = true;
    const seen = new Set();
    variants.forEach((v) => {
      const base = (v && v.image) || p.image;
      if (!base) return;
      [variantImg(v, 160), variantImg(v, 720)].forEach((src) => {
        if (!src || seen.has(src)) return;
        seen.add(src);
        const im = new Image();
        im.decoding = "async";
        im.src = src;
      });
    });
  };
  for (const variantBar of host.querySelectorAll("[data-vard-open]"))
    for (const type of ["pointerenter", "touchstart", "focus"]) variantBar.addEventListener(type, preloadVariants, { once: true, passive: true });

  // ── Application d'une variante (remplace l'ancien refreshAllVselects) ──
  // Source UNIQUE : à partir d'une variante v, met à jour l'image principale
  // (+ rail mobile + miniature active), le prix EXACT, le statut panier, le
  // badge promo, le bloc variantes de la buy-box, la dispo produit (§1.3) et
  // la référence (sku). Appelée par le tiroir variantes (clic/Tap/Entrée).
  // URL d'image sans paramètres (les variantes de largeur partagent la même base).
  const stripQuery = (u) => (u || "").split("?")[0];
  const scrollRailTo = (src) => {
    const railEl = host.querySelector("[data-rail]");
    if (!railEl) return;
    const target = stripQuery(src);
    const list = Array.from(railEl.querySelectorAll("[data-rail-img]"));
    const idx = list.findIndex((im) => stripQuery(im.getAttribute("src")) === target || stripQuery(im.currentSrc) === target);
    if (idx >= 0) list[idx].scrollIntoView({ behavior: "auto", inline: "center", block: "nearest" });
  };
  const applyVariant = latestVariantSelection(async (v) => {
    const src = v.image || p.image || imgs[0] || "";
    if (!src) return;
    const image = new Image();
    image.sizes = MAIN_SIZES;
    image.srcset = srcsetFor(src);
    image.src = src;
    await image.decode();
  }, (v) => {
    if (v?.id) {
      const url = new URL(location.href);
      url.searchParams.set('variant', String(v.id).split('/').pop());
      history.replaceState(history.state, '', url.pathname + url.search);
    }
    if (!v) return;
    current = v;
    const src = current.image || p.image || imgs[0] || "";
    main.src = src;
    main.srcset = srcsetFor(src);
    scrollRailTo(src);
    if (current.price != null && !Number.isNaN(current.price)) priceEl.innerHTML = priceLabel({ price: current.price, priceIsExact: true, compareAt: current.compareAtPrice });
    updateStatus();
    probePromo(current.id);
    const cImg = host.querySelector("[data-coloris-img]");
    if (cImg) { cImg.src = variantImg(current, 200); cImg.alt = current.title || ""; }
    const cName = host.querySelector("[data-coloris-name]");
    if (cName) cName.textContent = current.title || "";
    host.querySelectorAll("[data-axis-value]").forEach((el) => { el.textContent = optionValue(current, pickAxes[Number(el.dataset.axisValue)].name) || ""; });
    const cAvail = host.querySelector("[data-coloris-avail]");
    if (cAvail) cAvail.innerHTML = availInline(current);
    const availEl = host.querySelector("[data-avail]");          // dispo PRODUIT reflète la variante sélectionnée (en stock / indispo / sur commande)
    if (availEl) availEl.innerHTML = availStore(current);
    const skuEl = host.querySelector("[data-spec-sku]");          // Référence = sku de la variante
    if (skuEl) skuEl.textContent = current.sku || "—";
    setPick(pickQty); renderQtyList(); updateStatus();            // re-plafonne au stock de la variante + rafraichit CTA
  });

  // (Lien designer rendu directement à l'innerHTML via designerHTML, décidé avant le 1er
  //  paint grâce au répertoire chargé en parallèle — plus de promotion post-rendu ni de recoloration.)

  // ── Galerie mobile (≤760px) : points de navigation du rail swipeable ──
  const railEl = host.querySelector("[data-rail]");
  const dotEls = Array.from(host.querySelectorAll("[data-dot]"));
  if (railEl && dotEls.length) {
    const slides = Array.from(railEl.querySelectorAll("[data-rail-img]"));
    const setActiveDot = (i) => dotEls.forEach((d, di) => d.classList.toggle("is-active", di === i));
    if ("IntersectionObserver" in window) {
      const io = new IntersectionObserver((entries) => {
        entries.forEach((en) => { if (en.isIntersecting) setActiveDot(Number(en.target.dataset.railImg)); });
      }, { root: railEl, threshold: 0.6 });
      slides.forEach((im) => io.observe(im));
    }
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    dotEls.forEach((d) => d.addEventListener("click", () => {
      const i = Number(d.dataset.dot);
      slides[i]?.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", inline: "center", block: "nearest" });
      setActiveDot(i);
    }));
  }

  // ── Lightbox plein écran (galerie) ──
  // Voile encre, z-index 130 (au-dessus des tiroirs). Navigation ←/→, Échap,
  // focus-trap + retour focus. Ouverte au clic sur la photo principale (desktop)
  // ou sur une vignette du rail (mobile/tactile).
  document.body.insertAdjacentHTML("beforeend", `
    <div class="pdplb" data-lightbox>
      <div class="pdplb__backdrop" data-lb-backdrop></div>
      <div class="pdplb__stage" role="dialog" aria-modal="true" aria-label="Galerie photos" data-lb-stage>
        <button class="plp-page pdplb__close" data-lb-close type="button" aria-label="Fermer">&times;</button>
        ${ambiances.length ? `<button class="plp-page plp-page--nav pdplb__nav pdplb__nav--prev" data-lb-prev type="button" aria-label="Photo précédente">&lsaquo; Précédente</button>` : ""}
        <img class="pdplb__img" data-lb-img alt="" />
        ${ambiances.length ? `<button class="plp-page plp-page--nav pdplb__nav pdplb__nav--next" data-lb-next type="button" aria-label="Photo suivante">Suivante &rsaquo;</button>` : ""}
      </div>
    </div>`);
  const lbRoot = document.querySelector("[data-lightbox]");
  const lbStage = lbRoot.querySelector("[data-lb-stage]");
  const lbImg = lbRoot.querySelector("[data-lb-img]");
  let lbIndex = 0, lbLastFocus = null, lbSeq = [];
  // Séquence lightbox = packshot de la variante courante PUIS les ambiances (le
  // packshot reste zoomable en 1re position). Reconstruite à l'ouverture pour
  // refléter la variante sélectionnée. Dédupliquée par URL (sans query).
  const lbBuild = () => {
    const head = current.image || imgs[0] || "";
    const seen = new Set(); const out = [];
    for (const s of [head, ...ambiances]) {
      if (!s) continue;
      const k = norm(s);
      if (!seen.has(k)) { seen.add(k); out.push(s); }
    }
    return out;
  };
  const lbShow = (i) => {
    if (!lbSeq.length) return;
    lbIndex = (i + lbSeq.length) % lbSeq.length;
    const src = lbSeq[lbIndex];
    lbImg.src = src; lbImg.srcset = srcsetFor(src); lbImg.sizes = "92vw";
    lbImg.alt = lbRoot.classList.contains("pdplb--dimensions") ? `${p.name} — dessin de dimensions` : `${p.name} — photo ${lbIndex + 1}`;
  };
  function lbClose() {
    lbRoot.classList.remove("open");
    document.body.classList.remove("pdplb-locked");
    document.removeEventListener("keydown", lbKeydown, true);
    if (lbLastFocus && document.contains(lbLastFocus)) lbLastFocus.focus();
  }
  function lbKeydown(e) {
    if (e.key === "Escape") { e.preventDefault(); lbClose(); return; }
    if (e.key === "ArrowRight") { e.preventDefault(); lbShow(lbIndex + 1); return; }
    if (e.key === "ArrowLeft") { e.preventDefault(); lbShow(lbIndex - 1); return; }
    if (e.key !== "Tab") return;
    const f = Array.from(lbStage.querySelectorAll("button")).filter((el) => el.offsetParent !== null && !el.disabled);
    if (!f.length) return;
    const first = f[0], last = f[f.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  }
  const lbOpen = (startSrc, dimensions = false) => {
    lbRoot.classList.toggle("pdplb--dimensions", dimensions);
    lbStage.setAttribute("aria-label", dimensions ? "Dessin de dimensions" : "Galerie photos");
    lbSeq = dimensions ? [startSrc] : lbBuild();
    if (!lbSeq.length) return;
    lbLastFocus = document.activeElement;
    const target = norm(startSrc);
    let idx = lbSeq.findIndex((s) => norm(s) === target);
    if (idx < 0) idx = 0;
    lbShow(idx);
    lbRoot.classList.add("open");
    document.body.classList.add("pdplb-locked");
    document.addEventListener("keydown", lbKeydown, true);
    requestAnimationFrame(() => lbRoot.querySelector("[data-lb-close]")?.focus());
  };
  lbRoot.querySelector("[data-lb-backdrop]").addEventListener("click", lbClose);
  // La scène couvre l'écran au-dessus du fond : un clic à côté de la photo ferme aussi.
  lbStage.addEventListener("click", (e) => { if (e.target === lbStage) lbClose(); });
  lbRoot.querySelector("[data-lb-close]").addEventListener("click", lbClose);
  lbRoot.querySelector("[data-lb-prev]")?.addEventListener("click", () => lbShow(lbIndex - 1));
  lbRoot.querySelector("[data-lb-next]")?.addEventListener("click", () => lbShow(lbIndex + 1));
  host.querySelectorAll("[data-dimension-image]").forEach(link => {
    link.addEventListener("click", e => {
      // Retain normal browser behavior for explicitly requested new tabs.
      if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
      e.preventDefault();
      lbOpen(link.href, true);
    });
  });
  main.addEventListener("click", () => lbOpen(main.currentSrc || main.src));
  main.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); lbOpen(main.currentSrc || main.src); } });
  if (railEl) {
    const railOpen = (e) => {
      const im = e.target.closest("[data-rail-img]");
      if (im) { e.preventDefault(); lbOpen(im.currentSrc || im.getAttribute("src")); }
    };
    railEl.addEventListener("click", railOpen);
    railEl.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") railOpen(e); });
  }
  // Grille d'ambiances (desktop) → lightbox au clic/Entrée (même séquence).
  const ambGrid = host.querySelector("[data-amb-grid]");
  if (ambGrid) {
    const ambOpen = (e) => {
      const im = e.target.closest("[data-amb]");
      if (im) { e.preventDefault(); lbOpen(im.currentSrc || im.getAttribute("src")); }
    };
    ambGrid.addEventListener("click", ambOpen);
    ambGrid.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") ambOpen(e); });
  }

  // ── Tiroir de variantes (glisse de la GAUCHE — miroir du tiroir panier) ──
  // Une seule option : grille PLATE de toutes les variantes. Plusieurs options :
  // le bouton ouvert choisit l'option, et chaque valeur mène à la variante la plus
  // proche (variantForOption). Aperçu en haut, dispo par vignette. Survol/Focus =
  // aperçu (sans valider) ; clic/Tap/Entrée = applique + ferme. role=listbox/option,
  // focus-trap, Échap, verrou DÉDIÉ vard-locked.
  if (variants.length > 1) {
    document.body.insertAdjacentHTML("beforeend", `
      <div class="vard" data-variant-drawer>
        <div class="vard__backdrop" data-vard-backdrop></div>
        <aside class="vard__panel" role="dialog" aria-modal="true" aria-labelledby="vard-title" data-vard-panel>
          <header class="vard__head">
            <h2 class="vard__title" id="vard-title" data-vard-title></h2>
            <button class="vard__close" data-vard-close type="button" aria-label="Fermer">&times;</button>
          </header>
          <div class="vard__body">
            <img class="vard__preview-img" data-vard-preview-img alt="" />
            <div class="vard__preview-name" data-vard-preview-name></div>
            <div class="vard__preview-avail" data-vard-preview-avail role="status" aria-live="polite"></div>
            <ul class="vard__grid" role="listbox" data-vard-grid></ul>
          </div>
        </aside>
      </div>`);
    const vRoot = document.querySelector("[data-variant-drawer]");
    const vPanel = vRoot.querySelector("[data-vard-panel]");
    const vGrid = vRoot.querySelector("[data-vard-grid]");
    let vItems = [];
    const vItem = (o) => vItems[Number(o.dataset.index)]?.variant;
    const vOpts = () => Array.from(vGrid.querySelectorAll(".vard__opt"));
    // Vignettes de l'option ouverte (axis), ou de toutes les variantes (axis = null).
    const renderVard = (axis) => {
      vItems = axis
        ? axis.values.map((value) => ({ label: value, variant: variantForOption(variants, current, axis.name, value), selected: optionValue(current, axis.name) === value }))
        : variants.map((v) => ({ label: v.title || "", variant: v, selected: v.id === current.id }));
      const name = axis ? axis.name : axisLabel;
      vRoot.querySelector("[data-vard-title]").textContent = `${name} (${vItems.length})`;
      vGrid.setAttribute("aria-label", `${name} disponibles`);
      vGrid.innerHTML = vItems.map((it, i) => `
              <li class="vard__opt${it.selected ? " is-selected" : ""}" role="option" aria-selected="${it.selected}"${it.variant.available === false ? ' aria-disabled="true"' : ""} data-index="${i}" tabindex="${it.selected ? "0" : "-1"}">
                <img class="vard__opt-img" src="${escapeHtml(variantImg(it.variant, 160))}" alt="${escapeHtml(it.label)}" loading="lazy" decoding="async" />
                <span class="vard__opt-name">${escapeHtml(it.label)}</span>
                <span class="vard__opt-avail">${availInline(it.variant, true)}</span>
              </li>`).join("");
    };
    let vLastFocus = null;
    const lockVard = (on) => {
      const sw = window.innerWidth - document.documentElement.clientWidth;
      if (on) { if (sw > 0) document.body.style.paddingRight = sw + "px"; document.body.classList.add("vard-locked"); }
      else { document.body.style.paddingRight = ""; document.body.classList.remove("vard-locked"); }
    };
    const vPreview = (v) => {
      if (!v) return;
      const pi = vRoot.querySelector("[data-vard-preview-img]");
      pi.src = variantImg(v, 720); pi.alt = v.title || "";
      vRoot.querySelector("[data-vard-preview-name]").textContent = v.title || "";
      vRoot.querySelector("[data-vard-preview-avail]").innerHTML = availInline(v);
    };
    function closeVard() {
      vRoot.classList.remove("open");
      lockVard(false);
      document.removeEventListener("keydown", vKeydown, true);
      if (vLastFocus && document.contains(vLastFocus)) vLastFocus.focus();
      else host.querySelector("[data-vard-open]")?.focus();
    }
    function vKeydown(e) {
      if (e.key === "Escape") { e.preventDefault(); closeVard(); return; }
      if (e.key !== "Tab") return;
      const f = Array.from(vPanel.querySelectorAll('button, [href], input, [tabindex]:not([tabindex="-1"])')).filter((el) => el.offsetParent !== null && !el.disabled);
      if (!f.length) return;
      const first = f[0], last = f[f.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }
    const openVard = (e) => {
      vLastFocus = e.currentTarget;
      document.querySelector("[data-cart-drawer]")?.classList.remove("open"); // exclusivité tiroirs : ferme panier + quantité
      document.querySelector("[data-qty-drawer]")?.classList.remove("open");
      const axis = e.currentTarget.dataset.axis;
      renderVard(axis == null ? null : pickAxes[Number(axis)]);
      vPreview(current);
      vRoot.classList.add("open");
      lockVard(true);
      document.addEventListener("keydown", vKeydown, true);
      requestAnimationFrame(() => vRoot.querySelector("[data-vard-close]")?.focus());
    };
    const focusOpt = (t) => {
      if (!t) return;
      vOpts().forEach((o) => (o.tabIndex = -1));
      t.tabIndex = 0; t.focus(); vPreview(vItem(t));
    };
    const COLS = 4;
    const moveFocus = (from, delta) => {
      const opts = vOpts();
      let i = opts.indexOf(from); if (i < 0) i = 0;
      focusOpt(opts[Math.max(0, Math.min(opts.length - 1, i + delta))]);
    };
    host.querySelectorAll("[data-vard-open]").forEach((bar) => bar.addEventListener("click", openVard));
    vRoot.querySelector("[data-vard-backdrop]").addEventListener("click", closeVard);
    vRoot.querySelector("[data-vard-close]").addEventListener("click", closeVard);
    vGrid.addEventListener("mouseover", (e) => { const o = e.target.closest(".vard__opt"); if (o) vPreview(vItem(o)); });
    vGrid.addEventListener("focusin", (e) => { const o = e.target.closest(".vard__opt"); if (o) vPreview(vItem(o)); });
    vGrid.addEventListener("click", (e) => {
      const o = e.target.closest(".vard__opt"); if (!o) return;
      chooseVariant(vItem(o)); closeVard();
    });
    vGrid.addEventListener("keydown", (e) => {
      const o = e.target.closest(".vard__opt"); if (!o) return;
      switch (e.key) {
        case "ArrowRight": e.preventDefault(); moveFocus(o, 1); break;
        case "ArrowLeft":  e.preventDefault(); moveFocus(o, -1); break;
        case "ArrowDown":  e.preventDefault(); moveFocus(o, COLS); break;
        case "ArrowUp":    e.preventDefault(); moveFocus(o, -COLS); break;
        case "Home":       e.preventDefault(); focusOpt(vOpts()[0]); break;
        case "End":        e.preventDefault(); { const a = vOpts(); focusOpt(a[a.length - 1]); } break;
        case "Enter":
        case " ":          e.preventDefault(); chooseVariant(vItem(o)); closeVard(); break;
      }
    });
  }

  // ── Tiroir QUANTITÉ (glisse de la DROITE — calqué sur .vard) ──
  // Liste 1→10 avec dispo PAR QUANTITÉ : n ≤ current.qty (vrai stock) → point
  // vert « En stock » ; sinon (ou qty null/0) → point ambre « Sur commande ».
  // Clic → fixe pickQty (cap 1–10) + ferme. Verrou dédié qtyd-locked ; ferme les
  // autres tiroirs à l'ouverture. role=listbox, focus-trap, Échap.
  document.body.insertAdjacentHTML("beforeend", `
    <div class="qtyd" data-qty-drawer>
      <div class="qtyd__backdrop" data-qtyd-backdrop></div>
      <aside class="qtyd__panel" role="dialog" aria-modal="true" aria-label="Choisir la quantité" data-qtyd-panel>
        <header class="qtyd__head">
          <h2 class="qtyd__title">Quantité</h2>
          <button class="qtyd__close" data-qtyd-close type="button" aria-label="Fermer">&times;</button>
        </header>
        <div class="qtyd__body">
          <ul class="qtyd__list" role="listbox" aria-label="Quantité" data-qtyd-list></ul>
        </div>
      </aside>
    </div>`);
  const QTY_MAX = 10;
  const qRoot = document.querySelector("[data-qty-drawer]");
  const qPanel = qRoot.querySelector("[data-qtyd-panel]");
  const qList = qRoot.querySelector("[data-qtyd-list]");
  let qLastFocus = null;
  const lockQtyd = (on) => {
    const sw = window.innerWidth - document.documentElement.clientWidth;
    if (on) { if (sw > 0) document.body.style.paddingRight = sw + "px"; document.body.classList.add("qtyd-locked"); }
    else { document.body.style.paddingRight = ""; document.body.classList.remove("qtyd-locked"); }
  };
  // (Re)construit la liste 1→10 selon current.qty. qty null → traité comme 0
  // (jamais « En stock » — cohérent avec la dispo honnête).
  function renderQtyList() {
    const stock = (typeof current.qty === "number") ? current.qty : 0;
    qList.innerHTML = Array.from({ length: qtyCap() }, (_x, k) => {
      const n = k + 1;
      const ok = n <= stock;
      return `<li class="qtyd__opt${n === pickQty ? " is-selected" : ""}" role="option" aria-selected="${n === pickQty}" data-qty="${n}" tabindex="${n === pickQty ? "0" : "-1"}">
        <span class="qtyd__num">${n}</span>
        <span class="qtyd__state"><span class="pcard__dot ${ok ? "pcard__dot--stock" : "pcard__dot--order"}" aria-hidden="true"></span>${ok ? "En stock" : "Sur commande"}</span>
      </li>`;
    }).join("");
  }
  const qOpts = () => Array.from(qList.querySelectorAll(".qtyd__opt"));
  function closeQtyd() {
    qRoot.classList.remove("open");
    lockQtyd(false);
    document.removeEventListener("keydown", qKeydown, true);
    if (qLastFocus && document.contains(qLastFocus)) qLastFocus.focus();
    else host.querySelector("[data-qtyd-open]")?.focus();
  }
  function qKeydown(e) {
    if (e.key === "Escape") { e.preventDefault(); closeQtyd(); return; }
    if (e.key !== "Tab") return;
    const f = Array.from(qPanel.querySelectorAll('button, [href], [tabindex]:not([tabindex="-1"])')).filter((el) => el.offsetParent !== null && !el.disabled);
    if (!f.length) return;
    const first = f[0], last = f[f.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  }
  const openQtyd = () => {
    qLastFocus = document.activeElement;
    document.querySelector("[data-cart-drawer]")?.classList.remove("open");      // exclusivité tiroirs
    document.querySelector("[data-variant-drawer]")?.classList.remove("open");
    renderQtyList();
    qRoot.classList.add("open");
    lockQtyd(true);
    document.addEventListener("keydown", qKeydown, true);
    requestAnimationFrame(() => (qList.querySelector('.qtyd__opt[tabindex="0"]') || qRoot.querySelector("[data-qtyd-close]"))?.focus());
  };
  const qFocus = (t) => { if (!t) return; qOpts().forEach((o) => (o.tabIndex = -1)); t.tabIndex = 0; t.focus(); };
  const qMove = (from, delta) => {
    const a = qOpts(); let i = a.indexOf(from); if (i < 0) i = 0;
    qFocus(a[Math.max(0, Math.min(a.length - 1, i + delta))]);
  };
  const pickFromRow = (row) => { if (!row) return; setPick(Number(row.dataset.qty)); closeQtyd(); };
  host.querySelector("[data-qtyd-open]")?.addEventListener("click", openQtyd);
  qRoot.querySelector("[data-qtyd-backdrop]").addEventListener("click", closeQtyd);
  qRoot.querySelector("[data-qtyd-close]").addEventListener("click", closeQtyd);
  qList.addEventListener("click", (e) => { const o = e.target.closest(".qtyd__opt"); if (o) pickFromRow(o); });
  qList.addEventListener("keydown", (e) => {
    const o = e.target.closest(".qtyd__opt"); if (!o) return;
    switch (e.key) {
      case "ArrowDown": e.preventDefault(); qMove(o, 1); break;
      case "ArrowUp":   e.preventDefault(); qMove(o, -1); break;
      case "Home":      e.preventDefault(); qFocus(qOpts()[0]); break;
      case "End":       e.preventDefault(); { const a = qOpts(); qFocus(a[a.length - 1]); } break;
      case "Enter":
      case " ":         e.preventDefault(); pickFromRow(o); break;
    }
  });
  renderQtyList();   // init

  // add the chosen quantity of the current variant to the selection
  cta.addEventListener("click", () => {
    const stock = (typeof current.qty === "number") ? current.qty : 0;
    let add = pickQty;
    if (isPromo && stock >= 1) {                        // article en SOLDE a stock limite : ne jamais depasser le stock (panier compris)
      const room = stock - (cartQty(current.id) || 0);
      if (room <= 0) { status.innerHTML = `Vous avez déjà le maximum en stock (${stockLabel(stock)}) dans votre sélection. · <a href="/selection.html">Ma sélection <span aria-hidden="true">›</span></a>`; return; }
      add = Math.min(pickQty, room);
    }
    addToCart({
      handle: p.handle || p.id,
      variantId: current.id,
      name: p.name + (current.title && variants.length > 1 ? ` · ${current.title}` : ""),
      brand: p.brand,
      price: current.price || 0,
      image: current.image || p.image,
      max: isPromo && stock >= 1 ? stock : null,       // plafond gardé au panier (tiroir, page sélection)
    }, add);
    if (isPromo && stock >= 1 && add < pickQty) status.innerHTML = `Ajouté ${add} — stock limité (${stockLabel(stock)} en stock). · <a href="/selection.html">Ma sélection <span aria-hidden="true">›</span></a>`;
  });

  // Mobile : barre d'achat fixe quand le bouton principal est sorti de l'écran.
  // Elle reflète le prix et l'état du bouton, et déclenche le même ajout.
  const buyBlock = host.querySelector(".pdp__buy");
  if (buyBlock && "IntersectionObserver" in window) {
    const bar = document.createElement("div");
    bar.className = "pdp-stickybuy";
    bar.hidden = true;
    bar.innerHTML = `<div class="pdp-stickybuy__meta"><span class="pdp-stickybuy__name">${escapeHtml(p.name)}</span><span class="pdp-stickybuy__price" data-sticky-price></span></div><button class="btn btn--blue pdp-stickybuy__cta" type="button" data-sticky-add></button>`;
    document.body.appendChild(bar);
    const barPrice = bar.querySelector("[data-sticky-price]");
    const barCta = bar.querySelector("[data-sticky-add]");
    const sync = () => { barPrice.innerHTML = priceEl.innerHTML; barCta.textContent = cta.textContent; barCta.disabled = cta.disabled; };
    sync();
    new MutationObserver(sync).observe(priceEl, { childList: true, subtree: true, characterData: true });
    new MutationObserver(sync).observe(cta, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ["disabled"] });
    barCta.addEventListener("click", () => cta.click());
    const mobile = window.matchMedia("(max-width: 760px)");
    let passed = false;
    const update = () => { bar.hidden = !(mobile.matches && passed); document.body.classList.toggle("has-stickybuy", !bar.hidden); };
    new IntersectionObserver(([entry]) => { passed = !entry.isIntersecting && entry.boundingClientRect.top < 0; update(); }).observe(buyBlock);
    mobile.addEventListener("change", update);
  }

  // Ventes associées préparées côté serveur : curation Shopify, gamme/modèle,
  // relation fonctionnelle sûre puis repli Search & Discovery. Chaque bloc
  // reste masqué si sa liste est vide et réutilise la carte commune.
  const renderRecos = (items, wrapSel, gridSel) => {
    const list = Array.isArray(items) ? items.filter((x) => x && x.image) : [];
    if (!list.length) return;
    document.querySelector(wrapSel).style.display = "";
    // Cartes déjà complètes dans la page envoyée par le serveur.
    if (!document.querySelector(gridSel).querySelector(".pcard")) document.querySelector(gridSel).innerHTML = list.map(productCard).join("");
  };
  renderRecos(p.complementary, "[data-complementary-wrap]", "[data-complementary]");
  renderRecos(p.sameRange, "[data-range-wrap]", "[data-range]");
  renderRecos(p.byDesigner, "[data-designer-wrap]", "[data-designer]");
  if (p.designer && p.byDesigner?.length) document.querySelector("[data-designer-title]").textContent = `Autres créations de ${p.designer}`;
  renderRecos(p.related, "[data-related-wrap]", "[data-related]");

  // Inject promo badges on the main PDP (non-default variants via probePromo
  // above) and on the reco cards via the shared generic-discount map.
  fetchPromos().then(applyPromos).catch((e) => console.warn("[v3] promos unavailable:", e.message));
}).catch((e) => { host.innerHTML = `<p class="plp-empty">La pièce se charge bientôt.</p>`; console.warn(e); });
