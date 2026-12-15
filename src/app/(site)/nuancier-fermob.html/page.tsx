import type { Metadata } from 'next';
import { pageContent } from '../../../site/PageContent';
import { pageMetadata } from '../../../site/metadata';
import { ModuleScript } from '../../../site/ModuleScript';
import { registeredPage } from '../../../site/pages';
import { Stylesheet } from '../../../site/Stylesheet';

const page = registeredPage('nuancier-fermob.html');

export const metadata: Metadata = pageMetadata(page);

export default async function NuancierFermobPage() {
  return (
    <>
      {/* Photos d'ambiance servies par fermob.com. */}
      <link rel="preconnect" href="https://www.fermob.com" />
      <Stylesheet href="/nuancier-fermob.css" />
      {await pageContent(page)}
      <ModuleScript src="/pages/nuancier-fermob.js" />
    </>
  );
}
