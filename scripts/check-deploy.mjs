// Comprobación tras desplegar (spec 009 y web.md, «Despliegue»). Pide el sitio publicado en la URL de
// `site` (astro.config) y falla si algo no cumple: que se sirve lo recién compilado en dist/, las
// redirecciones 301 a https sin www, la 404, la caché de /_astro/ y del HTML, la compresión y cada página
// con cada bot de web.md. El workflow de despliegue la ejecuta tras publicar; en local:
//   pnpm build && pnpm check:deploy
import { randomUUID } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import config from '../astro.config.mjs';

const dist = fileURLToPath(new URL('../dist/', import.meta.url));
const site = new URL(config.site ?? '');
const origin = `https://${site.host}`;

// Identificadores de los bots de web.md («Visibilidad en buscadores de IA»). Google-Extended no tiene
// agente propio (rastrea Googlebot): se pide con su nombre por si el servidor o un CDN filtraran por él.
const BOTS = {
  'OAI-SearchBot':
    'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; OAI-SearchBot/1.0; +https://openai.com/searchbot',
  'ChatGPT-User':
    'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; ChatGPT-User/1.0; +https://openai.com/bot',
  'Claude-SearchBot':
    'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; Claude-SearchBot/1.0; +Claude-SearchBot@anthropic.com)',
  'Claude-User':
    'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; Claude-User/1.0; +Claude-User@anthropic.com)',
  PerplexityBot:
    'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; PerplexityBot/1.0; +https://perplexity.ai/perplexitybot)',
  Googlebot:
    'Mozilla/5.0 (Linux; Android 6.0.1; Nexus 5X Build/MMB29P) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)',
  Bingbot:
    'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm) Chrome/131.0.0.0 Safari/537.36',
  GPTBot:
    'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; GPTBot/1.2; +https://openai.com/gptbot)',
  ClaudeBot:
    'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; ClaudeBot/1.0; +claudebot@anthropic.com)',
  'Google-Extended': 'Google-Extended',
  CCBot: 'CCBot/2.0 (https://commoncrawl.org/faq/)',
};
const BROWSER =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const ONE_YEAR = 31536000;
const SHORT_CACHE = 3600;

const failures = [];
let checks = 0;

function expect(ok, message) {
  checks += 1;
  if (!ok) failures.push(message);
}

/** Pide una URL sin seguir redirecciones. Un error de red cuenta como fallo y devuelve null. */
async function get(url, userAgent = BROWSER) {
  try {
    return await fetch(url, {
      redirect: 'manual',
      headers: { 'user-agent': userAgent, 'accept-encoding': 'br, gzip' },
      signal: AbortSignal.timeout(20_000),
    });
  } catch (error) {
    expect(false, `${url}: no responde (${error.cause?.code ?? error.message})`);
    return null;
  }
}

/** Rutas de las páginas de dist/: cada index.html es una URL con barra final. */
async function pagePaths() {
  const files = await readdir(dist, { recursive: true });
  return files
    .filter((file) => path.basename(file) === 'index.html')
    .map((file) => `/${path.dirname(file).split(path.sep).join('/')}/`.replace(/^\/\.\/$/, '/'))
    .sort();
}

const titleOf = (html) => /<title>([^<]*)<\/title>/.exec(html)?.[1];
const maxAge = (response) =>
  Number(/max-age=(\d+)/.exec(response.headers.get('cache-control') ?? '')?.[1] ?? NaN);

async function main() {
  const builtHome = await readFile(path.join(dist, 'index.html'), 'utf8').catch(() => {
    throw new Error('no hay dist/index.html: compila antes con pnpm build');
  });
  const pages = await pagePaths();
  const inner = pages.find((page) => page !== '/') ?? '/';

  // Se sirve lo recién compilado, en HTTPS, comprimido y con caché corta.
  const home = await get(`${origin}/`);
  if (home) {
    expect(home.status === 200, `${origin}/: responde ${home.status}, no 200`);
    expect(
      (await home.text()) === builtHome,
      `${origin}/: no es la portada de dist/ (¿se publicó otra versión?)`,
    );
    expect(
      /^(br|gzip|zstd)$/.test(home.headers.get('content-encoding') ?? ''),
      `${origin}/: el HTML no va comprimido`,
    );
    expect(
      maxAge(home) <= SHORT_CACHE,
      `${origin}/: el HTML no lleva caché corta (Cache-Control: ${home.headers.get('cache-control')})`,
    );
  }

  // Un único host: http y www van con 301 a https sin www, conservando la ruta.
  const target = `${origin}${inner}?origen=comprobacion`;
  for (const from of [
    `http://${site.host}`,
    `http://www.${site.host}`,
    `https://www.${site.host}`,
  ]) {
    const url = `${from}${inner}?origen=comprobacion`;
    const response = await get(url);
    if (!response) continue;
    expect(
      response.status === 301 && response.headers.get('location') === target,
      `${url}: responde ${response.status} hacia ${response.headers.get('location')}, no 301 hacia ${target}`,
    );
  }

  // Una URL que no existe: código 404 y la página 404 del sitio.
  const missing = `${origin}/${randomUUID()}/`;
  const notFound = await get(missing);
  if (notFound) {
    const expected = titleOf(await readFile(path.join(dist, '404.html'), 'utf8'));
    expect(notFound.status === 404, `${missing}: responde ${notFound.status}, no 404`);
    expect(
      titleOf(await notFound.text()) === expected,
      `${missing}: no sirve la página 404 del sitio`,
    );
  }

  // Archivos con huella: caché de un año.
  const asset = /\/_astro\/[^"'\s)]+/.exec(builtHome)?.[0];
  expect(Boolean(asset), 'dist/index.html no enlaza ningún archivo de /_astro/');
  if (asset) {
    const response = await get(`${origin}${asset}`);
    if (response) {
      expect(response.status === 200, `${origin}${asset}: responde ${response.status}, no 200`);
      expect(
        maxAge(response) >= ONE_YEAR,
        `${origin}${asset}: no lleva caché de un año (Cache-Control: ${response.headers.get('cache-control')})`,
      );
    }
  }

  // Cada página con cada bot responde 200.
  await Promise.all(
    Object.entries(BOTS).map(async ([bot, userAgent]) => {
      for (const page of pages) {
        const response = await get(`${origin}${page}`, userAgent);
        if (response) {
          expect(
            response.status === 200,
            `${origin}${page} con ${bot}: responde ${response.status}`,
          );
          await response.body?.cancel();
        }
      }
    }),
  );
}

try {
  await main();
} catch (error) {
  failures.push(error.message);
}

if (failures.length > 0) {
  console.error(`Comprobación tras desplegar de ${origin}: ${failures.length} fallos`);
  for (const failure of failures) console.error(`  ✗ ${failure}`);
  process.exitCode = 1;
} else {
  console.log(`Comprobación tras desplegar de ${origin}: ${checks} comprobaciones correctas`);
}
