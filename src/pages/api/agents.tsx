// Extrait markdown d'une page Next.js pour les agents qui préfèrent text/markdown (src/proxy.ts
// les envoie ici). Même conversion qu'Express (lib/render/agents.js → htmlToMarkdown).
import type { NextApiRequest, NextApiResponse } from 'next';
import { renderToStaticMarkup } from 'react-dom/server';
import { htmlToMarkdown, ORIGIN } from '../../site/legacy';
import { breadcrumbHtml, PageContent } from '../../site/PageContent';
import { pageForRel } from '../../site/pages';

const escapeAttr = (value: string): string =>
  value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export default async function handler(req: NextApiRequest, res: NextApiResponse): Promise<void> {
  const rel = req.query.page;
  const page = typeof rel === 'string' ? pageForRel(rel) : undefined;
  if (!page) {
    res.status(404).end();
    return;
  }
  const main = renderToStaticMarkup(<PageContent rel={page.rel} breadcrumbHtml={await breadcrumbHtml(page)} />);
  const html = `<title>${escapeAttr(page.title)}</title><meta name="description" content="${escapeAttr(page.description)}" />${main}`;
  res.setHeader('Cache-Control', 'public, max-age=0, must-revalidate');
  res.setHeader('Vary', 'Accept');
  res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
  res.send(htmlToMarkdown(html, ORIGIN + page.path));
}
