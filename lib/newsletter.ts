// Inscription newsletter. Le formulaire classique /contact de la boutique Shopify
// refuse les envois serveur (403 « challenge ») : l'inscription passe par l'Admin API,
// avec un e-mail de secours à la boutique pour ne jamais perdre une adresse.
//
// Chaque inscription crée (ou met à jour) le client Shopify AVEC l'accord marketing par e-mail :
// c'est ce qui déclenche l'automatisation de bienvenue (code de bienvenue). L'origine de
// l'inscription (pied de page, popup) est posée en tag `newsletter-<origine>` (ADR 0017).
import { errorMessage, isRecord } from './guards.ts';

type Env = Record<string, string | undefined>;
type Mode = 'token' | 'credentials';
interface UserError {
  field?: string[] | null;
  message: string;
}
// Client Admin GraphQL : la forme de la réponse est celle de la requête envoyée.
export type AdminClient = (<T>(query: string, variables: Record<string, unknown>) => Promise<T>) & { mode?: Mode; label: string };
interface CreateResult { customerCreate: { customer: { id: string } | null; userErrors: UserError[] } }
interface FindResult { customers: { nodes: { id: string; defaultEmailAddress?: { marketingState?: string } | null }[] } }
interface TagResult { tagsAdd: { userErrors: UserError[] } }
interface SubscribeResult extends TagResult { customerEmailMarketingConsentUpdate: { userErrors: UserError[] } }
export type Saved = 'created' | 'already' | 'subscribed';

const TAGS = ['newsletter', 'site-web'];
const SOURCES: Record<string, string> = { footer: 'newsletter-footer', popup: 'newsletter-popup' };
const CONSENT = { marketingState: 'SUBSCRIBED', marketingOptInLevel: 'SINGLE_OPT_IN' };

const CREATE = `mutation NewsletterCreate($input: CustomerInput!) {
  customerCreate(input: $input) { customer { id } userErrors { field message } } }`;
const FIND = `query NewsletterCustomer($query: String!) { customers(first: 1, query: $query) { nodes { id defaultEmailAddress { marketingState } } } }`;
const TAG = `mutation NewsletterTag($id: ID!, $tags: [String!]!) { tagsAdd(id: $id, tags: $tags) { userErrors { field message } } }`;
const SUBSCRIBE = `mutation NewsletterConsent($input: CustomerEmailMarketingConsentUpdateInput!, $id: ID!, $tags: [String!]!) {
  customerEmailMarketingConsentUpdate(input: $input) { userErrors { field message } }
  tagsAdd(id: $id, tags: $tags) { userErrors { field message } } }`;
const PING = `{ shop { name } }`;

// Application du Dev Dashboard : identifiant + secret échangés contre un jeton de
// 24 h (client credentials grant). Un ancien jeton Admin fixe reste accepté.
let cached: { store: string; token: string; expiresAt: number } | null = null;
async function exchangedToken(store: string, env: Env): Promise<string> {
  if (cached && cached.store === store && cached.expiresAt > Date.now() + 60_000) return cached.token;
  const r = await fetch(`https://${store}/admin/oauth/access_token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'client_credentials', client_id: env.SHOPIFY_ADMIN_CLIENT_ID || '', client_secret: env.SHOPIFY_ADMIN_CLIENT_SECRET || '' }),
  });
  if (!r.ok) {
    const responseText = await r.text();
    const errorCode = responseText.match(/Oauth error ([a-z_]+)/i)?.[1]
      || responseText.match(/"error"\s*:\s*"([a-z_]+)"/i)?.[1]
      || 'unknown';
    throw new Error(`Shopify jeton ${r.status} (${errorCode})`);
  }
  const grant: unknown = await r.json();
  if (!isRecord(grant) || typeof grant.access_token !== 'string') throw new Error('Shopify jeton : réponse sans access_token');
  const expiresIn = typeof grant.expires_in === 'number' ? grant.expires_in : 0;
  cached = { store, token: grant.access_token, expiresAt: Date.now() + (expiresIn || 3600) * 1000 };
  return grant.access_token;
}
async function accessToken(store: string, env: Env, mode: Mode): Promise<string> {
  if (mode === 'token') return env.SHOPIFY_ADMIN_TOKEN || '';
  return exchangedToken(store, env);
}
// Un seul nouvel essai après 800 ms sur une limite de débit (429) ou une panne passagère (5xx) :
// c'est la cause probable des inscriptions tombées en « finalisée manuellement ».
const RETRY_MS = 800;
function client(store: string, env: Env, mode: Mode): AdminClient {
  const url = `https://${store}/admin/api/${env.SHOPIFY_ADMIN_API_VERSION || '2026-07'}/graphql.json`;
  const post = async (query: string, variables: Record<string, unknown>) => fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Shopify-Access-Token': await accessToken(store, env, mode) }, body: JSON.stringify({ query, variables }) });
  const request = async <T>(query: string, variables: Record<string, unknown>): Promise<T> => {
    let r = await post(query, variables);
    if (r.status === 429 || r.status >= 500) {
      await new Promise(resolve => setTimeout(resolve, RETRY_MS));
      r = await post(query, variables);
    }
    if (!r.ok) throw new Error(`Shopify Admin ${r.status}`);
    const { data, errors }: { data: T; errors?: { message: string }[] } = await r.json();
    if (errors?.length) throw new Error(errors.map(e => e.message).join('; '));
    return data;
  };
  return Object.assign(request, { mode, label: mode === 'token' ? 'jeton fixe' : 'identifiants' });
}
// Les clients Admin configurés, dans l'ordre d'essai : le jeton fixe, puis les identifiants
// (jeton de 24 h). Un échec du premier (jeton révoqué, portée manquante) n'empêche plus le second.
function adminClients(env: Env = process.env): AdminClient[] {
  const store = env.SHOPIFY_ADMIN_DOMAIN || env.SHOPIFY_STORE_DOMAIN;
  if (!store) return [];
  const list: AdminClient[] = [];
  if (env.SHOPIFY_ADMIN_TOKEN) list.push(client(store, env, 'token'));
  if (env.SHOPIFY_ADMIN_CLIENT_ID && env.SHOPIFY_ADMIN_CLIENT_SECRET) list.push(client(store, env, 'credentials'));
  return list;
}
const failIf = (errors: readonly UserError[] | null | undefined): void => { if (errors?.length) throw new Error(errors.map(e => e.message).join('; ')); };
const tagsFor = (source: string): string[] => [...TAGS, ...(SOURCES[source] ? [SOURCES[source]] : [])];

// Crée le client abonné, ou abonne le client existant portant cette adresse.
async function subscribeInShopify(email: string, admin: AdminClient, { source = '' } = {}): Promise<Saved> {
  const tags = tagsFor(source);
  const created = (await admin<CreateResult>(CREATE, { input: { email, tags, emailMarketingConsent: CONSENT } })).customerCreate;
  if (created.customer) return 'created';
  if (!created.userErrors.some(e => (e.field || []).includes('email'))) failIf(created.userErrors);
  const found = (await admin<FindResult>(FIND, { query: `email:"${email.replace(/"/g, '')}"` })).customers.nodes[0];
  const id = found?.id;
  if (!found || !id) { failIf(created.userErrors); throw new Error('client introuvable après refus de création'); }
  // Déjà abonné : on pose seulement les tags (aucun nouvel accord → l'automatisation de bienvenue ne repart
  // pas, le site le dit honnêtement : « already »). Sinon, l'accord marketing est posé → mail de bienvenue.
  if (found.defaultEmailAddress?.marketingState === 'SUBSCRIBED') {
    failIf((await admin<TagResult>(TAG, { id, tags })).tagsAdd.userErrors);
    return 'already';
  }
  const updated = await admin<SubscribeResult>(SUBSCRIBE, { id, tags, input: { customerId: id, emailMarketingConsent: CONSENT } });
  failIf(updated.customerEmailMarketingConsentUpdate.userErrors);
  failIf(updated.tagsAdd.userErrors);
  return 'subscribed';
}
// Essaie chaque client Admin configuré ; renvoie { saved, reasons } (reasons = échecs, par mode).
async function subscribe(email: string, { source = '', env = process.env, clients = adminClients(env) }: { source?: string; env?: Env; clients?: AdminClient[] } = {}): Promise<{ saved: Saved | null; reasons: string[] }> {
  const reasons: string[] = [];
  for (const admin of clients) {
    try { return { saved: await subscribeInShopify(email, admin, { source }), reasons }; }
    catch (e) { reasons.push(`${admin.label} : ${errorMessage(e)}`); }
  }
  if (!clients.length) reasons.push('application Shopify non configurée');
  return { saved: null, reasons };
}

// État de l'application Admin pour /api/health : chaque mode configuré est sondé par une lecture
// `shop { name }` (jamais d'écriture), au plus une fois par 5 minutes.
interface AdminStatus {
  admin: 'ok' | 'down' | 'non configurée';
  modes: Record<string, string>;
}
let statusCache: { at: number; value: AdminStatus } | null = null;
async function adminStatus(env: Env = process.env, { clients = adminClients(env), now = Date.now() }: { clients?: AdminClient[]; now?: number } = {}): Promise<AdminStatus> {
  if (statusCache && now - statusCache.at < 5 * 60_000) return statusCache.value;
  const modes: Record<string, string> = {};
  for (const admin of clients) {
    try { await admin(PING, {}); modes[admin.label] = 'ok'; }
    catch (e) { modes[admin.label] = 'down: ' + errorMessage(e); }
  }
  const value: AdminStatus = clients.length ? { admin: Object.values(modes).includes('ok') ? 'ok' : 'down', modes } : { admin: 'non configurée', modes };
  statusCache = { at: now, value };
  return value;
}
const resetStatusCache = () => { statusCache = null; };

async function notifyByEmail(email: string, reason: string, env: Env = process.env): Promise<boolean> {
  if (!env.RESEND_API_KEY) return false;
  const r = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { 'Authorization': `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from: env.CONTACT_FROM || 'Mikado Deco (site) <no-reply@mikadodeco.be>',
      to: env.NEWSLETTER_TO || env.CONTACT_TO || 'shop@mikadodeco.be',
      subject: `Inscription newsletter à ajouter dans Shopify — ${email}`,
      text: `Adresse : ${email}\nReçue le : ${new Date().toISOString()}\n\nElle n'a pas pu être enregistrée automatiquement dans Shopify (${reason}).\nÀ ajouter aux abonnés e-mail, avec les tags ${TAGS.join(', ')}.`,
    }),
  });
  return r.ok;
}

export { adminStatus, resetStatusCache, subscribe, notifyByEmail, SOURCES };
