// Páginas indexables de la web (frontend.md; web.md, «SEO técnico»): las del sitemap y, en T5, las
// de las migas. Función pura: recibe los ids de las colecciones, no importa astro:content.
// La 404 no está: lleva noindex y queda fuera del sitemap.

// Ruta de la página del autor (src/pages/mic-llorente.astro).
export const authorPath = '/mic-llorente/'

interface SiteContent {
  // Ids de `books`: una página por libro, /<id>/.
  bookIds: readonly string[]
  // Ids de `legal`: una página por entrada, /<id>/.
  legalIds: readonly string[]
  // Ids de `stories`: una página por relato, /relatos/<id>/.
  storyIds: readonly string[]
}

// Rutas con barra final, en el orden de la web: portada, libros, autor, legales y, al final, los relatos.
export const indexablePaths = ({ bookIds, legalIds, storyIds }: SiteContent): string[] => {
  return [
    '/',
    ...bookIds.map((id) => `/${id}/`),
    authorPath,
    ...legalIds.map((id) => `/${id}/`),
    ...storyIds.map((id) => `/relatos/${id}/`),
  ]
}
