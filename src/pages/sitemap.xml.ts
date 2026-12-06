// sitemap.xml (web.md, «SEO técnico»): un único urlset con las páginas indexables de
// lib/site-pages.ts y sus URL absolutas desde el `site` de astro.config. Sin la 404.
import type { APIRoute } from 'astro'
import { getCollection } from 'astro:content'
import { indexablePaths } from '../lib/site-pages'
import { absoluteUrl } from '../lib/urls'

// Escapa lo que no puede ir tal cual en el texto de un elemento XML.
const escapeXml = (text: string) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

export const GET: APIRoute = async ({ site }) => {
  const [books, legal, stories] = await Promise.all([
    getCollection('books'),
    getCollection('legal'),
    getCollection('stories'),
  ])
  const paths = indexablePaths({
    bookIds: books.map((book) => book.id),
    legalIds: legal.map((entry) => entry.id),
    storyIds: stories.map((story) => story.id),
  })
  const urls = paths
    .map((path) => `  <url><loc>${escapeXml(absoluteUrl(path, site))}</loc></url>`)
    .join('\n')
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls}
</urlset>
`
  return new Response(xml, { headers: { 'Content-Type': 'application/xml; charset=utf-8' } })
}
