// Petites gardes de type partagées par les lecteurs de données externes (JSON de data/, Shopify, requêtes).

// Objet JSON quelconque : la lecture de ses champs reste à valider un par un.
export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// Paramètre de requête texte (Express lit aussi des tableaux et des objets) : sinon absent.
export function queryText(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

// Message lisible d'une erreur attrapée (toute valeur peut être levée en JavaScript).
export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
