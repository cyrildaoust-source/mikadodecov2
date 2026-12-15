import type { Metadata } from 'next';
import { pageContent } from '../../../site/PageContent';
import { pageMetadata } from '../../../site/metadata';
import { ModuleScript } from '../../../site/ModuleScript';
import { registeredPage } from '../../../site/pages';

const page = registeredPage('mentions-legales.html');

export const metadata: Metadata = pageMetadata(page);

export default async function MentionsLegalesPage() {
  return (
    <>
      {await pageContent(page)}
      <ModuleScript src="/pages/legal.js" />
    </>
  );
}
