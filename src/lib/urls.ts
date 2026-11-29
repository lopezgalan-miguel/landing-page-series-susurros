/**
 * Construye la URL absoluta de una página a partir de `site` (el de astro.config, o Astro.site).
 * Las páginas llevan siempre barra final; se colapsan las barras repetidas y no se modifica `site`.
 */
export function absoluteUrl(path: string, site: string | URL | undefined | null): string {
  if (site === undefined || site === null || String(site).trim() === '') {
    throw new Error('absoluteUrl: falta `site`; defínelo en astro.config');
  }

  let origin: string;
  try {
    origin = new URL(String(site).trim()).origin;
  } catch {
    throw new Error(`absoluteUrl: \`site\` no es una URL absoluta: ${String(site)}`);
  }

  const segments = path.split('/').filter(Boolean);
  const pathname = segments.length === 0 ? '/' : `/${segments.join('/')}/`;
  return `${origin}${pathname}`;
}
