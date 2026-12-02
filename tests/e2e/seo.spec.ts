import { readdirSync, readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { books, ui } from './support';

// SEO técnico sobre el sitio compilado (web.md, «SEO técnico»; especificación 006).
// Los metadatos tienen que estar en el HTML servido (los lectores de enlaces no ejecutan
// JavaScript), así que las pruebas corren también sin él.

// El origen de `site` en astro.config: canonical, og:url y og:image tienen que usarlo. Se lee del
// archivo para no escribir el dominio en ningún otro sitio.
const config = readFileSync(new URL('../../astro.config.mjs', import.meta.url), 'utf8');
const siteOrigin = new URL(/site:\s*'([^']+)'/.exec(config)?.[1] ?? '').origin;

// Nombre de la serie (`name` en el primer nivel de serie.yaml). Hoy no existe: og:site_name solo
// aparece cuando la colección lo tenga.
const seriesYaml = readFileSync(
  new URL('../../src/content/series/serie.yaml', import.meta.url),
  'utf8',
);
const seriesName = /^name:\s*['"]?(.*?)['"]?\s*$/m.exec(seriesYaml)?.[1] || undefined;

// Las seis páginas indexables: portada, libros, autor y legales.
const authorPath = '/mic-llorente/';
const legalPaths: string[] = ui.footer.legalLinks.map((link: { href: string }) => link.href);
const bookPaths = books.map((book) => `/${book.slug}/`);
const pages = ['/', ...bookPaths, authorPath, ...legalPaths];

const meta = (page: Page, attribute: 'name' | 'property', key: string) =>
  page.locator(`meta[${attribute}="${key}"]`);

const content = async (page: Page, attribute: 'name' | 'property', key: string) => {
  await expect(meta(page, attribute, key)).toHaveCount(1);
  return (await meta(page, attribute, key).getAttribute('content')) ?? '';
};

// Medidas reales de la imagen, cargada desde el servidor local por su ruta.
const naturalSize = (page: Page, path: string) =>
  page.evaluate(async (src) => {
    const image = new Image();
    image.src = src;
    await image.decode();
    return { width: image.naturalWidth, height: image.naturalHeight };
  }, path);

// Open Graph y tarjeta de X de la página abierta: coinciden con su title, su descripción y su
// canonical, y la imagen es un archivo de 1200 × 630 con URL absoluta. Devuelve la URL de la imagen.
async function expectShareCard(page: Page, path: string) {
  const title = await page.title();
  const description = await content(page, 'name', 'description');

  expect(await content(page, 'property', 'og:title'), path).toBe(title);
  expect(await content(page, 'property', 'og:description'), path).toBe(description);
  expect(await content(page, 'property', 'og:locale'), path).toBe('es_ES');
  expect(await content(page, 'property', 'og:type'), path).toMatch(
    /^(website|book|profile|article)$/,
  );
  expect(await content(page, 'name', 'twitter:card'), path).toBe('summary_large_image');
  expect(await content(page, 'name', 'twitter:title'), path).toBe(title);
  expect(await content(page, 'name', 'twitter:description'), path).toBe(description);

  // Imagen absoluta con el dominio de `site`: el archivo que emite Astro, sin barra final.
  const image = await content(page, 'property', 'og:image');
  const imageUrl = new URL(image);
  expect(imageUrl.origin, `${path}: ${image}`).toBe(siteOrigin);
  expect(imageUrl.pathname, `${path}: ${image}`).toMatch(/^\/_astro\/.+\.(jpe?g|png|webp)$/);
  expect(await content(page, 'name', 'twitter:image'), path).toBe(image);
  expect(await content(page, 'property', 'og:image:width'), path).toBe('1200');
  expect(await content(page, 'property', 'og:image:height'), path).toBe('630');
  expect(await naturalSize(page, imageUrl.pathname), `${path}: ${image}`).toEqual({
    width: 1200,
    height: 630,
  });

  // Solo lo que está en la colección: sin nombre de serie no hay og:site_name, y seo no tiene
  // texto alternativo para la imagen.
  if (seriesName) expect(await content(page, 'property', 'og:site_name'), path).toBe(seriesName);
  else await expect(meta(page, 'property', 'og:site_name'), path).toHaveCount(0);
  await expect(meta(page, 'property', 'og:image:alt'), path).toHaveCount(0);
  return image;
}

test.describe('seo metadata', () => {
  test('every page has a unique short title and description, one h1, lang and canonical @no-js', async ({
    page,
  }) => {
    expect(new Set(pages).size, pages.join(' | ')).toBe(6);
    const titles: string[] = [];
    const descriptions: string[] = [];
    for (const path of pages) {
      expect((await page.goto(path))?.status(), path).toBe(200);
      await expect(page.locator('html')).toHaveAttribute('lang', 'es');
      await expect(page.locator('h1'), path).toHaveCount(1);

      // Titulares sin saltos de nivel: empiezan por el h1 y cada uno baja como mucho un nivel.
      const levels = await page
        .locator('h1, h2, h3, h4, h5, h6')
        .evaluateAll((headings) => headings.map((heading) => Number(heading.tagName[1])));
      expect(levels[0], path).toBe(1);
      levels.forEach((level, i) => {
        if (i > 0)
          expect(level, `${path}: ${levels.join(',')}`).toBeLessThanOrEqual(levels[i - 1] + 1);
      });

      // Un solo title, una sola descripción y un solo canonical: Base no repite lo que pinta Seo.
      await expect(page.locator('head title'), path).toHaveCount(1);
      const title = await page.title();
      expect(title.trim().length, path).toBeGreaterThan(0);
      expect(title.length, `${path}: ${title}`).toBeLessThanOrEqual(60);
      const description = await content(page, 'name', 'description');
      expect(description.trim().length, path).toBeGreaterThan(0);
      expect(description.length, `${path}: ${description}`).toBeLessThanOrEqual(155);
      // Texto plano: sin las marcas de cursiva ni saltos de las colecciones.
      expect(`${title}${description}`, path).not.toMatch(/[*\n]/);
      titles.push(title);
      descriptions.push(description);

      await expect(page.locator('link[rel="canonical"]'), path).toHaveCount(1);
      const canonical = (await page.locator('link[rel="canonical"]').getAttribute('href')) ?? '';
      expect(canonical, path).toBe(`${siteOrigin}${path}`);
    }
    expect(new Set(titles).size, titles.join(' | ')).toBe(pages.length);
    expect(new Set(descriptions).size, descriptions.join(' | ')).toBe(pages.length);
  });
});

test.describe('open graph and x card', () => {
  test('every page shares its title, description, url and a 1200 × 630 image @no-js', async ({
    page,
  }) => {
    const images = new Map<string, string>();
    for (const path of pages) {
      expect((await page.goto(path))?.status(), path).toBe(200);
      images.set(path, await expectShareCard(page, path));
      const canonical = (await page.locator('link[rel="canonical"]').getAttribute('href')) ?? '';
      expect(await content(page, 'property', 'og:url'), path).toBe(canonical);
    }

    // La portada y cada libro tienen su imagen; el autor y las legales comparten la de la serie.
    const own = ['/', ...bookPaths].map((path) => images.get(path));
    expect(new Set(own).size, own.join(' | ')).toBe(3);
    for (const path of [authorPath, ...legalPaths])
      expect(images.get(path), path).toBe(images.get('/'));
  });

  test('the 404 page shares the series image @no-js', async ({ page }) => {
    await page.goto('/');
    const seriesImage = await content(page, 'property', 'og:image');
    expect((await page.goto('/no-existe/'))?.status()).toBe(404);
    expect(await expectShareCard(page, '/no-existe/')).toBe(seriesImage);
  });
});

// Bots de la tabla de web.md («Visibilidad en buscadores de IA»): primera columna, por comas.
const webMd = readFileSync(new URL('../../docs/architecture/web.md', import.meta.url), 'utf8');
const bots = (webMd.split('| Bot |')[1]?.split(/\n\s*\n/)[0] ?? '')
  .split('\n')
  .slice(2)
  .flatMap((row) => (row.split('|')[1] ?? '').split(','))
  .map((bot) => bot.trim())
  .filter(Boolean);

// Origen publicado: el del canonical de la portada (el dominio no se escribe en las pruebas).
async function publishedOrigin(page: Page) {
  await page.goto('/');
  return new URL((await page.locator('link[rel="canonical"]').getAttribute('href')) ?? '').origin;
}

// Páginas indexables según el contenido: una por archivo de libros y de legales, más la portada y
// el autor. Si se añade un libro o una legal, el sitemap tiene que crecer con él (no vale una lista
// escrita a mano en site-pages.ts).
const idsIn = (dir: string, extension: string) =>
  readdirSync(new URL(`../../src/content/${dir}/`, import.meta.url))
    .filter((file) => file.endsWith(extension))
    .map((file) => file.slice(0, -extension.length));
const indexablePaths = [
  '/',
  ...idsIn('books', '.yaml').map((id) => `/${id}/`),
  authorPath,
  ...idsIn('legal', '.md').map((id) => `/${id}/`),
];

test.describe('indexing', () => {
  test('sitemap.xml lists exactly the six indexable pages with the canonical origin', async ({
    page,
    request,
  }) => {
    expect([...indexablePaths].sort()).toEqual([...pages].sort());
    const origin = await publishedOrigin(page);
    const response = await request.get('/sitemap.xml');
    expect(response.status()).toBe(200);
    expect(response.headers()['content-type']).toMatch(/xml/);

    // XML bien formado: un <urlset> del protocolo con un <url> por página y un solo <loc> en cada uno.
    const xml = await response.text();
    expect(xml).not.toMatch(/<sitemapindex/);
    const parsed = await page.evaluate((source) => {
      const doc = new DOMParser().parseFromString(source, 'application/xml');
      const rootElement = doc.documentElement;
      return {
        error: doc.getElementsByTagName('parsererror').length > 0,
        root: rootElement.localName,
        namespace: rootElement.namespaceURI,
        children: [...rootElement.children].map((child) => child.localName),
        locs: [...rootElement.children].map((url) =>
          [...url.children]
            .filter((child) => child.localName === 'loc')
            .map((loc) => loc.textContent?.trim() ?? ''),
        ),
      };
    }, xml);
    expect(parsed.error, xml).toBe(false);
    expect(parsed.root).toBe('urlset');
    expect(parsed.namespace).toBe('http://www.sitemaps.org/schemas/sitemap/0.9');
    expect(new Set(parsed.children), parsed.children.join(' ')).toEqual(new Set(['url']));
    for (const urlLocs of parsed.locs) expect(urlLocs).toHaveLength(1);

    const locs = parsed.locs.flat();
    expect([...locs].sort()).toEqual(indexablePaths.map((path) => `${origin}${path}`).sort());
    expect(locs.join(' ')).not.toMatch(/404|no-existe/);

    // Cada URL del sitemap existe en el sitio compilado.
    for (const loc of locs)
      expect((await request.get(new URL(loc).pathname)).status(), loc).toBe(200);
  });

  test('robots.txt allows every web.md bot and points to the sitemap of the canonical origin', async ({
    page,
    request,
  }) => {
    expect(bots).toHaveLength(11);
    const origin = await publishedOrigin(page);
    const response = await request.get('/robots.txt');
    expect(response.status()).toBe(200);
    expect(response.headers()['content-type']).toMatch(/^text\/plain/);

    const text = await response.text();
    const lines = text.split('\n').map((line) => line.trim());
    expect(lines.filter((line) => /^disallow:\s*\S/i.test(line))).toEqual([]);

    // Cada bot (y `*`) tiene un grupo que lo nombra y le da `Allow: /`.
    const groups = text
      .trim()
      .split(/\n\s*\n/)
      .map((group) => group.split('\n').map((line) => line.trim()));
    for (const bot of [...bots, '*']) {
      const group = groups.find((g) =>
        g.some((line) => new RegExp(`^user-agent:\\s*${bot.replace('*', '\\*')}$`, 'i').test(line)),
      );
      expect(group, bot).toBeDefined();
      expect(group, bot).toContain('Allow: /');
    }

    const sitemaps = lines.filter((line) => /^sitemap:/i.test(line));
    expect(sitemaps).toEqual([`Sitemap: ${origin}/sitemap.xml`]);
  });

  test('only the 404 page carries noindex @no-js', async ({ page }) => {
    // En el <head>; `none` equivale a noindex, nofollow.
    const robots = page.locator('head meta[name="robots"]');
    const blocksIndexing = async () =>
      (
        await robots.evaluateAll((metas) => metas.map((meta) => meta.getAttribute('content') ?? ''))
      ).some((content) => /\b(noindex|none)\b/i.test(content));

    expect((await page.goto('/no-existe/'))?.status()).toBe(404);
    await expect(robots).toHaveCount(1);
    await expect(robots).toHaveAttribute('content', /\bnoindex\b/);

    for (const path of pages) {
      expect((await page.goto(path))?.status(), path).toBe(200);
      expect(await blocksIndexing(), path).toBe(false);
    }
  });
});
