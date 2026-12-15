import type { Metadata } from 'next';
import { pageContent } from '../../../site/PageContent';
import { pageMetadata } from '../../../site/metadata';
import { ModuleScript } from '../../../site/ModuleScript';
import { registeredPage } from '../../../site/pages';

const page = registeredPage('studio.html');

export const metadata: Metadata = pageMetadata(page);

export default async function StudioPage() {
  return (
    <>
      {await pageContent(page)}
      <ModuleScript src="/pages/studio.js" />
    </>
  );
}
