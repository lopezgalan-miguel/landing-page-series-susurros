import { readdirSync, readFileSync } from 'node:fs';
import { sep } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { books, expectSoundPage, series, ui } from './support';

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
      // Los saltos de nivel de los titulares los revisa la auditoría del sitio, en todas las
      // páginas de dist/ (también la 404).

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

// Datos estructurados (web.md, «Datos estructurados»): un único bloque JSON-LD por página, en el
// HTML servido. Los valores esperados salen de src/content/ (el dominio, de `site`).
const absolute = (path: string) => `${siteOrigin}${path}`;
const homeLabel: string = ui.nav.items.find((item: { href: string }) => item.href === '/').label;
const authorUrl = absolute(authorPath);

const contentFile = (path: string) =>
  readFileSync(new URL(`../../src/content/${path}`, import.meta.url), 'utf8');

// Valor de una clave de primer nivel de YAML (o de la cabecera de un Markdown), sin comillas.
const topLevel = (source: string, key: string) =>
  new RegExp(`^${key}:\\s*['"]?(.*?)['"]?\\s*$`, 'm').exec(source)?.[1];

// Elementos de una lista de primer nivel de YAML (editions, links): un objeto por guion.
function yamlList(source: string, key: string): Record<string, string>[] {
  const block = new RegExp(`^${key}:\\s*\\n((?:[ \\t]+.*\\n?)*)`, 'm').exec(source)?.[1] ?? '';
  return block
    .split(/^\s*-\s+/m)
    .slice(1)
    .map((item) =>
      Object.fromEntries(
        item
          .split('\n')
          .map((line) => /^\s*(\w+):\s*['"]?(.*?)['"]?\s*$/.exec(line))
          .filter((match) => match !== null)
          .map((match) => [match[1], match[2]]),
      ),
    );
}

const bookFormats: Record<string, string> = {
  kindle: 'https://schema.org/EBook',
  paperback: 'https://schema.org/Paperback',
  hardcover: 'https://schema.org/Hardcover',
};

const bookData = books.map((entry, index) => {
  const yaml = contentFile(`books/${entry.slug}.yaml`);
  return {
    ...entry,
    position: index + 1,
    number: Number(topLevel(yaml, 'number')),
    summary: topLevel(yaml, 'summary'),
    editions: yamlList(yaml, 'editions'),
    links: yamlList(yaml, 'links'),
  };
});

const legalPages = idsIn('legal', '.md').map((id) => ({
  path: `/${id}/`,
  title: topLevel(contentFile(`legal/${id}.md`), 'title'),
}));

type Node = Record<string, unknown> & { '@type': string };

// El bloque JSON-LD de la página: uno solo, en el <head>, JSON válido con el contexto de
// schema.org. Devuelve sus nodos (de @graph, o de la lista si es una lista de objetos).
async function structuredData(page: Page, path: string): Promise<Node[]> {
  const scripts = page.locator('script[type="application/ld+json"]');
  await expect(scripts, path).toHaveCount(1);
  await expect(page.locator('head script[type="application/ld+json"]'), path).toHaveCount(1);
  const raw = (await scripts.textContent()) ?? '';
  // Ningún texto puede cerrar el bloque: «<» va escapado.
  expect(raw, path).not.toContain('<');
  let parsed: unknown;
  expect(() => (parsed = JSON.parse(raw)), `${path}: ${raw}`).not.toThrow();

  const roots = (Array.isArray(parsed) ? parsed : [parsed]) as Record<string, unknown>[];
  expect(roots.length, path).toBeGreaterThan(0);
  const nodes: Node[] = [];
  for (const root of roots) {
    expect(root['@context'], `${path}: ${raw}`).toBe('https://schema.org');
    if (Array.isArray(root['@graph'])) nodes.push(...(root['@graph'] as Node[]));
    else nodes.push(root as Node);
  }

  // Un dato que falta no aparece: ninguna clave con null, cadena vacía, lista u objeto vacíos, y
  // los textos van sin las marcas de las colecciones.
  expect(emptyOrMarked(parsed), `${path}: ${raw}`).toEqual([]);
  await expectMarkedIsVisible(page, path, parsed);
  return nodes;
}

// Pares [clave, valor] de los textos del JSON; un elemento de una lista hereda la clave de la lista.
function textLeaves(value: unknown, key = ''): [string, string][] {
  if (typeof value === 'string') return [[key, value]];
  if (Array.isArray(value)) return value.flatMap((item) => textLeaves(item, key));
  if (value && typeof value === 'object')
    return Object.entries(value).flatMap(([childKey, item]) => textLeaves(item, childKey));
  return [];
}

// Sin la consulta ni el ancla: la etiqueta de Amazon Attribution (PR-07) no cambia el destino.
const target = (url: string) => {
  const parsed = new URL(url);
  return `${parsed.origin}${parsed.pathname}`;
};

// No se marca nada que no esté visible (web.md, «Datos estructurados»): cada nombre y cada
// descripción del JSON-LD se lee en el texto de la página; cada URL externa es un enlace de la
// página, y cada URL propia, una de sus páginas indexables.
async function expectMarkedIsVisible(page: Page, path: string, parsed: unknown) {
  const text = await page.locator('body').evaluate((body) => {
    const copy = body.cloneNode(true) as HTMLElement;
    copy.querySelectorAll('script, style, template').forEach((element) => element.remove());
    return (copy.textContent ?? '').replace(/\s+/g, ' ');
  });
  const links = (
    await page
      .locator('body a[href]')
      .evaluateAll((anchors) => anchors.map((anchor) => (anchor as HTMLAnchorElement).href))
  ).map(target);

  for (const [key, value] of textLeaves(parsed)) {
    if (key === 'name' || key === 'description')
      expect(text, `${path}: ${key} «${value}» no está en la página`).toContain(value);
    if (key === '@context' || key === 'bookFormat' || !/^https?:\/\//.test(value)) continue;
    const url = new URL(value);
    if (url.origin === siteOrigin)
      expect(pages, `${path}: ${value} no es una página indexable`).toContain(url.pathname);
    else expect(links, `${path}: ${value} no es un enlace de la página`).toContain(target(value));
  }
}

// Rutas de los valores vacíos o con marcas (*cursiva* o saltos de línea) dentro del JSON.
function emptyOrMarked(value: unknown, at = '$'): string[] {
  if (value === null || value === undefined) return [at];
  if (typeof value === 'string') return value.trim() === '' || /[*\n]/.test(value) ? [at] : [];
  if (Array.isArray(value))
    return value.length === 0
      ? [at]
      : value.flatMap((item, i) => emptyOrMarked(item, `${at}[${i}]`));
  if (typeof value === 'object') {
    const entries = Object.entries(value);
    return entries.length === 0
      ? [at]
      : entries.flatMap(([key, item]) => emptyOrMarked(item, `${at}.${key}`));
  }
  return [];
}

const types = (nodes: Node[]) => nodes.map((node) => node['@type']).sort();
const only = (nodes: Node[], type: string) => {
  const found = nodes.filter((node) => node['@type'] === type);
  expect(found, `${type}: ${JSON.stringify(nodes)}`).toHaveLength(1);
  return found[0] as Node;
};

// WebSite: la portada como URL, el idioma de la web y el nombre de la serie solo si existe.
function expectWebSite(nodes: Node[], path: string) {
  expect(only(nodes, 'WebSite'), path).toEqual({
    '@type': 'WebSite',
    ...(seriesName ? { name: seriesName } : {}),
    url: absolute('/'),
    inLanguage: 'es',
  });
}

// Migas: portada («Inicio» de la navegación) y la página, con URL absolutas y posiciones desde 1.
// La última miga es el nombre visible de la página: su h1.
async function expectBreadcrumb(page: Page, nodes: Node[], name: string, path: string) {
  await expect(page.locator('h1'), path).toHaveText(name);
  expect(only(nodes, 'BreadcrumbList'), path).toEqual({
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: homeLabel, item: absolute('/') },
      { '@type': 'ListItem', position: 2, name, item: absolute(path) },
    ],
  });
}

const authorReference = { '@type': 'Person', name: series.author, url: authorUrl };

test.describe('structured data', () => {
  test('the home page serves WebSite and BookSeries with both books in order, without breadcrumbs @no-js', async ({
    page,
  }) => {
    expect(homeLabel).toBe('Inicio');
    expect((await page.goto('/'))?.status()).toBe(200);
    const nodes = await structuredData(page, '/');
    expect(types(nodes)).toEqual(['BookSeries', 'WebSite']);
    expectWebSite(nodes, '/');

    const bookSeries = only(nodes, 'BookSeries');
    expect(bookSeries.url).toBe(absolute('/'));
    expect(bookSeries.author).toEqual(authorReference);
    if (seriesName) expect(bookSeries.name).toBe(seriesName);
    else expect(bookSeries).not.toHaveProperty('name');
    expect(bookSeries.hasPart).toEqual(
      bookData.map((entry) => ({
        '@type': 'Book',
        name: entry.title,
        url: absolute(`/${entry.slug}/`),
        position: entry.position,
      })),
    );
    expect((bookSeries.hasPart as Node[]).map((part) => part.name)).toEqual([
      'Susurros de terror',
      'Lamentos de terror',
    ]);
  });

  for (const entry of bookData) {
    test(`the ${entry.slug} page serves Book with author, language, position, editions and breadcrumbs @no-js`, async ({
      page,
    }) => {
      const path = `/${entry.slug}/`;
      expect(entry.number).toBe(entry.position);
      expect(entry.editions.length).toBeGreaterThan(0);
      expect((await page.goto(path))?.status()).toBe(200);
      const nodes = await structuredData(page, path);
      expect(types(nodes)).toEqual(['Book', 'BreadcrumbList', 'WebSite']);
      expectWebSite(nodes, path);
      await expectBreadcrumb(page, nodes, entry.title, path);

      const bookNode = only(nodes, 'Book');
      expect(bookNode.name).toBe(entry.title);
      expect(bookNode.url).toBe(absolute(path));
      expect(bookNode.description).toBe(entry.summary);
      expect(bookNode.author).toEqual(authorReference);
      expect(bookNode.inLanguage).toBe('es');
      expect(bookNode.position).toBe(entry.position);
      expect(bookNode.isPartOf).toEqual({ '@type': 'BookSeries', url: absolute('/') });

      // Una edición por formato de la colección, con su ISBN solo si existe y su enlace a Amazon.
      expect(bookNode.workExample).toEqual(
        entry.editions.map((edition) => ({
          '@type': 'Book',
          bookFormat: bookFormats[edition.format ?? ''],
          ...(edition.isbn ? { isbn: edition.isbn } : {}),
          url: edition.url,
          inLanguage: 'es',
        })),
      );
      for (const edition of bookNode.workExample as Node[])
        expect(new URL(edition.url as string).hostname).toBe('www.amazon.es');

      // Enlaces externos: Amazon y, si están en la colección, Goodreads y los demás.
      expect(bookNode.sameAs).toEqual([
        ...entry.editions.map((edition) => edition.url),
        ...entry.links.map((link) => link.url),
      ]);
      if (entry.links.length === 0)
        expect(JSON.stringify(bookNode.sameAs)).not.toMatch(/goodreads/i);

      // Sin datos en la colección, no hay páginas, fecha ni ISBN inventados.
      for (const key of ['numberOfPages', 'datePublished', 'dateModified', 'aggregateRating'])
        expect(bookNode, key).not.toHaveProperty(key);
    });
  }

  test('the author page serves ProfilePage with a Person and sameAs, and breadcrumbs @no-js', async ({
    page,
  }) => {
    const profiles = yamlList(contentFile('series/serie.yaml'), '  profiles');
    // Los perfiles crecerán en la fase 0: basta con que haya alguno y con que sean URL.
    expect(profiles.length).toBeGreaterThan(0);
    for (const profile of profiles) expect(profile.url).toMatch(/^https:\/\/\S+$/);
    expect((await page.goto(authorPath))?.status()).toBe(200);
    const nodes = await structuredData(page, authorPath);
    expect(types(nodes)).toEqual(['BreadcrumbList', 'ProfilePage', 'WebSite']);
    expectWebSite(nodes, authorPath);
    await expectBreadcrumb(page, nodes, series.author, authorPath);

    const person = only(nodes, 'ProfilePage').mainEntity as Node;
    expect(person['@type']).toBe('Person');
    expect(person.name).toBe(series.author);
    expect(person.url).toBe(authorUrl);
    expect(person.sameAs).toEqual(profiles.map((profile) => profile.url));
  });

  test('the legal pages serve WebSite and breadcrumbs with their own title @no-js', async ({
    page,
  }) => {
    expect(legalPages.map((legal) => legal.path).sort()).toEqual([...legalPaths].sort());
    for (const legal of legalPages) {
      expect(legal.title, legal.path).toMatch(/\S/);
      expect((await page.goto(legal.path))?.status(), legal.path).toBe(200);
      const nodes = await structuredData(page, legal.path);
      expect(types(nodes), legal.path).toEqual(['BreadcrumbList', 'WebSite']);
      expectWebSite(nodes, legal.path);
      await expectBreadcrumb(page, nodes, legal.title ?? '', legal.path);
    }
  });

  test('every page but the home carries BreadcrumbList; the 404 only WebSite @no-js', async ({
    page,
  }) => {
    for (const path of pages) {
      expect((await page.goto(path))?.status(), path).toBe(200);
      const nodes = await structuredData(page, path);
      const breadcrumbs = nodes.filter((node) => node['@type'] === 'BreadcrumbList');
      expect(breadcrumbs, path).toHaveLength(path === '/' ? 0 : 1);
    }

    expect((await page.goto('/no-existe/'))?.status()).toBe(404);
    const nodes = await structuredData(page, '/no-existe/');
    expect(types(nodes)).toEqual(['WebSite']);
    expectWebSite(nodes, '/no-existe/');
  });
});

// Fecha de última actualización (web.md, «SEO técnico»; frontend.md, `UpdatedDate`): la etiqueta
// común `updated` de ui.json, un espacio y un <time datetime="AAAA-MM-DD"> con la fecha en formato
// largo en castellano y en UTC. La fecha de cada página sale del `updated` de su entrada.
const updatedFormat = new Intl.DateTimeFormat('es', { dateStyle: 'long', timeZone: 'UTC' });
const seriesSource = contentFile('series/serie.yaml');
const updatedPages = [
  { path: '/', updated: topLevel(seriesSource, 'updated') },
  ...bookData.map((entry) => ({
    path: `/${entry.slug}/`,
    updated: topLevel(contentFile(`books/${entry.slug}.yaml`), 'updated'),
  })),
  // El `updated` de `series.author`: la única clave `updated` sangrada de serie.yaml.
  { path: authorPath, updated: topLevel(seriesSource, ' {2}updated') },
  ...idsIn('legal', '.md').map((id) => ({
    path: `/${id}/`,
    updated: topLevel(contentFile(`legal/${id}.md`), 'updated'),
  })),
];

test.describe('last update date', () => {
  test('the home, book, author and legal pages show the label and a <time> with their date @no-js', async ({
    page,
  }) => {
    // La etiqueta es la clave común `updated`; la de las legales deja de existir.
    expect(ui.updated).toBe('Última actualización');
    expect(ui.legal).not.toHaveProperty('updated');
    expect(updatedPages.map((entry) => entry.path).sort()).toEqual([...pages].sort());
    const viewport = page.viewportSize()?.width ?? 0;
    const looks: { path: string; look: Record<string, string> }[] = [];

    for (const { path, updated } of updatedPages) {
      expect(updated, path).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      const date = updatedFormat.format(new Date(`${updated}T00:00:00Z`));
      expect(date, path).toMatch(/^\d{1,2} de [a-z]+ de \d{4}$/);

      expect((await page.goto(path))?.status(), path).toBe(200);
      const main = page.getByRole('main');

      // Un solo <time> con la fecha de la entrada, visible y en formato largo.
      const time = main.locator(`time[datetime="${updated}"]`);
      await expect(time, path).toHaveCount(1);
      await expect(time, path).toBeVisible();
      await expect(time, path).toHaveText(date);

      // Su contenedor lee exactamente «etiqueta fecha», con el espacio entre las dos.
      const line = await time.evaluate((element) =>
        (element.parentElement?.textContent ?? '').replace(/\s+/g, ' ').trim(),
      );
      expect(line, path).toBe(`${ui.updated} ${date}`);

      // La etiqueta aparece una sola vez en el texto visible de la página.
      const visibleText = await page
        .locator('body')
        .evaluate((body) => (body as HTMLElement).innerText);
      expect(visibleText.split(ui.updated).length - 1, path).toBe(1);

      // Dentro de la pantalla: no desborda a la derecha.
      const box = await time.evaluate((element) => {
        const rect = (element.parentElement ?? element).getBoundingClientRect();
        return { left: rect.left, right: rect.right };
      });
      expect(box.left, path).toBeGreaterThanOrEqual(0);
      expect(box.right, path).toBeLessThanOrEqual(viewport);

      // Se lee de verdad: ni recortada a 1 px como texto solo para lectores de pantalla, ni
      // escondida a la tecnología de apoyo.
      const { width, height } = (await time.boundingBox()) ?? { width: 0, height: 0 };
      expect(width, path).toBeGreaterThan(40);
      expect(height, path).toBeGreaterThan(10);
      expect(
        await time.evaluate((element) => !!element.closest('[aria-hidden="true"], [hidden]')),
        path,
      ).toBe(false);

      // El mismo aspecto en todas las páginas (un solo componente, el de las legales): tamaño de
      // la línea, color y peso de la etiqueta y color de la fecha.
      looks.push({
        path,
        look: await time.evaluate((element, label) => {
          const line = element.parentElement as HTMLElement;
          const walker = document.createTreeWalker(line, NodeFilter.SHOW_TEXT);
          let labelElement: HTMLElement = line;
          for (let node = walker.nextNode(); node; node = walker.nextNode())
            if (node.textContent?.includes(label)) {
              labelElement = node.parentElement as HTMLElement;
              break;
            }
          const lineStyle = getComputedStyle(line);
          const labelStyle = getComputedStyle(labelElement);
          const timeStyle = getComputedStyle(element);
          return {
            fontSize: lineStyle.fontSize,
            labelColor: labelStyle.color,
            labelWeight: labelStyle.fontWeight,
            timeColor: timeStyle.color,
            timeFontSize: timeStyle.fontSize,
          };
        }, ui.updated as string),
      });

      // Va después del título de la página.
      const afterHeading = await page.locator('h1').evaluate((heading, selector) => {
        const target = document.querySelector(selector);
        return !!target && !!(heading.compareDocumentPosition(target) & 4);
      }, `main time[datetime="${updated}"]`);
      expect(afterHeading, path).toBe(true);
    }

    // Todas como la primera legal, cuyo aspecto no cambia; y la etiqueta se distingue de la fecha.
    const legalLook = looks.find((entry) => legalPaths.includes(entry.path))?.look;
    expect(legalLook).toBeDefined();
    expect(legalLook?.labelColor).not.toBe(legalLook?.timeColor);
    expect(legalLook?.timeFontSize).toBe(legalLook?.fontSize);
    for (const { path, look } of looks) expect(look, path).toEqual(legalLook);
  });

  test('the home page shows its date at the end, after the books and with the author block @no-js', async ({
    page,
  }) => {
    const updated = updatedPages[0]?.updated ?? '';
    expect((await page.goto('/'))?.status()).toBe(200);
    const booksHeading = page.getByRole('heading', { level: 2, name: ui.home.booksHeading });
    await expect(booksHeading).toHaveCount(1);
    const placement = await page.evaluate(
      ({ selector, bookHrefs, authorHref }) => {
        const main = document.querySelector('main');
        const time = main?.querySelector(selector);
        if (!main || !time) return null;
        const follows = (link: Element) => !!(link.compareDocumentPosition(time) & 4);
        // Detrás de todas las tarjetas de libro: de cada enlace a una página de libro.
        const bookLinks = bookHrefs.flatMap((href) => [
          ...main.querySelectorAll(`a[href="${href}"]`),
        ]);
        // El enlace al autor del bloque final (el de la portada, no el de la cabecera).
        const authorLink = [...main.querySelectorAll(`a[href="${authorHref}"]`)].at(-1);
        // Junto al bloque del autor: el menor contenedor común de la fecha y ese enlace no
        // contiene ni el titular de los libros ni sus tarjetas.
        let ancestor: Element | null = authorLink ?? null;
        while (ancestor && !ancestor.contains(time)) ancestor = ancestor.parentElement;
        const shared = ancestor;
        return {
          bookLinks: bookLinks.length,
          afterBooks: bookLinks.every(follows),
          withAuthor:
            !!shared &&
            shared !== main &&
            !shared.querySelector('h2') &&
            !bookLinks.some((link) => shared.contains(link)),
        };
      },
      {
        selector: `time[datetime="${updated}"]`,
        bookHrefs: bookPaths,
        authorHref: authorPath,
      },
    );
    expect(placement).not.toBeNull();
    expect(placement?.bookLinks).toBeGreaterThanOrEqual(bookPaths.length);
    expect(placement?.afterBooks).toBe(true);
    expect(placement?.withAuthor).toBe(true);
  });

  test('the author page shows its date right under the h1, like the legal pages @no-js', async ({
    page,
  }) => {
    const updated = updatedPages.find((entry) => entry.path === authorPath)?.updated ?? '';
    expect(updated).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect((await page.goto(authorPath))?.status()).toBe(200);
    const underHeading = await page
      .locator('h1')
      .evaluate(
        (heading, selector) =>
          !!heading.nextElementSibling &&
          (heading.nextElementSibling.matches(selector) ||
            !!heading.nextElementSibling.querySelector(selector)),
        `time[datetime="${updated}"]`,
      );
    expect(underHeading).toBe(true);
    // Como en las legales: la línea que sigue al h1 solo dice «etiqueta fecha».
    await expect(page.locator('h1 + *')).toHaveText(
      `${ui.updated} ${updatedFormat.format(new Date(`${updated}T00:00:00Z`))}`,
    );
    await expectSoundPage(page, authorPath);
  });
});

// Auditoría del sitio compilado: recorre las páginas del sitemap (las mismas que Google leerá) y la
// 404, que también es una página de dist/, y comprueba titulares, imágenes y enlaces internos.
// Bucles dentro de pocas pruebas (ADR-018).

const notFoundPath = '/no-existe/';

// Rutas de las páginas del sitemap; el origen del sitemap es el de `site`, no el del servidor local.
async function sitemapPaths(page: Page) {
  const response = await page.request.get('/sitemap.xml');
  expect(response.status()).toBe(200);
  const paths = [...(await response.text()).matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/g)].map(
    (match) => new URL(match[1]).pathname,
  );
  expect(paths).toEqual(expect.arrayContaining(indexablePaths));
  return paths;
}

// Páginas HTML de dist/ como rutas servidas (`x/index.html` -> `/x/`); 404.html se pide por una ruta
// que no existe. Así la auditoría no depende de que el sitemap esté completo: una página que se
// compile y falte en él también se revisa.
const distDir = new URL('../../dist/', import.meta.url);
const distPagePaths = () =>
  (readdirSync(distDir, { recursive: true }) as string[])
    .map((file) => file.split(sep).join('/'))
    .filter((file) => file.endsWith('.html') && !file.startsWith('_astro/'))
    .map((file) =>
      file === '404.html' ? notFoundPath : `/${file.replace(/(^|\/)index\.html$/, '$1')}`,
    );

// Páginas que se auditan, con el estado con que se tienen que servir: las del sitemap (200), las
// demás de dist/ (200) y la 404 (404).
async function auditedPages(page: Page) {
  const fromSitemap = await sitemapPaths(page);
  const fromDist = distPagePaths();
  expect(fromDist, 'dist/ tiene una página por cada URL del sitemap').toEqual(
    expect.arrayContaining(fromSitemap),
  );
  expect(fromDist).toContain(notFoundPath);
  return [...new Set([...fromSitemap, ...fromDist])].map((path) => ({
    path,
    status: path === notFoundPath ? 404 : 200,
  }));
}

// Niveles de titular en orden de documento; devuelve los saltos (h1 primero, ninguno más de un nivel
// por debajo del anterior). Una página sin titulares no empieza en h1.
const headingProblems = (levels: number[]) => {
  if (levels.length === 0) return ['sin titulares'];
  const problems: string[] = [];
  let previous = 0;
  levels.forEach((level, index) => {
    if (index === 0 && level !== 1) problems.push(`empieza en h${level}`);
    else if (level > previous + 1) problems.push(`h${previous} -> h${level}`);
    previous = level;
  });
  return problems;
};

const headingLevels = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll('h1, h2, h3, h4, h5, h6')].map((h) => Number(h.tagName[1])),
  );

// Problemas de imágenes en el documento actual y URL absolutas de todos sus archivos (src y cada
// candidato de srcset, de <img> y de <source>), para comprobar después que existen.
const inspectImages = (page: Page) =>
  page.evaluate(() => {
    const problems: string[] = [];
    const files: string[] = [];
    const sized: { src: string; width: number; height: number; name: string }[] = [];
    // Candidatos de un srcset: la URL va hasta el primer espacio (una data: lleva comas dentro).
    const candidates = (srcset: string) => {
      const urls: string[] = [];
      let rest = srcset;
      while ((rest = rest.replace(/^[\s,]+/, ''))) {
        const url = (/^\S+/.exec(rest) ?? [rest])[0];
        rest = rest.slice(url.length);
        if (url.endsWith(',')) {
          urls.push(url.replace(/,+$/, ''));
          continue;
        }
        urls.push(url);
        const comma = rest.indexOf(',');
        rest = comma === -1 ? '' : rest.slice(comma + 1);
      }
      return urls;
    };
    const check = (urls: string[], what: string, name: string) => {
      if (urls.length === 0) problems.push(`${what} sin archivo: ${name}`);
      for (const url of urls) {
        if (url.trim() === '' || /^\s*(data|blob):/i.test(url))
          problems.push(`${what} sin archivo: ${name}`);
        else files.push(new URL(url, document.baseURI).href);
      }
    };
    for (const img of document.querySelectorAll('img')) {
      const name = img.outerHTML.slice(0, 80);
      check([img.getAttribute('src') ?? ''].filter(Boolean), 'img', name);
      const src = img.getAttribute('src');
      if (src && !/^\s*(data|blob):/i.test(src))
        sized.push({
          src: new URL(src, document.baseURI).href,
          width: Number(img.getAttribute('width')),
          height: Number(img.getAttribute('height')),
          name,
        });
      if (img.hasAttribute('srcset'))
        check(candidates(img.getAttribute('srcset') ?? ''), 'img srcset', name);
      if (!img.hasAttribute('alt')) problems.push(`img sin alt: ${name}`);
      for (const attribute of ['width', 'height']) {
        const value = img.getAttribute(attribute);
        if (!value || !(Number(value) > 0)) problems.push(`img sin ${attribute}: ${name}`);
      }
    }
    for (const source of document.querySelectorAll('source')) {
      const name = source.outerHTML.slice(0, 80);
      const srcset = source.getAttribute('srcset');
      check(
        srcset !== null ? candidates(srcset) : [source.getAttribute('src') ?? ''].filter(Boolean),
        'source',
        name,
      );
    }
    return { problems, files, sized };
  });

// width y height de cada <img> guardan la proporción de su archivo (con un 2 % de margen por el
// redondeo de los anchos generados): unas medidas cualesquiera no reservan el hueco de la imagen.
// Las medidas reales se cachean por URL.
async function aspectRatioProblems(
  page: Page,
  origins: Set<string>,
  images: { src: string; width: number; height: number; name: string }[],
  cache: Map<string, { width: number; height: number } | undefined>,
) {
  const problems: string[] = [];
  for (const image of images) {
    const url = new URL(image.src);
    if (!origins.has(url.origin) || !(image.width > 0) || !(image.height > 0)) continue;
    const target = `${url.pathname}${url.search}`;
    if (!cache.has(target))
      cache.set(target, await naturalSize(page, target).catch(() => undefined));
    const natural = cache.get(target);
    if (!natural) continue; // el archivo roto ya lo señala imageFileProblems
    const declared = image.width / image.height;
    const real = natural.width / natural.height;
    if (Math.abs(declared - real) / real > 0.02)
      problems.push(
        `img ${image.width}×${image.height} y su archivo ${natural.width}×${natural.height}: ${image.name}`,
      );
  }
  return problems;
}

// Orígenes que son este sitio: el servidor local de las pruebas y el de `site`.
const ownOrigins = (page: Page, baseURL: string | undefined) =>
  new Set([new URL(baseURL ?? page.url()).origin, siteOrigin]);

// Cada archivo de imagen del sitio responde 200, sin redirección, con un tipo image/*. Las respuestas
// se guardan en `cache` para no pedir dos veces el mismo archivo.
async function imageFileProblems(
  page: Page,
  origins: Set<string>,
  urls: string[],
  cache: Map<string, string | undefined>,
) {
  const problems: string[] = [];
  for (const href of urls) {
    const url = new URL(href);
    if (!origins.has(url.origin)) continue;
    const target = `${url.pathname}${url.search}`;
    if (!cache.has(target)) {
      const response = await page.request.get(target, { maxRedirects: 0 });
      const type = response.headers()['content-type'] ?? '';
      cache.set(
        target,
        response.status() !== 200
          ? `${response.status()}`
          : /^image\//.test(type)
            ? undefined
            : `tipo ${type}`,
      );
    }
    const problem = cache.get(target);
    if (problem) problems.push(`${target}: ${problem}`);
  }
  return problems;
}

type LinkTarget = { status: number; ids: Set<string> };

// Enlaces internos rotos de una página: cada href se resuelve contra la URL de la página (rutas
// absolutas, relativas, anclas y URL con el origen local o el de `site`); el destino tiene que
// responder 200 sin redirección y, si lleva #ancla, tener un elemento con ese id (o un <a name>).
// Los ids se leen del DOM del destino, no del texto: un `name` de <meta> no es un ancla. La página
// abierta tiene que ser `pageUrl`.
async function linkProblems(
  page: Page,
  origins: Set<string>,
  pageUrl: string,
  hrefs: string[],
  cache: Map<string, LinkTarget>,
) {
  const problems: string[] = [];
  let internal = 0;
  let anchors = 0;
  for (const href of hrefs) {
    let url: URL;
    try {
      url = new URL(href, pageUrl);
    } catch {
      problems.push(`${href}: URL no válida`);
      continue;
    }
    if (!/^https?:$/.test(url.protocol) || !origins.has(url.origin)) continue;
    internal += 1;
    const anchor = decodeURIComponent(url.hash.slice(1));
    // Ancla a la propia página (también en la 404, que se sirve con estado 404): basta con su DOM.
    const current = new URL(pageUrl);
    if (anchor && url.pathname === current.pathname && url.search === current.search) {
      anchors += 1;
      const exists = await page.evaluate(
        (id) =>
          !!document.getElementById(id) || !!document.querySelector(`a[name="${CSS.escape(id)}"]`),
        anchor,
      );
      if (!exists) problems.push(`${href}: el id «${anchor}» no existe`);
      continue;
    }
    const target = `${url.pathname}${url.search}`;
    let result = cache.get(target);
    if (!result) {
      const response = await page.request.get(target, { maxRedirects: 0 });
      const html = await response.text();
      const ids = await page.evaluate((source) => {
        const doc = new DOMParser().parseFromString(source, 'text/html');
        return [
          ...[...doc.querySelectorAll('[id]')].map((element) => element.id),
          ...[...doc.querySelectorAll('a[name]')].map((a) => a.getAttribute('name') ?? ''),
        ];
      }, html);
      result = { status: response.status(), ids: new Set(ids) };
      cache.set(target, result);
    }
    if (result.status !== 200) {
      problems.push(`${href}: ${result.status}`);
      continue;
    }
    if (!anchor) continue;
    anchors += 1;
    if (!result.ids.has(anchor)) problems.push(`${href}: el id «${anchor}» no existe`);
  }
  return { problems, internal, anchors };
}

// Enlaces de la página y recursos que enlaza su <head> (canonical, icono, fuentes precargadas, hoja
// de estilos): un favicon o una fuente que no existen también son enlaces rotos.
const pageHrefs = (page: Page) =>
  page.evaluate(() =>
    [
      ...document.querySelectorAll(
        'a[href], area[href], link[href]:not([rel~="preconnect"]):not([rel~="dns-prefetch"])',
      ),
    ].map((a) => a.getAttribute('href') ?? ''),
  );

test.describe('site audit', () => {
  test('every page has no heading jumps and only existing image files with alt, width and height @no-js', async ({
    page,
    baseURL,
  }) => {
    const origins = ownOrigins(page, baseURL);
    const cache = new Map<string, string | undefined>();
    const sizes = new Map<string, { width: number; height: number } | undefined>();
    const found: Record<string, string[]> = {};
    let images = 0;
    let sources = 0;
    for (const { path, status } of await auditedPages(page)) {
      expect((await page.goto(path))?.status(), path).toBe(status);
      const { problems: imageDefects, files, sized } = await inspectImages(page);
      const problems = [
        ...headingProblems(await headingLevels(page)),
        ...imageDefects,
        ...(await imageFileProblems(page, origins, files, cache)),
        ...(await aspectRatioProblems(page, origins, sized, sizes)),
      ];
      images += await page.locator('img').count();
      sources += await page.locator('source').count();
      if (problems.length) found[path] = problems;
    }
    // Hay imágenes y <source> que revisar: una auditoría sin ninguna no comprobaría nada.
    expect(images).toBeGreaterThan(0);
    expect(sources).toBeGreaterThan(0);
    expect(found).toEqual({});
  });

  test('no internal link of any page is broken and every anchor exists @no-js', async ({
    page,
    baseURL,
  }) => {
    const origins = ownOrigins(page, baseURL);
    const cache = new Map<string, LinkTarget>();
    const broken: Record<string, string[]> = {};
    let internal = 0;
    let anchors = 0;
    for (const { path, status } of await auditedPages(page)) {
      expect((await page.goto(path))?.status(), path).toBe(status);
      const result = await linkProblems(page, origins, page.url(), await pageHrefs(page), cache);
      internal += result.internal;
      anchors += result.anchors;
      if (result.problems.length) broken[path] = result.problems;
    }
    // Se han comprobado enlaces internos y anclas: si no, la auditoría no comprobaría nada.
    expect(internal).toBeGreaterThan(0);
    expect(anchors).toBeGreaterThan(0);
    expect(broken).toEqual({});
  });
});
