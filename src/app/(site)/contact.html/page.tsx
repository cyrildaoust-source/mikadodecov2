import type { Metadata } from 'next';
import { ContactContent } from '../../../site/contact/ContactContent';
import { breadcrumb, contentTrail } from '../../../site/legacy';
import { pageMetadata } from '../../../site/metadata';
import { ModuleScript } from '../../../site/ModuleScript';
import { NEXT_PAGES } from '../../../site/pages';

const [contactPage] = NEXT_PAGES;

export const metadata: Metadata = pageMetadata(contactPage);

export default async function ContactPage() {
  const trail = contentTrail(contactPage.rel);
  if (!trail) throw new Error('contact.html : fil d’Ariane absent de lib/render/navigation.js');
  const crumbs = await breadcrumb(trail, contactPage.path);
  return (
    <>
      <ContactContent breadcrumbHtml={crumbs.html} />
      <ModuleScript src="/pages/contact.js" />
    </>
  );
}
