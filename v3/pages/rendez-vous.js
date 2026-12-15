/* rendez-vous.html · module de page. Le formulaire est un composant React (src/site/rendez-vous/,
   page Next.js depuis décembre 2026) ; ce module garde le chrome, pose la carte Leaflet (ex-script
   inline de la page, Leaflet chargé juste avant) et relaie la mesure du formulaire à tracking.mjs. */
import { initShell } from "/shell.mjs";
import { track } from "/tracking.mjs";
initShell({ active: "", hero: true });

document.addEventListener("mikado:track", (event) => {
  const detail = event instanceof CustomEvent ? event.detail : null;
  if (detail && detail.name === "generate_lead") track(detail.name, detail.data);
});

// Carte Leaflet + tuiles OpenStreetMap, teintée dans styles.css.
function showMap() {
  const el = document.getElementById("mikado-map");
  const L = window.L;
  if (!el || !L) return;
  const LAT = 50.8030627, LNG = 4.3403107;

  const map = L.map(el, {
    center: [LAT, LNG],
    zoom: 16,
    zoomControl: false,
    scrollWheelZoom: false,          // jamais de capture du défilement de la page
    dragging: !L.Browser.mobile,     // sur téléphone, un doigt fait défiler la page (audit mobile du 21 octobre 2026)
    tap: false,
    attributionControl: true,
  });
  L.control.zoom({ position: "topright", zoomInTitle: "Zoom avant", zoomOutTitle: "Zoom arrière" }).addTo(map);
  map.attributionControl.setPrefix('<a href="https://leafletjs.com">Leaflet</a>');   // sans l'infobulle anglaise de Leaflet

  // Les tuiles CARTO exigent désormais une clé : OpenStreetMap, sans clé, avec attribution.
  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 19,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
  }).addTo(map);

  const pin = L.divIcon({
    className: "mikado-pin",
    html:
      '<svg class="mikado-pin__svg" viewBox="0 0 24 32" aria-hidden="true">' +
      '<path d="M12 0C5.37 0 0 5.37 0 12c0 8.4 12 20 12 20s12-11.6 12-20C24 5.37 18.63 0 12 0z"/>' +
      '<circle cx="12" cy="12" r="4.4"/></svg>' +
      '<span class="mikado-pin__ring" aria-hidden="true"></span>',
    iconSize: [34, 42],
    iconAnchor: [17, 40],
  });
  L.marker([LAT, LNG], { icon: pin, title: "Mikado Deco, 75 Rue du Doyenné", keyboard: false }).addTo(map);

  // Le zoom à la molette seulement quand la carte a le focus.
  map.on("focus", () => { map.scrollWheelZoom.enable(); });
  map.on("blur", () => { map.scrollWheelZoom.disable(); });

  setTimeout(() => { map.invalidateSize(); }, 200);
}
showMap();
