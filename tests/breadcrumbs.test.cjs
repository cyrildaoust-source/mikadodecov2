// Fil d'Ariane rendu par le serveur sur les pages de contenu et les articles,
// identique à son JSON-LD (audit du 24 septembre 2026).
const {test,before,after}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const realFetch=global.fetch;
let server,base;
before(async()=>{
 process.env.SHOPIFY_STORE_DOMAIN='breadcrumbs.test';process.env.SHOPIFY_STOREFRONT_TOKEN='test';
 global.fetch=async()=>Response.json({data:{}});
 server=require('../server.ts').default.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));base=`http://127.0.0.1:${server.address().port}`;
});
after(async()=>{global.fetch=realFetch;await new Promise(r=>server.close(r));});
const trailOf=async p=>{
 const html=await(await realFetch(base+p,{headers:{Accept:'text/html'}})).text();
 const nav=(html.match(/<nav class="breadcrumb"[\s\S]*?<\/nav>/)||[''])[0];
 const labels=[...nav.matchAll(/<li>(?:<a href="[^"]*">([^<]*)<\/a>|<span aria-current="page">([^<]*)<\/span>)<\/li>/g)].map(m=>(m[1]||m[2]).replace(/&amp;/g,'&').replace(/&#39;/g,"'"));
 const ld=[...html.matchAll(/<script type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)].map(m=>JSON.parse(m[1])).filter(j=>j['@type']==='BreadcrumbList');
 return {labels,ld};
};
const pages={
 '/nuancier-fermob.html':['Accueil','Marques','Fermob','Nuancier Fermob'],
};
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
};
test('les pages Next.js ont leur fil d\'Ariane dans lib/render/navigation.ts',()=>{
 const {contentPageTrail}=require('../lib/render/navigation.ts');
 for(const [rel,expected] of Object.entries(nextPages)) assert.deepEqual(contentPageTrail(rel)?.map(c=>c.label),expected,rel);
});
test('les pages de contenu reçoivent leur fil d\'Ariane du serveur, identique au JSON-LD',async()=>{
 for(const [p,expected] of Object.entries(pages)){
  const {labels,ld}=await trailOf(p);
  assert.deepEqual(labels,expected,p);
  assert.equal(ld.length,1,p);
  assert.deepEqual(ld[0].itemListElement.map(e=>e.name),expected,p);
 }
});
