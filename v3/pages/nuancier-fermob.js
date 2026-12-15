/* nuancier-fermob.html · module de page. Le contenu est une page Next.js depuis décembre 2026
   (src/site/nuancier/NuancierContent.tsx) : nuancier complet et couleurs (#nf-data) écrits par le
   serveur ; à défaut, les couleurs sont lues dans /nuancier-fermob.data.json. */
import { initShell } from "/shell.mjs";
import { mountNuancier } from "/nuancier-fermob.js";

initShell({ active: "Marques", hero: false });

const root = document.getElementById("nf-root");

async function colors() {
  const inline = document.getElementById("nf-data");
  if (inline) return JSON.parse(inline.textContent);
  const res = await fetch("/nuancier-fermob.data.json", { cache: "no-cache" });
  if (!res.ok) throw new Error("HTTP " + res.status);
  return res.json();
}

colors()
  // Page dédiée : pas de défilement à l'ouverture (la zone est déjà en haut de page).
  .then((list) => mountNuancier(root, list, { scrollOnLoad: false }))
  .catch((err) => {
    console.warn("[nuancier] load failed:", err.message);
    root.innerHTML = `<p class="nf-error">Le nuancier ne s'est pas chargé. <a href="/collections/fermob">Voir les pièces Fermob →</a></p>`;
  });
