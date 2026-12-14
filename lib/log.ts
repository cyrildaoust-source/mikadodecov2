// Journal structuré — Mikado Deco
// --------------------------------
// Une ligne JSON par événement, lisible et filtrable dans les logs Vercel
// (et par un futur log drain). `logEvent('error', { msg, path })` écrit sur
// stderr ; les autres niveaux sur stdout. Aucune dépendance.
//
// Champs toujours présents : ts (ISO), level. Le reste vient de l'appelant
// (route, status, ms, requestId…). Les valeurs non sérialisables sont ignorées.

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

export function logEvent(level: LogLevel, fields: Readonly<Record<string, unknown>> = {}): void {
  const line = JSON.stringify({ ts: new Date().toISOString(), level, ...fields }, (_key, value: unknown) => {
    if (value instanceof Error) return { message: value.message, stack: shortStack(value) };
    return value;
  });
  (level === 'error' || level === 'warn' ? console.error : console.log)(line);
}

// Les 4 premières lignes de la pile suffisent à localiser une erreur ; au-delà,
// c'est du bruit dans les logs (et du volume facturé par un drain).
export function shortStack(error: { readonly stack?: string } | null | undefined, lines = 4): string {
  return String(error?.stack || '').split('\n').slice(0, lines).join('\n');
}
