// Server-only Shopify transport. Credentials never reach browser modules.
const SHOPIFY_STORE   = process.env.SHOPIFY_STORE_DOMAIN;    // e.g. mystore.myshopify.com
const SHOPIFY_TOKEN   = process.env.SHOPIFY_STOREFRONT_TOKEN; // public Storefront API token
const SHOPIFY_VERSION = process.env.SHOPIFY_API_VERSION || '2024-10';
const SHOPIFY_URL     = SHOPIFY_STORE
  ? `https://${SHOPIFY_STORE}/api/${SHOPIFY_VERSION}/graphql.json`
  : null;

if (!SHOPIFY_URL || !SHOPIFY_TOKEN) {
  console.warn('Shopify non configure — SHOPIFY_STORE_DOMAIN ou SHOPIFY_STOREFRONT_TOKEN manquant dans .env\n');
}

// Les lectures sont réessayées deux fois après une coupure réseau, un 429 ou un 5xx :
// un index filtrable enchaîne des dizaines d'appels et un seul échec transitoire
// suffisait à renvoyer la page en 503. Les mutations (panier, newsletter…) ne sont
// jamais rejouées, pour ne pas les exécuter deux fois.
import { recordShopifyCall } from '../request-log.ts';
import { errorMessage } from '../guards.ts';
const RETRY_DELAYS = [250, 750];
const wait = (ms: number): Promise<void> => new Promise(resolve => setTimeout(resolve, ms));
class TransientError extends Error {}

interface GraphQLError {
  message?: string;
  extensions?: { code?: string };
}
// Réponse GraphQL : la forme de `data` est fixée par la requête envoyée (lib/shopify/queries.ts).
interface GraphQLResponse<T> {
  data: T;
  errors?: GraphQLError[];
}

async function requestOnce<T>(url: string, query: string, variables: Record<string, unknown>): Promise<T> {
  let res;
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Shopify-Storefront-Access-Token': SHOPIFY_TOKEN || '',
      },
      body: JSON.stringify({ query, variables }),
    });
  } catch (error) {
    throw new TransientError(errorMessage(error));
  }
  if (!res.ok) {
    const Failure = res.status === 429 || res.status >= 500 ? TransientError : Error;
    throw new Failure(`Shopify API ${res.status}: ${res.statusText}`);
  }
  const { data, errors }: GraphQLResponse<T> = await res.json();
  if (errors?.length) {
    // Réessayable : limitation de débit, ou erreur interne passagère de Shopify (« Internal error.
    // Looks like something went wrong on our end. », vue pendant les constructions d'index).
    const transient = errors.some(e => e.extensions?.code === 'THROTTLED' || e.extensions?.code === 'INTERNAL_SERVER_ERROR' || /^Internal error/i.test(e.message || ''));
    throw new (transient ? TransientError : Error)(errors.map(e => e.message).join('; '));
  }
  return data;
}

async function shopifyFetch<T>(query: string, variables: Record<string, unknown> = {}): Promise<T> {
  if (!SHOPIFY_URL) throw new Error('Shopify non configure — verifiez SHOPIFY_STORE_DOMAIN dans .env');
  const retries = /\bmutation\b/.test(query) ? [] : RETRY_DELAYS;
  const t0 = performance.now();
  try {
    for (let attempt = 0; ; attempt++) {
      try {
        return await requestOnce<T>(SHOPIFY_URL, query, variables);
      } catch (error) {
        const delay = retries[attempt];
        if (!(error instanceof TransientError) || delay === undefined) throw new Error(errorMessage(error));
        await wait(delay);
      }
    }
  } finally {
    recordShopifyCall(performance.now() - t0);   // Server-Timing + journal de la requête en cours (no-op hors requête)
  }
}

export { shopifyFetch };
