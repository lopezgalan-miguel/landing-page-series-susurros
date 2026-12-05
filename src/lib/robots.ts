// robots.txt (web.md, «Visibilidad en buscadores de IA»): un grupo con `Allow: /` por cada bot de
// la tabla de web.md, otro para el resto y la línea Sitemap con la URL absoluta. Función pura: el
// dominio llega en `site` (context.site), no se escribe aquí.
import { absoluteUrl } from './urls';

// Búsqueda con IA, búsqueda clásica y entrenamiento. Los de entrenamiento se permiten mientras
// ADR-008 siga pendiente.
export const allowedBots = [
  'OAI-SearchBot',
  'ChatGPT-User',
  'Claude-SearchBot',
  'Claude-User',
  'PerplexityBot',
  'Googlebot',
  'Bingbot',
  'GPTBot',
  'ClaudeBot',
  'Google-Extended',
  'CCBot',
] as const;

export function robotsTxt(site: string | URL | undefined | null): string {
  // absoluteUrl valida `site` y da su origen; el sitemap es un archivo en la raíz, sin la barra
  // final que llevan las páginas.
  const sitemap = new URL('sitemap.xml', absoluteUrl('/', site)).href;
  const groups = [...allowedBots, '*'].map((bot) => `User-agent: ${bot}\nAllow: /`);
  return `${groups.join('\n\n')}\n\nSitemap: ${sitemap}\n`;
}
