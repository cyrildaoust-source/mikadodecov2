'use client';
// Formulaire de contact (ex-v3/pages/contact.js) : mêmes contrôles, mêmes messages, même appel
// à POST /api/contact. La mesure passe par l'événement `mikado:track`, que le module de page
// v3/pages/contact.js relaie à tracking.mjs (une seule instance du consentement par page).
import { useState, type FormEvent } from 'react';
import { TRACK_EVENT, type TrackDetail } from '../track-event';

type Status =
  | { readonly kind: 'editing'; readonly error: string | null }
  | { readonly kind: 'sending' }
  | { readonly kind: 'sent' };

type ContactFields = { readonly name: string; readonly email: string; readonly message: string };

type ContactResponse = { readonly error?: unknown };

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const RATE_LIMIT = 'rate_limit';
const SUBJECTS = ['Conseil produit', 'Demande de devis', 'Prise de rendez-vous showroom', 'Question livraison', 'Après-vente', 'Autre'] as const;

function text(data: FormData, key: string): string {
  const value = data.get(key);
  return typeof value === 'string' ? value : '';
}

function validationError({ name, email, message }: ContactFields): string | null {
  if (!name.trim()) return 'Indiquez votre nom.';
  if (!EMAIL.test(email)) return 'Indiquez un e-mail valide.';
  if (message.trim().length < 4) return 'Votre message est un peu court.';
  return null;
}

function isContactResponse(value: unknown): value is ContactResponse {
  return typeof value === 'object' && value !== null;
}

async function send(data: FormData): Promise<void> {
  const fields: Record<string, string> = {};
  for (const [key, value] of data.entries()) if (typeof value === 'string') fields[key] = value;
  const res = await fetch('/api/contact', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...fields, source: 'v3-contact' }),
  });
  if (res.status === 429) throw new Error(RATE_LIMIT);
  const body: unknown = await res.json();
  if (!res.ok || !isContactResponse(body) || body.error) throw new Error('server');
}

function track(detail: TrackDetail): void {
  document.dispatchEvent(new CustomEvent(TRACK_EVENT, { detail }));
}

export function ContactForm() {
  const [status, setStatus] = useState<Status>({ kind: 'editing', error: null });

  async function onSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const error = validationError({ name: text(data, 'name'), email: text(data, 'email'), message: text(data, 'message') });
    if (error) return setStatus({ kind: 'editing', error });
    setStatus({ kind: 'sending' });
    try {
      await send(data);
      setStatus({ kind: 'sent' });
      track({ name: 'generate_lead', data: { form: 'contact' } });
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (failure) {
      const rateLimited = failure instanceof Error && failure.message === RATE_LIMIT;
      setStatus({
        kind: 'editing',
        error: rateLimited
          ? 'Trop de tentatives. Patientez quelques minutes avant de réessayer.'
          : "L'envoi a échoué. Réessayez ou écrivez à shop@mikadodeco.be.",
      });
    }
  }

  const sent = status.kind === 'sent';
  const sending = status.kind === 'sending';
  const error = status.kind === 'editing' ? status.error : null;

  return (
    <>
      <div className="formwrap" data-form-wrap="" style={sent ? { display: 'none' } : undefined}>
        <form className="form" data-contact-form="" noValidate onSubmit={onSubmit}>
          <input type="text" name="hp_field" tabIndex={-1} autoComplete="off" aria-hidden="true" style={{ display: 'none' }} />
          <div className="formgrid2">
            <div className="field"><label htmlFor="c-name">Nom *</label><input id="c-name" name="name" type="text" autoComplete="name" required /></div>
            <div className="field"><label htmlFor="c-email">E-mail *</label><input id="c-email" name="email" type="email" autoComplete="email" required /></div>
          </div>
          <div className="formgrid2">
            <div className="field"><label htmlFor="c-tel">Téléphone</label><input id="c-tel" name="telephone" type="tel" autoComplete="tel" /></div>
            <div className="field"><label htmlFor="c-projet">Sujet</label>
              <select id="c-projet" name="projet" defaultValue="">
                <option value="">Sélectionner…</option>
                {SUBJECTS.map((subject) => <option key={subject}>{subject}</option>)}
              </select>
            </div>
          </div>
          <div className="field"><label htmlFor="c-msg">Message *</label><textarea id="c-msg" name="message" required /></div>
          <p className="form-error" data-error="" role="alert" style={{ display: error ? 'block' : 'none' }}>{error}</p>
          <button className="btn btn--solid" type="submit" data-submit="" disabled={sending}>{sending ? 'Envoi…' : 'Envoyer'}</button>
          <p style={{ fontSize: 'var(--fs-meta)', color: 'var(--subtle)' }}>En envoyant ce message, vous acceptez d&apos;être recontacté au sujet de votre demande.</p>
        </form>

        <aside className="form-aside">
          <h3 className="serif">Le showroom</h3>
          <p>
            <a href="mailto:shop@mikadodeco.be">shop@mikadodeco.be</a><br />
            <a href="tel:+32493837983">+32 (0)493 83 79 83</a><br />
            75 Rue du Doyenné<br />
            1180 Uccle, Bruxelles
          </p>
          <table className="hours">
            <tbody>
              <tr><td>Mardi – Samedi</td><td>10h30 – 18h30</td></tr>
              <tr><td>Dimanche et lundi</td><td>Fermé</td></tr>
            </tbody>
          </table>
          <p style={{ marginTop: 16 }}>Visites sur rendez-vous. <a href="/rendez-vous.html">Réserver une visite</a>.</p>
        </aside>
      </div>

      <div className="form-success" data-success="" style={{ display: sent ? 'block' : 'none' }}>
        <h2 className="serif">Message envoyé</h2>
        <p style={{ color: 'var(--muted)' }}>Merci ! Nous revenons vers vous sous 48 h.</p>
      </div>
    </>
  );
}
