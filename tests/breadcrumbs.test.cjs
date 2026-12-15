// Fil d'Ariane des pages de contenu, rendu par le serveur avec son JSON-LD (audit du 24 septembre 2026).
const {test}=require('node:test');
const assert=require('node:assert/strict');
// Pages servies par Next.js (ADR 0020) : même fil, lu par src/site/PageContent.tsx et le layout.
const nextPages={
 'studio.html':['Accueil','Mikado Studio'],
 'materiaux.html':['Accueil','Matières'],
 'rendez-vous.html':['Accueil','Rendez-vous'],
 'contact.html':['Accueil','Contact'],
 'mentions-legales.html':['Accueil','Mentions légales'],
 'conditions-generales-de-vente.html':['Accueil','Conditions générales de vente'],
 'politique-cookies.html':['Accueil','Politique cookies'],
 'politique-et-vie-privee.html':['Accueil','Politique de confidentialité'],
 'nuancier-fermob.html':['Accueil','Marques','Fermob','Nuancier Fermob'],
};
test('les pages Next.js ont leur fil d\'Ariane dans lib/render/navigation.ts',()=>{
 const {contentPageTrail}=require('../lib/render/navigation.ts');
 for(const [rel,expected] of Object.entries(nextPages)) assert.deepEqual(contentPageTrail(rel)?.map(c=>c.label),expected,rel);
});
