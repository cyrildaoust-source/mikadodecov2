// Envoi d'une demande à POST /api/contact (formulaires de contact et de rendez-vous) et mesure de
// la demande envoyée. Mêmes contrôles et mêmes messages que les anciens modules de v3/pages/.
import { TRACK_EVENT, type TrackDetail } from './track-event';

export const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
export const RATE_LIMITED = 'Trop de tentatives. Patientez quelques minutes avant de réessayer.';
export const SEND_FAILED = "L'envoi a échoué. Réessayez ou écrivez à shop@mikadodeco.be.";

// Échec d'envoi : trop de demandes (429) ou toute autre erreur, chacune avec son message.
export class ContactRequestError extends Error {
  readonly reason: 'rate_limit' | 'server';
  constructor(reason: 'rate_limit' | 'server') {
    super(reason);
    this.reason = reason;
  }
}

export function failureMessage(failure: unknown): string {
  return failure instanceof ContactRequestError && failure.reason === 'rate_limit' ? RATE_LIMITED : SEND_FAILED;
}

// Champ texte d'un formulaire ; un fichier ou un champ absent vaut ''.
export function formText(data: FormData, key: string): string {
  const value = data.get(key);
  return typeof value === 'string' ? value : '';
}

function hasError(value: unknown): boolean {
  return typeof value !== 'object' || value === null || ('error' in value && Boolean(value.error));
}

export async function sendContactRequest(payload: Readonly<Record<string, string>>): Promise<void> {
  const res = await fetch('/api/contact', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (res.status === 429) throw new ContactRequestError('rate_limit');
  const body: unknown = await res.json();
  if (!res.ok || hasError(body)) throw new ContactRequestError('server');
}

export function trackLead(form: TrackDetail['data']['form']): void {
  const detail: TrackDetail = { name: 'generate_lead', data: { form } };
  document.dispatchEvent(new CustomEvent(TRACK_EVENT, { detail }));
}
