/* contact.html · module de page. Le formulaire est un composant React (src/site/contact/ContactForm.tsx,
   page Next.js depuis décembre 2026) ; ce module garde le chrome (initShell) et relaie la mesure du
   formulaire à tracking.mjs, pour une seule instance du consentement par page. */
import { initShell } from "/shell.mjs";
import { track } from "/tracking.mjs";
initShell({ active: "", hero: false });

document.addEventListener("mikado:track", (event) => {
  const detail = event instanceof CustomEvent ? event.detail : null;
  if (detail && detail.name === "generate_lead") track(detail.name, detail.data);
});
