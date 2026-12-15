'use client';
// Demande de rendez-vous (ex-v3/pages/rendez-vous.js) : mêmes contrôles, même message composé,
// même appel à POST /api/contact. La mesure passe par `mikado:track`, relayé par le module de page.
import { useState, type FormEvent } from 'react';
import { EMAIL, failureMessage, formText, sendContactRequest, trackLead } from '../contact-request';

type Status =
  | { readonly kind: 'editing'; readonly error: string | null }
  | { readonly kind: 'sending' }
  | { readonly kind: 'sent' };

const SLOTS = ['Matin (10h30–13h)', 'Après-midi (13h–18h30)'] as const;

type Request = { readonly name: string; readonly email: string; readonly telephone: string; readonly date: string; readonly slot: string; readonly project: string };

function readRequest(data: FormData): Request {
  return {
    name: formText(data, 'name'), email: formText(data, 'email'), telephone: formText(data, 'telephone'),
    date: formText(data, 'date'), slot: formText(data, 'slot'), project: formText(data, 'projet_msg'),
  };
}

function validationError({ name, email }: Request): string | null {
  if (!name.trim()) return 'Indiquez votre nom.';
  if (!EMAIL.test(email)) return 'Indiquez un e-mail valide.';
  return null;
}

export function RendezVousForm() {
  const [status, setStatus] = useState<Status>({ kind: 'editing', error: null });

  async function onSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    const request = readRequest(new FormData(event.currentTarget));
    const error = validationError(request);
    if (error) return setStatus({ kind: 'editing', error });
    setStatus({ kind: 'sending' });
    const message = `Demande de rendez-vous showroom.\nDate souhaitée: ${request.date || 'à convenir'} · ${request.slot}\n${request.project}`.trim();
    try {
      await sendContactRequest({ name: request.name, email: request.email, telephone: request.telephone, projet: 'Prise de rendez-vous showroom', message, source: 'v3-rendez-vous' });
      setStatus({ kind: 'sent' });
      trackLead('rendez-vous');
    } catch (failure) {
      setStatus({ kind: 'editing', error: failureMessage(failure) });
      console.warn(failure);
    }
  }

  const sent = status.kind === 'sent';
  const sending = status.kind === 'sending';
  const error = status.kind === 'editing' ? status.error : null;

  return (
    <>
      <div className="rdv-form-card" data-form-wrap="" style={sent ? { display: 'none' } : undefined}>
        <h3 className="serif">Réserver une visite</h3>
        <p className="muted">On confirme votre créneau dans la journée.</p>
        <form className="form" data-rdv-form="" noValidate onSubmit={onSubmit}>
          <input type="text" name="hp_field" tabIndex={-1} autoComplete="off" aria-hidden="true" style={{ display: 'none' }} />
          <div className="field"><label htmlFor="r-name">Nom *</label><input id="r-name" name="name" type="text" autoComplete="name" required /></div>
          <div className="field"><label htmlFor="r-email">E-mail *</label><input id="r-email" name="email" type="email" autoComplete="email" required /></div>
          <div className="field"><label htmlFor="r-tel">Téléphone</label><input id="r-tel" name="telephone" type="tel" autoComplete="tel" /></div>
          <div className="formgrid2">
            <div className="field"><label htmlFor="r-date">Date souhaitée</label><input id="r-date" name="date" type="date" /></div>
            <div className="field"><label htmlFor="r-slot">Créneau</label><select id="r-slot" name="slot">{SLOTS.map((slot) => <option key={slot}>{slot}</option>)}</select></div>
          </div>
          <div className="field"><label htmlFor="r-msg">Votre projet (optionnel)</label><textarea id="r-msg" name="projet_msg" style={{ minHeight: 84 }} /></div>
          <p className="form-error" data-error="" role="alert" style={{ display: error ? 'block' : 'none' }}>{error}</p>
          <button className="btn btn--blue btn--block" type="submit" data-submit="" disabled={sending}>{sending ? 'Envoi…' : 'Demander ce rendez-vous'}</button>
        </form>
      </div>

      <div className="rdv-form-card" data-success="" style={{ display: sent ? 'block' : 'none' }}>
        <h3 className="serif">C&apos;est noté.</h3>
        <p className="muted">Merci. Nous vous confirmons votre créneau par e-mail dans la journée. À très vite au showroom.</p>
      </div>
    </>
  );
}
