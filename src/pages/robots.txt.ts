// robots.txt (web.md, «Visibilidad en buscadores de IA»): endpoint estático que se genera en la
// compilación con el `site` de astro.config.
import type { APIRoute } from 'astro';
import { robotsTxt } from '../lib/robots';

export const GET: APIRoute = ({ site }) =>
  new Response(robotsTxt(site), { headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
