// Corps brut de la requête, conservé par express.json({ verify }) dans app.ts pour la signature
// HMAC des webhooks Shopify (routes/api.ts).
import 'node:http';

declare module 'node:http' {
  interface IncomingMessage {
    rawBody?: Buffer;
  }
}
