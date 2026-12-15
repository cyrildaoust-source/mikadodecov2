import type { Metadata } from 'next';
import { breadcrumbHtml, PageContent } from '../../../site/PageContent';
import { pageMetadata } from '../../../site/metadata';
import { ModuleScript } from '../../../site/ModuleScript';
import { registeredPage } from '../../../site/pages';

const page = registeredPage('contact.html');

export const metadata: Metadata = pageMetadata(page);

export default async function ContactPage() {
  return (
    <>
      <PageContent rel={page.rel} breadcrumbHtml={await breadcrumbHtml(page)} />
      <ModuleScript src="/pages/contact.js" />
    </>
  );
}
