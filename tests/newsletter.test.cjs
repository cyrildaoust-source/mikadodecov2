const {test,before,after,beforeEach}=require('node:test');
const assert=require('node:assert/strict');
const realFetch=global.fetch;
let server,base,calls,admin,resend,ip=0;

before(async()=>{
 process.env.SHOPIFY_STORE_DOMAIN='newsletter.test';process.env.SHOPIFY_STOREFRONT_TOKEN='test';
 global.fetch=async(url,options={})=>{
  const {hostname,pathname}=new URL(url);
  if(hostname==='api.resend.com'){calls.push({resend:JSON.parse(options.body)});return new Response('{}',{status:resend});}
  assert.equal(hostname,'newsletter.test');
  if(pathname==='/admin/oauth/access_token'){
   calls.push({token:Object.fromEntries(new URLSearchParams(options.body))});
   return Response.json({access_token:'admin-token',expires_in:86399});
  }
  const {query,variables}=JSON.parse(options.body);
  if(pathname.startsWith('/admin/api/')){
   const token=options.headers['X-Shopify-Access-Token'];
   if(token==='stale-token'){calls.push({stale:true});return new Response('{}',{status:401});}   // ancien jeton fixe révoqué
   assert.equal(token,'admin-token');
   calls.push({query:(query.match(/(mutation|query) (\w+)/)||[])[2]||'ping',variables});
   return admin(query,variables);
  }
  return Response.json({data:{}});
 };
 server=require('../server.ts').default.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));base=`http://127.0.0.1:${server.address().port}`;
});
after(async()=>{global.fetch=realFetch;await new Promise(r=>server.close(r));});
beforeEach(()=>{calls=[];resend=200;process.env.SHOPIFY_ADMIN_TOKEN='admin-token';process.env.RESEND_API_KEY='resend';delete process.env.SHOPIFY_ADMIN_CLIENT_ID;delete process.env.SHOPIFY_ADMIN_CLIENT_SECRET;});

// Chaque test utilise sa propre adresse IP : le limiteur anti-abus reste actif.
const subscribe=(email,extra={})=>realFetch(base+'/api/newsletter',{method:'POST',headers:{'Content-Type':'application/json','X-Forwarded-For':`10.0.0.${++ip}`},body:JSON.stringify({email,...extra})});

test('a new address becomes a subscribed Shopify customer, without a fallback email',async()=>{
 admin=()=>Response.json({data:{customerCreate:{customer:{id:'gid://shopify/Customer/1'},userErrors:[]}}});
 const r=await subscribe(' Lea@Example.be ');
 assert.equal(r.status,200);assert.deepEqual(await r.json(),{ok:true,saved:'created'});
 assert.equal(calls.length,1);
 assert.deepEqual(calls[0].variables.input,{email:'lea@example.be',tags:['newsletter','site-web'],emailMarketingConsent:{marketingState:'SUBSCRIBED',marketingOptInLevel:'SINGLE_OPT_IN'}});
});

test('an existing customer is subscribed and tagged instead of being duplicated',async()=>{
 admin=query=>/customerCreate/.test(query)?Response.json({data:{customerCreate:{customer:null,userErrors:[{field:['email'],message:'Email has already been taken'}]}}})
  :/customers\(/.test(query)?Response.json({data:{customers:{nodes:[{id:'gid://shopify/Customer/7'}]}}})
  :Response.json({data:{customerEmailMarketingConsentUpdate:{userErrors:[]},tagsAdd:{userErrors:[]}}});
 const r=await subscribe('client@example.be');
 assert.deepEqual(await r.json(),{ok:true,saved:'subscribed'});
 assert.deepEqual(calls.map(c=>c.query),['NewsletterCreate','NewsletterCustomer','NewsletterConsent']);
 assert.equal(calls[1].variables.query,'email:"client@example.be"');
 assert.equal(calls[2].variables.id,'gid://shopify/Customer/7');
 assert.equal(calls[2].variables.input.emailMarketingConsent.marketingState,'SUBSCRIBED');
});

test('when Shopify refuses, the shop receives the address by email',async()=>{
 admin=()=>new Response('{}',{status:403});
 const r=await subscribe('secours@example.be');
 assert.deepEqual(await r.json(),{ok:true,saved:'email'});
 const mail=calls.find(c=>c.resend).resend;
 assert.equal(mail.to,'shop@mikadodeco.be');assert.match(mail.subject,/secours@example\.be/);assert.match(mail.text,/Shopify Admin 403/);
});

test('without an Admin token, the address is still kept by email',async()=>{
 delete process.env.SHOPIFY_ADMIN_TOKEN;
 const r=await subscribe('sans-jeton@example.be');
 assert.deepEqual(await r.json(),{ok:true,saved:'email'});
 assert.equal(calls.length,1);assert.match(calls[0].resend.text,/application Shopify non configurée/);
});

test('the visitor is never told they are subscribed when nothing was saved',async()=>{
 admin=()=>new Response('{}',{status:500});resend=500;
 const r=await subscribe('perdu@example.be');
 assert.equal(r.status,502);assert.deepEqual(await r.json(),{error:'delivery_failed'});
});

test('an invalid address is rejected before any call',async()=>{
 const r=await subscribe('pas-un-email');
 assert.equal(r.status,400);assert.equal(calls.length,0);
});

test('a Dev Dashboard app exchanges its credentials once, then reuses the 24-hour token',async()=>{
 delete process.env.SHOPIFY_ADMIN_TOKEN;process.env.SHOPIFY_ADMIN_CLIENT_ID='client';process.env.SHOPIFY_ADMIN_CLIENT_SECRET='secret';
 admin=()=>Response.json({data:{customerCreate:{customer:{id:'gid://shopify/Customer/2'},userErrors:[]}}});
 assert.deepEqual(await(await subscribe('un@example.be')).json(),{ok:true,saved:'created'});
 assert.deepEqual(await(await subscribe('deux@example.be')).json(),{ok:true,saved:'created'});
 const tokens=calls.filter(c=>c.token);
 assert.equal(tokens.length,1);
 assert.deepEqual(tokens[0].token,{grant_type:'client_credentials',client_id:'client',client_secret:'secret'});
});

test('l’origine de l’inscription (pied de page, popup) devient un tag Shopify ; une origine inconnue est ignorée (ADR 0017)',async()=>{
 admin=()=>Response.json({data:{customerCreate:{customer:{id:'gid://shopify/Customer/3'},userErrors:[]}}});
 assert.deepEqual(await(await subscribe('popup@example.be',{source:'popup'})).json(),{ok:true,saved:'created'});
 assert.deepEqual(calls[0].variables.input.tags,['newsletter','site-web','newsletter-popup']);
 calls=[];
 await subscribe('footer@example.be',{source:'footer'});
 assert.deepEqual(calls[0].variables.input.tags,['newsletter','site-web','newsletter-footer']);
 calls=[];
 await subscribe('autre@example.be',{source:'<script>'});
 assert.deepEqual(calls[0].variables.input.tags,['newsletter','site-web']);
});

test('un jeton fixe révoqué n’empêche plus l’inscription : les identifiants de l’application prennent le relais, sans e-mail de secours',async()=>{
 process.env.SHOPIFY_ADMIN_TOKEN='stale-token';process.env.SHOPIFY_ADMIN_CLIENT_ID='client';process.env.SHOPIFY_ADMIN_CLIENT_SECRET='secret';
 admin=()=>Response.json({data:{customerCreate:{customer:{id:'gid://shopify/Customer/4'},userErrors:[]}}});
 const r=await subscribe('relais@example.be',{source:'popup'});
 assert.deepEqual(await r.json(),{ok:true,saved:'created'});
 assert.ok(calls.some(c=>c.stale),'le jeton fixe a été essayé');
 assert.equal(calls.filter(c=>c.query==='NewsletterCreate').length,1,'puis la création avec le jeton échangé (déjà en cache depuis le test précédent)');
 assert.equal(calls.filter(c=>c.resend).length,0,'aucun repli par e-mail');
});

test('/api/health sonde l’application Admin de la newsletter, par mode, sans écriture',async()=>{
 const {resetStatusCache}=require('../lib/newsletter.ts');
 resetStatusCache();
 admin=query=>/shop/.test(query)?Response.json({data:{shop:{name:'Mikado'}}}):Response.json({data:{}});
 const r=await realFetch(base+'/api/health');
 const body=await r.json();
 assert.equal(body.newsletter.admin,'ok');assert.deepEqual(body.newsletter.modes,{'jeton fixe':'ok'});
 assert.deepEqual(calls.map(c=>c.query),['ping'],'une seule lecture, aucune mutation');
 resetStatusCache();
 delete process.env.SHOPIFY_ADMIN_TOKEN;
 assert.equal((await(await realFetch(base+'/api/health')).json()).newsletter.admin,'non configurée');
});

test('une panne passagère de Shopify (503) est réessayée une fois avant tout repli',async()=>{
 let n=0;
 admin=()=>++n===1?new Response('{}',{status:503}):Response.json({data:{customerCreate:{customer:{id:'gid://shopify/Customer/5'},userErrors:[]}}});
 const r=await subscribe('reessai@example.be');
 assert.deepEqual(await r.json(),{ok:true,saved:'created'});
 assert.equal(calls.filter(c=>c.query==='NewsletterCreate').length,2,'deux essais, aucun e-mail de secours');
 assert.equal(calls.filter(c=>c.resend).length,0);
});

test('une adresse déjà abonnée reçoit ses tags mais aucun nouvel accord, et le site le sait (saved: already)',async()=>{
 admin=query=>/customerCreate/.test(query)?Response.json({data:{customerCreate:{customer:null,userErrors:[{field:['email'],message:'Email has already been taken'}]}}})
  :/customers\(/.test(query)?Response.json({data:{customers:{nodes:[{id:'gid://shopify/Customer/8',defaultEmailAddress:{marketingState:'SUBSCRIBED'}}]}}})
  :Response.json({data:{tagsAdd:{userErrors:[]}}});
 const r=await subscribe('cyril@example.be',{source:'popup'});
 assert.deepEqual(await r.json(),{ok:true,saved:'already'});
 assert.deepEqual(calls.map(c=>c.query),['NewsletterCreate','NewsletterCustomer','NewsletterTag']);
 assert.deepEqual(calls[2].variables.tags,['newsletter','site-web','newsletter-popup']);
});
