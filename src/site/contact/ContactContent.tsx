import { ContactForm } from './ContactForm';

export function ContactContent({ breadcrumbHtml }: { breadcrumbHtml: string }) {
  return (
    <main id="contenu" className="page wrap">
      <div data-breadcrumb="" dangerouslySetInnerHTML={{ __html: breadcrumbHtml }} />
      <div className="pagehead"><h1 className="serif">Contacter la boutique d’Uccle</h1><p>Conseil produit, devis, livraison ou rendez-vous : écrivez-nous, nous revenons vers vous sous 48 h.</p></div>
      <ContactForm />
    </main>
  );
}
