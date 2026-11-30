import { existsSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Browser, type Locator, type Page } from '@playwright/test';
import {
  booksDir,
  bookPath,
  closingImageFileOf,
  normalizeSpace,
  pageDescriptionOf,
  pageTitleOf,
  plainOf,
  premiseImageFileOf,
  readBooks,
  type Book,
} from './support/books';
import { imageFileSize, imageSizeOf, parseSrcset, widthOf } from './support/images';
import {
  readStories,
  storiesOfBook,
  storyImageFileOf,
  storyNumberOf,
  type Story,
} from './support/stories';
import {
  attrOf,
  buildCopy,
  canonicalsOf,
  copyProject,
  decodeEntities,
  listFiles,
  metaContentOf,
  readSite,
  readUi,
  removeDir,
  root,
  stringsOf,
  tagsOf,
  textNodesOf,
  titlesOf,
  writeUiInCopy,
  type Ui,
} from './support/project';
import {
  colors,
  expectColor,
  expectPx,
  hasBottomLine,
  isColor,
  parseColor,
  px,
  stylesOf,
  type Rgba,
} from './support/styles';

// Página de libro (docs/specs/003-libro.md, tarea 4 del plan): una ruta por cada entrada de books
// con su title, su descripción, un h1 con el título y el resumen como primer párrafo; un libro que
// no existe da la 404. Corre en los cuatro proyectos de playwright.config.ts (390 y 1440 px, con y
// sin JavaScript) sobre dist/ servido con `pnpm preview`. Los datos esperados salen de
// src/content/books, los textos de interfaz de ui.json y el dominio de `site` en astro.config.

const ui = readUi();
const site = readSite();
const books = readBooks();
const template = 'src/pages/[book].astro';

const isJsProject = () => test.info().project.use.javaScriptEnabled !== false;

const mainOf = (page: Page) => page.getByRole('main');
const h1Of = (page: Page) => mainOf(page).getByRole('heading', { level: 1 });

// Primer <p> de main que va detrás del h1 en el orden del documento, con su texto normalizado.
// innerText y no textContent: un <br> del resumen cuenta como espacio, igual que en plainOf.
const firstParagraphAfterH1 = (page: Page) =>
  page.evaluate(() => {
    const main = document.querySelector('main');
    const h1 = main?.querySelector('h1');
    if (!main || !h1) return null;
    const after = [...main.querySelectorAll('p')].find(
      (p) => h1.compareDocumentPosition(p) & Node.DOCUMENT_POSITION_FOLLOWING && !h1.contains(p),
    );
    return after ? after.innerText.replace(/\s+/g, ' ').trim() : null;
  });

// Lo que hay en main antes del h1 y entre el h1 y el primer <p> que lo sigue: texto, enlaces,
// botones, imágenes y titulares. La página empieza por el h1 y el resumen va justo debajo
// (frontend.md, «Orden»): el selector y el resto de secciones vienen después.
const contentAroundH1 = (page: Page) =>
  page.evaluate(() => {
    const main = document.querySelector('main');
    const h1 = main?.querySelector('h1');
    if (!main || !h1) return null;
    const paragraph = [...main.querySelectorAll('p')].find(
      (p) => h1.compareDocumentPosition(p) & Node.DOCUMENT_POSITION_FOLLOWING && !h1.contains(p),
    );
    const isBefore = (node: Node, ref: Node) =>
      !!(node.compareDocumentPosition(ref) & Node.DOCUMENT_POSITION_FOLLOWING) &&
      !ref.contains(node) &&
      !node.contains(ref);
    const isOutsideScripts = (node: Node) =>
      !node.parentElement?.closest('script, style, template, noscript');
    const texts: Text[] = [];
    const walker = document.createTreeWalker(main, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode())
      if (isOutsideScripts(node) && /\S/.test(node.textContent ?? '')) texts.push(node as Text);
    const items = [...main.querySelectorAll('a, button, img, picture, svg, h2, h3, h4, h5, h6')];
    const describe = (element: Element) => element.outerHTML.slice(0, 80);
    const before = {
      text: texts.filter((node) => isBefore(node, h1)).map((node) => node.textContent?.trim()),
      elements: items.filter((element) => isBefore(element, h1)).map(describe),
    };
    const between = paragraph
      ? {
          text: texts
            .filter((node) => isBefore(h1, node) && !h1.contains(node) && isBefore(node, paragraph))
            .map((node) => node.textContent?.trim()),
          elements: items
            .filter((element) => isBefore(h1, element) && isBefore(element, paragraph))
            .map(describe),
        }
      : null;
    return { before, between };
  });

// Opacidad efectiva (producto de la del elemento y sus antecesores); 0 si algo lo oculta.
const effectiveOpacity = (locator: Locator) =>
  locator.evaluate((element) => {
    let opacity = 1;
    for (let node: Element | null = element; node; node = node.parentElement) {
      const style = getComputedStyle(node);
      opacity *= Number(style.opacity);
      if (style.visibility !== 'visible' || style.display === 'none') return 0;
    }
    return opacity;
  });

// Abre la página de un libro y exige que exista: sin esto, varias pruebas pasarían sobre la 404.
const openBook = async (page: Page, url: string) => {
  const response = await page.goto(url);
  expect(response?.status(), `${url} no responde 200`).toBe(200);
  return response;
};

test.describe('books collection used by these tests', () => {
  test('has the two books of the series, in order: Susurros (1) and Lamentos (2)', () => {
    expect(books.map(({ id, data }) => [id, data.number])).toEqual([
      ['susurros-de-terror', 1],
      ['lamentos-de-terror', 2],
    ]);
    // Cada libro dice cuántos relatos tiene (lo comprueba la compilación): 10 y 7.
    expect(books.map(({ data }) => data.details.stories)).toEqual([10, 7]);
    // Cada libro tiene su propio título y su propio resumen: las pruebas distinguen los dos.
    expect(new Set(books.map(pageTitleOf)).size).toBe(2);
    expect(new Set(books.map(pageDescriptionOf)).size).toBe(2);
  });
});

for (const book of books) {
  const url = bookPath(book);
  const canonical = new URL(url, site).href;
  const title = pageTitleOf(book);
  const description = pageDescriptionOf(book);
  const heading = plainOf(book.data.title);
  const summary = normalizeSpace(plainOf(book.data.summary));
  const others = books.filter((other) => other.id !== book.id);

  test.describe(`book page ${url}`, () => {
    test('responds 200 with an HTML document', async ({ page }) => {
      const response = await page.goto(url);
      expect(response?.status()).toBe(200);
      expect(response?.headers()['content-type']).toMatch(/^text\/html/);
      // Es la URL pedida, con barra final, no una redirección a otra página.
      expect(new URL(page.url()).pathname).toBe(url);
    });

    test('declares Spanish as the document language', async ({ page }) => {
      await openBook(page, url);
      await expect(page.locator('html')).toHaveAttribute('lang', 'es');
    });

    test('has the title of the book, exactly and only once', async ({ page }) => {
      await openBook(page, url);
      await expect(page).toHaveTitle(title);
      await expect(page.locator('head > title')).toHaveCount(1);
      await expect(page.locator('title')).toHaveCount(1);
      // No es el de la portada, el de la 404 ni el del otro libro.
      expect(title).not.toBe(ui.home.title);
      expect(title).not.toBe(ui.notFound.title);
      for (const other of others) expect(title).not.toBe(pageTitleOf(other));
    });

    test('has a single meta description with the summary of the book', async ({ page }) => {
      await openBook(page, url);
      const meta = page.locator('meta[name="description"]');
      await expect(meta).toHaveCount(1);
      await expect(meta).toHaveAttribute('content', description);
      await expect(page.locator('head > meta[name="description"]')).toHaveCount(1);
      // Sin marcas de cursiva ni saltos de línea.
      expect(await meta.getAttribute('content')).not.toMatch(/[*\n]/);
      expect(description).not.toBe(ui.home.description);
      expect(description).not.toBe(ui.notFound.description);
    });

    test('has a single absolute canonical that points to its own URL with trailing slash', async ({
      page,
    }) => {
      await openBook(page, url);
      const link = page.locator('link[rel="canonical"]');
      await expect(link).toHaveCount(1);
      await expect(page.locator('head > link[rel="canonical"]')).toHaveCount(1);
      const href = await link.getAttribute('href');
      expect(href).toBe(canonical);
      expect(href).toMatch(/^https:\/\//);
      expect(href).toMatch(/\/$/);
      expect(href).not.toContain('localhost');
      expect(href).not.toBe(new URL('/', site).href);
      expect(href).not.toBe(new URL('/404/', site).href);
    });

    test('has exactly one main landmark and a single h1, inside main, with the title', async ({
      page,
    }) => {
      await openBook(page, url);
      await expect(page.locator('main')).toHaveCount(1);
      await expect(page.locator('h1')).toHaveCount(1);
      await expect(h1Of(page)).toHaveCount(1);
      await expect(h1Of(page)).toHaveText(heading);
      await expect(h1Of(page)).toBeVisible();
      // No es el titular de la portada provisional ni el de la 404, ni el del otro libro.
      await expect(page.getByText(ui.home.text, { exact: true })).toHaveCount(0);
      await expect(page.getByRole('heading', { name: ui.notFound.heading })).toHaveCount(0);
      for (const other of others)
        await expect(
          page.getByRole('heading', { level: 1, name: plainOf(other.data.title) }),
        ).toHaveCount(0);
    });

    test('the h1 is the first heading of main: no heading comes before it', async ({ page }) => {
      await openBook(page, url);
      const levels = await page.evaluate(() =>
        [...document.querySelectorAll('main h1, main h2, main h3, main h4, main h5, main h6')].map(
          (element) => element.tagName,
        ),
      );
      expect(levels[0]).toBe('H1');
      expect(levels.filter((tag) => tag === 'H1')).toEqual(['H1']);
    });

    test('shows the summary of the book as the first paragraph after the h1', async ({ page }) => {
      await openBook(page, url);
      expect(await firstParagraphAfterH1(page)).toBe(summary);
      const paragraph = mainOf(page)
        .locator('p', { hasText: summary.slice(0, 40) })
        .first();
      await expect(paragraph).toBeVisible();
      // El resumen va debajo del titular, no al lado ni encima.
      const h1Box = await h1Of(page).boundingBox();
      const pBox = await paragraph.boundingBox();
      if (!h1Box || !pBox) throw new Error('Faltan el h1 o el resumen');
      expect(pBox.y).toBeGreaterThanOrEqual(h1Box.y + h1Box.height - 0.5);
      // Sin marcas sin convertir.
      expect(await paragraph.textContent()).not.toContain('*');
      // No es el resumen del otro libro.
      for (const other of others)
        expect(summary).not.toBe(normalizeSpace(plainOf(other.data.summary)));
    });

    test('starts main with the h1 and puts nothing between it and the summary', async ({
      page,
    }) => {
      await openBook(page, url);
      const around = await contentAroundH1(page);
      expect(around, 'faltan main o el h1').not.toBeNull();
      // Antes del h1 no hay texto, enlaces, imágenes ni titulares (ni el selector de libro).
      expect(around?.before).toEqual({ text: [], elements: [] });
      // Entre el h1 y el resumen, tampoco.
      expect(around?.between, 'no hay ningún <p> detrás del h1').toEqual({
        text: [],
        elements: [],
      });
    });

    test('shows the h1 and the summary for real: opaque and inside the viewport width', async ({
      page,
    }) => {
      await openBook(page, url);
      const viewport = page.viewportSize();
      if (!viewport) throw new Error('Sin viewport');
      const paragraph = mainOf(page)
        .locator('p', { hasText: summary.slice(0, 40) })
        .first();
      for (const target of [h1Of(page), paragraph]) {
        await expect(target).toBeVisible();
        await expect.poll(() => effectiveOpacity(target)).toBe(1);
        await expect
          .poll(async () => {
            const box = await target.boundingBox();
            if (!box) return false;
            return (
              box.width > 1 && box.height > 1 && box.x >= 0 && box.x + box.width <= viewport.width
            );
          })
          .toBe(true);
      }
    });

    test('the fixed header does not cover the h1 at the top of the page', async ({ page }) => {
      await openBook(page, url);
      const h1 = h1Of(page);
      await expect(h1).toBeVisible();
      // El punto de la izquierda y el del centro del titular son del propio h1, no de la cabecera.
      const covered = await h1.evaluate((element) => {
        const box = element.getBoundingClientRect();
        return [box.left + 2, box.left + box.width / 2].some((x) => {
          const hit = document.elementFromPoint(x, box.top + box.height / 2);
          return hit !== element && !element.contains(hit);
        });
      });
      expect(covered).toBe(false);
      // Entero por debajo de la cabecera, también de la parte transparente del degradado.
      const header = await page.getByRole('banner').boundingBox();
      const box = await h1.boundingBox();
      if (!header || !box) throw new Error('Faltan la cabecera o el h1');
      expect(box.y).toBeGreaterThanOrEqual(header.y + header.height - 0.5);
      // Y dentro de la primera pantalla: no queda escondido más abajo.
      expect(box.y).toBeLessThan((page.viewportSize()?.height ?? 0) - box.height);
    });

    test('has no horizontal scroll at this width', async ({ page }) => {
      await openBook(page, url);
      await page.evaluate(() => document.fonts.ready.then(() => undefined));
      const { scrollWidth, clientWidth } = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        clientWidth: document.documentElement.clientWidth,
      }));
      expect(scrollWidth).toBeLessThanOrEqual(clientWidth);
    });

    test('carries the site header, the footer and the skip link like any other page', async ({
      page,
    }) => {
      await openBook(page, url);
      await expect(page.getByRole('banner')).toHaveCount(1);
      await expect(page.getByRole('contentinfo')).toHaveCount(1);
      const skip = page.getByRole('link', { name: ui.skipLink, exact: true });
      await expect(skip).toHaveCount(1);
      const target = await skip.getAttribute('href');
      expect(target).toMatch(/^#.+/);
      await expect(page.locator(`main${target}`)).toHaveCount(1);
      // La navegación no marca «Inicio» ni otra página como la actual: solo podría marcar esta.
      const nav = page.getByRole('banner').getByRole('navigation');
      await expect(nav).toHaveCount(1);
      const currents = await nav
        .locator('a[aria-current]')
        .evaluateAll((links) =>
          links.map((link) => [link.getAttribute('aria-current'), link.getAttribute('href')]),
        );
      for (const [value, href] of currents) {
        expect(value).toBe('page');
        expect(href?.replace(/\/?$/, '/')).toBe(url);
      }
      await expect(nav.locator('a[href="/"][aria-current]')).toHaveCount(0);
      const background = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
      expect(background).toBe('rgb(16, 12, 13)');
    });

    test('loads without page errors, failed requests or requests to other domains', async ({
      page,
      baseURL,
    }) => {
      const origin = new URL(baseURL ?? '').origin;
      const errors: string[] = [];
      const failed: string[] = [];
      const foreign: string[] = [];
      page.on('pageerror', (error) => errors.push(error.message));
      page.on('requestfailed', (request) => failed.push(request.url()));
      page.on('response', (response) => {
        if (response.status() >= 400) failed.push(`${response.status()} ${response.url()}`);
      });
      page.on('request', (request) => {
        const requestUrl = new URL(request.url());
        if (/^https?:$/.test(requestUrl.protocol) && requestUrl.origin !== origin)
          foreign.push(request.url());
      });
      const response = await page.goto(url, { waitUntil: 'networkidle' });
      expect(response?.status()).toBe(200);
      expect(errors).toEqual([]);
      expect(failed).toEqual([]);
      expect(foreign).toEqual([]);
    });
  });

  test.describe(`served HTML of ${url} (no JavaScript involved)`, () => {
    test('contains status 200, lang, title, description and canonical', async ({ request }) => {
      const response = await request.get(url);
      expect(response.status()).toBe(200);
      const html = await response.text();
      expect(html).toMatch(/<html\b[^>]*\blang="es"/);
      expect(titlesOf(html).map(decodeEntities)).toEqual([title]);
      expect(metaContentOf(html, 'description').map(decodeEntities)).toEqual([description]);
      expect(canonicalsOf(html)).toEqual([canonical]);
    });

    test('contains the h1 with the title and, right after it, the summary paragraph in main', async ({
      request,
    }) => {
      const html = await (await request.get(url)).text();
      const main = html.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i)?.[1];
      expect(main, 'el HTML no tiene <main>').toBeDefined();
      const h1s = [...(main ?? '').matchAll(/<h1\b[^>]*>([\s\S]*?)<\/h1>/gi)];
      expect(h1s).toHaveLength(1);
      expect(normalizeSpace(textNodesOf(h1s[0]?.[1] ?? '').join(' '))).toBe(heading);
      // Ni un h1 fuera de main.
      expect(html.match(/<h1\b/gi) ?? []).toHaveLength(1);
      // El primer párrafo tras el h1 es el resumen, ya en el HTML.
      const afterH1 = (main ?? '').slice((h1s[0]?.index ?? 0) + (h1s[0]?.[0].length ?? 0));
      const paragraph = afterH1.match(/<p\b[^>]*>([\s\S]*?)<\/p>/i)?.[1];
      expect(paragraph, 'no hay ningún <p> detrás del h1').toBeDefined();
      expect(normalizeSpace(decodeEntities((paragraph ?? '').replace(/<[^>]+>/g, ' ')))).toBe(
        summary,
      );
      // Ya en el HTML, main empieza por el h1 y el resumen va justo detrás: sin texto, enlaces,
      // imágenes ni titulares antes del h1 ni entre los dos.
      const withoutCode = (fragment: string) =>
        fragment
          .replace(/<!--[\s\S]*?-->/g, '')
          .replace(/<(script|style|template|noscript)\b[\s\S]*?<\/\1>/gi, '');
      const beforeH1 = withoutCode((main ?? '').slice(0, h1s[0]?.index ?? 0));
      const betweenH1AndP = withoutCode(afterH1.slice(0, afterH1.search(/<p\b/i)));
      for (const [where, fragment] of [
        ['antes del h1', beforeH1],
        ['entre el h1 y el resumen', betweenH1AndP],
      ] as const) {
        expect(textNodesOf(fragment), where).toEqual([]);
        expect(fragment, where).not.toMatch(/<(a|button|img|picture|svg|h[2-6])\b/i);
      }
    });

    test('is a different document for each book: no texts of the other book in its head or h1', async ({
      request,
    }) => {
      const response = await request.get(url);
      expect(response.status()).toBe(200);
      const html = await response.text();
      expect(canonicalsOf(html)).toEqual([canonical]);
      const head = html.match(/<head\b[^>]*>([\s\S]*?)<\/head>/i)?.[1] ?? '';
      for (const other of others) {
        expect(decodeEntities(head)).not.toContain(pageDescriptionOf(other));
        expect(canonicalsOf(html)).not.toContain(new URL(bookPath(other), site).href);
      }
    });
  });
}

// Rutas que no son libros: un libro inventado, un relato (en la v0 es un ancla, no una página),
// la serie, ids parecidos, el parámetro sin sustituir y la ruta antigua del fragmento.
const missingBookPaths = [
  '/libro-que-no-existe/',
  '/la-foto/',
  '/serie/',
  '/susurros-de-terror-2/',
  '/lamentos/',
  '/[book]/',
  '/undefined/',
  '/books/susurros-de-terror/',
  '/susurros-de-terror/no-existe/',
];

test.describe('a book that does not exist', () => {
  test('/libro-que-no-existe/ responds 404 with the site 404 page', async ({ page }) => {
    const response = await page.goto('/libro-que-no-existe/');
    expect(response?.status()).toBe(404);
    expect(response?.headers()['content-type']).toMatch(/^text\/html/);
    await expect(page).toHaveTitle(ui.notFound.title);
    await expect(page.locator('h1')).toHaveCount(1);
    await expect(h1Of(page)).toHaveText(ui.notFound.heading);
    await expect(mainOf(page).getByText(ui.notFound.text, { exact: true })).toBeVisible();
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
      'href',
      new URL('/404/', site).href,
    );
  });

  test('no path that is not a book id gets a book page', async ({ page }) => {
    for (const missing of missingBookPaths) {
      const response = await page.goto(missing);
      expect(response?.status(), missing).toBe(404);
      await expect(h1Of(page), missing).toHaveText(ui.notFound.heading);
      for (const book of books) {
        await expect(page, missing).not.toHaveTitle(pageTitleOf(book));
        await expect(
          page.getByRole('heading', { level: 1, name: plainOf(book.data.title) }),
          missing,
        ).toHaveCount(0);
      }
    }
  });

  test('the served HTML of a missing book is the 404 page, with status 404', async ({
    request,
  }) => {
    const response = await request.get('/libro-que-no-existe/');
    expect(response.status()).toBe(404);
    const html = await response.text();
    expect(titlesOf(html).map(decodeEntities)).toEqual([ui.notFound.title]);
    const text = normalizeSpace(textNodesOf(html).join(' '));
    for (const book of books) {
      expect(text).not.toContain(normalizeSpace(plainOf(book.data.summary)));
      expect(titlesOf(html).map(decodeEntities)).not.toContain(pageTitleOf(book));
    }
    expect(canonicalsOf(html)).toEqual([new URL('/404/', site).href]);
  });
});

test.describe('pages generated in dist/', () => {
  const dist = path.join(root, 'dist');
  const pagesOf = () =>
    listFiles(dist)
      .filter((file) => file.endsWith('.html'))
      .map((file) => path.relative(dist, file).split(path.sep).join('/'))
      .sort();

  test('has one folder with index.html for each book entry and no other book page', () => {
    expect(existsSync(dist), 'falta dist/: ejecuta `pnpm build` antes').toBe(true);
    // Hasta el PR-04 solo hay portada, 404 y las páginas de libro.
    expect(pagesOf()).toEqual(
      ['404.html', 'index.html', ...books.map(({ id }) => `${id}/index.html`)].sort(),
    );
  });

  test('each book page of dist/ carries the h1 of its own book', () => {
    for (const book of books) {
      const file = path.join(dist, book.id, 'index.html');
      expect(existsSync(file), file).toBe(true);
      const html = readFileSync(file, 'utf8');
      const h1 = html.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i)?.[1] ?? '';
      expect(normalizeSpace(textNodesOf(h1).join(' ')), book.id).toBe(plainOf(book.data.title));
    }
  });
});

// Quita el frontmatter, los comentarios y las expresiones {…} y deja el marcado (como site.spec.ts).
const markupOf = (source: string) =>
  source
    .replace(/^---[\s\S]*?\n---/, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<script\b[\s\S]*?<\/script>/gi, '')
    .replace(/<style\b[\s\S]*?<\/style>/gi, '')
    .replace(/\{[^{}]*\}/g, '{}');

const textAttributes = ['title', 'alt', 'aria-label', 'placeholder', 'content'];

const readTemplate = () => {
  const file = path.join(root, template);
  expect(existsSync(file), `falta ${template}`).toBe(true);
  return readFileSync(file, 'utf8');
};

test.describe(`${template}: one template for both books, without texts`, () => {
  test('generates its routes with getStaticPaths over the books collection', () => {
    const source = readTemplate();
    expect(source).toMatch(/export\s+(async\s+)?(function|const)\s+getStaticPaths\b/);
    expect(source).toMatch(/getCollection\(\s*['"]books['"]/);
  });

  test('has no literal text between tags', () => {
    const texts = [...markupOf(readTemplate()).matchAll(/>([^<>]*)</g)]
      .map((match) => match[1].replace(/\{\}/g, '').trim())
      .filter((text) => /\p{L}/u.test(text));
    expect(texts).toEqual([]);
  });

  test('has no literal human-readable attribute values', () => {
    const markup = markupOf(readTemplate());
    const literals = textAttributes.flatMap((name) =>
      [...markup.matchAll(new RegExp(`\\s${name}\\s*=\\s*"([^"]*)"`, 'g'))].map(
        (match) => `${name}="${match[1]}"`,
      ),
    );
    expect(literals).toEqual([]);
  });

  test('names no book, copies no text of the books or of ui.json and no image path', () => {
    const source = readTemplate();
    const bookTexts = books.flatMap(({ id, data }) => [
      id,
      data.title,
      data.summary,
      data.premise.heading,
      data.closing.heading,
    ]);
    expect(bookTexts.filter((text) => source.includes(text))).toEqual([]);
    const uiTexts = stringsOf(ui).filter((text) => /\p{L}{3}/u.test(text));
    expect(uiTexts.filter((text) => source.includes(text))).toEqual([]);
    expect(source).not.toMatch(/\.(webp|avif|png|jpe?g)\b/i);
    expect(source).not.toMatch(/assets\//);
  });
});

// Compilación de una copia con datos cambiados: comprueba que la página toma title y descripción
// de seo cuando existe y que, si no, quita las marcas del resumen. Compila una vez, en un solo
// proyecto: el resultado no depende del ancho ni de JavaScript.
test.describe('book page built from a copy with other data', () => {
  test.describe.configure({ timeout: 240_000 });

  const seo = { title: 'Título SEO de prueba con eñe', description: 'Descripción SEO de prueba.' };
  const markedSummary = 'Un resumen con *cursiva marcada* y\\nun salto de línea.';
  const plainSummary = 'Un resumen con cursiva marcada y un salto de línea.';

  test('uses seo when the book has it and the plain title and summary when it does not', () => {
    test.skip(test.info().project.name !== 'desktop', 'compila una sola vez, en desktop');
    const [first, second] = books;
    if (!first || !second) throw new Error('Faltan libros');
    const dir = copyProject();
    try {
      const firstFile = path.join(booksDir(dir), `${first.id}.yaml`);
      writeFileSync(
        firstFile,
        `${readFileSync(firstFile, 'utf8')}seo:\n  title: '${seo.title}'\n  description: '${seo.description}'\n`,
      );
      const secondFile = path.join(booksDir(dir), `${second.id}.yaml`);
      const secondSource = readFileSync(secondFile, 'utf8');
      const replaced = secondSource.replace(/^summary: .*$/m, `summary: "${markedSummary}"`);
      expect(replaced).not.toBe(secondSource);
      writeFileSync(secondFile, replaced);

      const result = buildCopy(dir);
      expect(result.status, result.output).toBe(0);
      const htmlOf = (book: Book) => {
        const file = path.join(result.outDir, book.id, 'index.html');
        expect(existsSync(file), `no se generó ${book.id}/index.html`).toBe(true);
        return readFileSync(file, 'utf8');
      };

      // Con seo: title y descripción de seo; el h1 sigue siendo el título del libro.
      const firstHtml = htmlOf(first);
      expect(titlesOf(firstHtml).map(decodeEntities)).toEqual([seo.title]);
      expect(metaContentOf(firstHtml, 'description').map(decodeEntities)).toEqual([
        seo.description,
      ]);
      const firstH1 = firstHtml.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i)?.[1] ?? '';
      expect(normalizeSpace(textNodesOf(firstH1).join(' '))).toBe(plainOf(first.data.title));
      expect(canonicalsOf(firstHtml)).toEqual([new URL(bookPath(first), site).href]);

      // Sin seo: el título del libro y el resumen sin asteriscos y con un espacio por salto.
      const secondHtml = htmlOf(second);
      expect(titlesOf(secondHtml).map(decodeEntities)).toEqual([plainOf(second.data.title)]);
      expect(metaContentOf(secondHtml, 'description').map(decodeEntities)).toEqual([plainSummary]);
      // El párrafo del resumen pinta la cursiva y el salto, sin asteriscos.
      const main = secondHtml.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i)?.[1] ?? '';
      const afterH1 = main.slice(main.search(/<\/h1>/i));
      const paragraph = afterH1.match(/<p\b[^>]*>([\s\S]*?)<\/p>/i)?.[1] ?? '';
      expect(paragraph).toMatch(/<em\b[^>]*>cursiva marcada<\/em>/);
      expect(paragraph).toMatch(/<br\s*\/?>/);
      expect(paragraph).not.toContain('*');
      expect(normalizeSpace(decodeEntities(paragraph.replace(/<[^>]+>/g, ' ')))).toBe(plainSummary);
    } finally {
      removeDir(dir);
    }
  });
});

// axe es asíncrono y, con javaScriptEnabled: false, Playwright no puede esperarlo: en los
// proyectos sin JavaScript se analiza un contexto aparte con los scripts de la web quitados del
// HTML y sus peticiones cortadas (como en skeleton.spec.ts).
const withAxePage = async (
  page: Page,
  browser: Browser,
  url: string,
  run: (target: Page, status: number | undefined) => Promise<void>,
) => {
  if (isJsProject()) {
    const response = await page.goto(url);
    return run(page, response?.status());
  }
  const context = await browser.newContext({
    viewport: test.info().project.use.viewport ?? null,
    baseURL: test.info().project.use.baseURL,
    javaScriptEnabled: true,
  });
  try {
    await context.route('**/*', async (route) => {
      const request = route.request();
      if (request.resourceType() === 'script') return route.abort();
      if (request.resourceType() !== 'document') return route.continue();
      const response = await route.fetch();
      const body = (await response.text()).replace(/<script\b[\s\S]*?<\/script>/gi, '');
      return route.fulfill({ response, body });
    });
    const target = await context.newPage();
    const response = await target.goto(url);
    expect(await target.locator('script').count()).toBe(0);
    await run(target, response?.status());
  } finally {
    await context.close();
  }
};

test.describe('accessibility of the book pages (axe)', () => {
  for (const book of books) {
    test(`${bookPath(book)} has no serious or critical axe violations`, async ({
      page,
      browser,
    }) => {
      await withAxePage(page, browser, bookPath(book), async (target, status) => {
        expect(status).toBe(200);
        await target.evaluate(() => document.fonts.ready.then(() => undefined));
        const results = await new AxeBuilder({ page: target }).analyze();
        const serious = results.violations
          .filter(({ impact }) => impact === 'serious' || impact === 'critical')
          .flatMap(({ id, nodes }) => nodes.map((node) => `${id}: ${node.target.join(' ')}`));
        expect(serious).toEqual([]);
        // Hay un h1 en la página analizada: no se analizó una página vacía.
        await expect(target.locator('main h1')).toHaveText(plainOf(book.data.title));
      });
    });
  }
});

// Selector de libro (docs/specs/003-libro.md, tarea 5 del plan; frontend.md, «BookSwitcher»): una
// navegación dentro de main, justo después del h1 y el resumen, con un enlace normal por libro en
// el orden de la serie (title y recuento de relatos, como .story-tabs/.story-tab del mockup) y el
// actual marcado con aria-current="page". En el mockup son pestañas con JavaScript; aquí son
// enlaces <a href="/<id>/"> que funcionan sin él (ADR-002). La etiqueta del selector y la
// plantilla del recuento («{count} relatos») salen de ui.json (bookSwitcher).

const switcherComponent = 'src/components/BookSwitcher.astro';

// Recuento de un libro con la plantilla de ui.json: «{count} relatos» → «10 relatos».
const storyCountOf = (book: Book, template = ui.bookSwitcher.storyCount) =>
  template.replace('{count}', String(book.data.details.stories));

// Nombre accesible de cada enlace: el título y, separado por un espacio, el recuento. Sin el
// espacio, un lector de pantalla leería «Susurros de terror10 relatos».
const switcherLinkNameOf = (book: Book) => `${plainOf(book.data.title)} ${storyCountOf(book)}`;

const switcherOf = (page: Page) =>
  mainOf(page).getByRole('navigation', { name: ui.bookSwitcher.label, exact: true });
const switcherLinksOf = (page: Page) => switcherOf(page).locator('a');
const switcherLinkOf = (page: Page, book: Book) =>
  switcherOf(page).getByRole('link', { name: switcherLinkNameOf(book), exact: true });

// Medidas del mockup (.story-tabs y .story-tab), en px con 1rem = 16 px.
const switcherMaxWidth = 41 * 16;
const clamp = (min: number, value: number, max: number) => Math.min(Math.max(value, min), max);
const isMobileWidth = (width: number) => width < 42 * 16;
const switcherTitleSize = (width: number) =>
  isMobileWidth(width)
    ? clamp(1.17 * 16, 0.0565 * width, 1.6 * 16)
    : clamp(1.55 * 16, 0.024 * width, 2.15 * 16);
const switcherGap = (width: number) => clamp(0.5 * 16, 0.03 * width, 2.5 * 16);
const gutterOf = (width: number) => clamp(1.25 * 16, 0.0575 * width, 6.5 * 16);
// min-height de .story-tab: 3.75rem; 3.5rem por debajo de 42rem.
const switcherLinkMinHeight = (width: number) => (isMobileWidth(width) ? 3.5 : 3.75) * 16;

// Subrayado de la pestaña seleccionada (.story-tab[aria-selected="true"]::after del mockup): una
// línea rosa de 2 px, como pseudoelemento ::after o como borde inferior del propio enlace.
const hasRoseUnderline = async (link: Locator) => {
  const after = await stylesOf(
    link,
    ['content', 'display', 'height', 'background-color'],
    '::after',
  );
  const own = await stylesOf(link, [
    'border-bottom-width',
    'border-bottom-style',
    'border-bottom-color',
  ]);
  const pseudo =
    after.content !== 'none' &&
    after.content !== 'normal' &&
    after.display !== 'none' &&
    Math.abs(px(after.height) - 2) <= 0.05 &&
    isColor(after['background-color'] ?? '', colors.rose);
  const border =
    own['border-bottom-style'] === 'solid' &&
    Math.abs(px(own['border-bottom-width']) - 2) <= 0.05 &&
    isColor(own['border-bottom-color'] ?? '', colors.rose);
  return pseudo || border;
};

// Bloques <nav> del HTML servido con la etiqueta del selector, con su contenido y su posición.
const switcherBlocksOf = (html: string, label: string) =>
  [...html.matchAll(/<nav\b((?:[^>"']|"[^"]*"|'[^']*')*)>([\s\S]*?)<\/nav>/gi)]
    .filter((match) => decodeEntities(attrOf(`<nav${match[1]}>`, 'aria-label') ?? '') === label)
    .map((match) => ({ inner: match[2], index: match.index }));

// Enlaces de un fragmento del HTML servido: etiqueta de apertura y textos.
const anchorsIn = (fragment: string) =>
  [...fragment.matchAll(/<a\b((?:[^>"']|"[^"]*"|'[^']*')*)>([\s\S]*?)<\/a>/gi)].map((match) => ({
    tag: `<a${match[1]}>`,
    texts: textNodesOf(match[2]),
  }));

test.describe('book switcher texts used by these tests', () => {
  test('come from ui.json: label and a story count template with {count}', () => {
    expect(ui.bookSwitcher.label.trim().length).toBeGreaterThan(0);
    expect(ui.bookSwitcher.label).not.toBe(ui.nav.label);
    expect(ui.bookSwitcher.storyCount.split('{count}')).toHaveLength(2);
    // Con los datos de hoy, el recuento de cada libro es el del mockup.
    expect(books.map((book) => storyCountOf(book))).toEqual(['10 relatos', '7 relatos']);
  });
});

// Abre la página de un libro y exige el selector con sus dos enlaces: sin él, las pruebas que
// miden o pulsan los enlaces esperarían hasta agotar el tiempo en lugar de fallar enseguida.
const openSwitcher = async (page: Page, url: string) => {
  await openBook(page, url);
  await expect(
    switcherLinksOf(page),
    'no está el selector de libro con sus dos enlaces',
  ).toHaveCount(2);
};

for (const book of books) {
  const url = bookPath(book);
  const heading = plainOf(book.data.title);
  const others = books.filter((other) => other.id !== book.id);

  test.describe(`book switcher on ${url}`, () => {
    test('is a navigation inside main, named from ui.json, distinct from the site navigation', async ({
      page,
    }) => {
      await openSwitcher(page, url);
      await expect(switcherOf(page)).toHaveCount(1);
      await expect(switcherOf(page)).toBeVisible();
      await expect.poll(() => effectiveOpacity(switcherOf(page))).toBe(1);
      // Solo hay un selector en la página y no está en la cabecera.
      await expect(
        page.getByRole('navigation', { name: ui.bookSwitcher.label, exact: true }),
      ).toHaveCount(1);
      await expect(
        page.getByRole('banner').getByRole('navigation', { name: ui.bookSwitcher.label }),
      ).toHaveCount(0);
      // Cada navegación de la página tiene su propio nombre, no vacío: la del sitio y el selector
      // (y las que lleguen en otros PR) se distinguen en la lista de regiones del lector.
      await expect(page.getByRole('navigation', { name: ui.nav.label, exact: true })).toHaveCount(
        1,
      );
      const names = await page
        .locator('nav, [role="navigation"]')
        .evaluateAll((items) =>
          items.map((item) => (item.getAttribute('aria-label') ?? '').trim() || item.id),
        );
      expect(names.length).toBeGreaterThanOrEqual(2);
      expect(names.every((name) => name.length > 0)).toBe(true);
      expect(new Set(names).size).toBe(names.length);
    });

    test('comes right after the summary and holds the first links of main', async ({ page }) => {
      await openSwitcher(page, url);
      await expect(switcherOf(page)).toHaveCount(1);
      const position = await switcherOf(page).evaluate((nav) => {
        const main = document.querySelector('main');
        const h1 = main?.querySelector('h1');
        if (!main || !h1) return null;
        const follows = (a: Node, b: Node) =>
          !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) &&
          !a.contains(b) &&
          !b.contains(a);
        const summary = [...main.querySelectorAll('p')].find(
          (p) => follows(h1, p) && !nav.contains(p),
        );
        if (!summary) return null;
        // Lo que hay entre el resumen y el selector: ni texto, ni enlaces, ni imágenes, ni titulares.
        const between = (node: Node) => follows(summary, node) && follows(node, nav);
        const texts: string[] = [];
        const walker = document.createTreeWalker(main, NodeFilter.SHOW_TEXT);
        for (let node = walker.nextNode(); node; node = walker.nextNode())
          if (
            /\S/.test(node.textContent ?? '') &&
            !node.parentElement?.closest('script, style, template, noscript') &&
            between(node)
          )
            texts.push(node.textContent?.trim() ?? '');
        const elements = [
          ...main.querySelectorAll(
            'a, button, img, picture, svg, figure, section, article, h2, h3, h4, h5, h6',
          ),
        ]
          .filter(between)
          .map((element) => element.outerHTML.slice(0, 80));
        const links = [...main.querySelectorAll('a[href]')].slice(0, 2);
        return {
          afterH1: follows(h1, nav),
          afterSummary: follows(summary, nav),
          texts,
          elements,
          firstLinks: links.map((link) => link.getAttribute('href')),
          firstLinksInSwitcher: links.map((link) => nav.contains(link)),
        };
      });
      expect(position, 'faltan main, el h1 o el resumen').not.toBeNull();
      expect(position).toEqual({
        afterH1: true,
        afterSummary: true,
        texts: [],
        elements: [],
        firstLinks: books.map(bookPath),
        firstLinksInSwitcher: [true, true],
      });
    });

    test('has exactly one link per book, in series order, with its title and story count', async ({
      page,
    }) => {
      await openSwitcher(page, url);
      const links = switcherLinksOf(page);
      await expect(links).toHaveCount(2);
      const hrefs = await links.evaluateAll((items) => items.map((a) => a.getAttribute('href')));
      expect(hrefs).toEqual(books.map(bookPath));
      expect(hrefs).toEqual(['/susurros-de-terror/', '/lamentos-de-terror/']);
      // Texto visible de cada enlace: título y recuento, separados.
      const texts = await links.evaluateAll((items) =>
        items.map((a) => (a as HTMLElement).innerText.replace(/\s+/g, ' ').trim()),
      );
      expect(texts).toEqual(books.map(switcherLinkNameOf));
      for (const [index, item] of books.entries()) {
        const link = links.nth(index);
        await expect(link).toBeVisible();
        await expect(link).toHaveAccessibleName(switcherLinkNameOf(item));
        // El título y el recuento van cada uno en su propio elemento (el recuento lleva otro estilo).
        await expect(link.getByText(plainOf(item.data.title), { exact: true })).toHaveCount(1);
        await expect(link.getByText(storyCountOf(item), { exact: true })).toHaveCount(1);
      }
      // Nada más que se pueda pulsar o enfocar dentro del selector, ni texto fuera de los enlaces.
      await expect(
        switcherOf(page).locator('a, button, input, select, textarea, [tabindex]'),
      ).toHaveCount(2);
      const loose = await switcherOf(page).evaluate((nav) => {
        const texts: string[] = [];
        const walker = document.createTreeWalker(nav, NodeFilter.SHOW_TEXT);
        for (let node = walker.nextNode(); node; node = walker.nextNode())
          if (/\S/.test(node.textContent ?? '') && !node.parentElement?.closest('a'))
            texts.push(node.textContent?.trim() ?? '');
        return texts;
      });
      expect(loose).toEqual([]);
      // Sin la plantilla sin sustituir.
      await expect(page.getByText('{count}')).toHaveCount(0);
      // El título del libro en el selector no es un titular: el único h1 es el de la página y los
      // h2 son las secciones (frontend.md, «Titulares sin saltos»). Tampoco lleva imágenes.
      await expect(switcherOf(page).getByRole('heading')).toHaveCount(0);
      await expect(
        switcherOf(page).locator('h1, h2, h3, h4, h5, h6, img, picture, svg'),
      ).toHaveCount(0);
      await expect(mainOf(page).getByRole('heading', { level: 1 })).toHaveCount(1);
    });

    test('is reached with Tab right after the site navigation, in series order, with a visible focus ring', async ({
      page,
    }) => {
      await openSwitcher(page, url);
      const viewport = page.viewportSize();
      if (!viewport) throw new Error('Sin viewport');
      // El último enlace de la cabecera y, con Tab, los dos enlaces del selector en orden.
      await page.getByRole('banner').getByRole('link').last().focus();
      for (const item of books) {
        await page.keyboard.press('Tab');
        const link = switcherLinkOf(page, item);
        await expect(link).toBeFocused();
        // Anillo de foco visible (outline o sombra) que no queda fuera de la pantalla.
        const ring = await link.evaluate((element) => {
          const style = getComputedStyle(element);
          const box = element.getBoundingClientRect();
          const extent =
            style.outlineStyle === 'none'
              ? 0
              : Number.parseFloat(style.outlineWidth) + Number.parseFloat(style.outlineOffset);
          return {
            focusVisible: element.matches(':focus-visible'),
            outline: style.outlineStyle !== 'none' && Number.parseFloat(style.outlineWidth) >= 1,
            shadow: style.boxShadow !== 'none',
            left: box.left - Math.max(extent, 0),
            right: box.right + Math.max(extent, 0),
          };
        });
        expect(ring.focusVisible).toBe(true);
        expect(ring.outline || ring.shadow, 'el enlace enfocado no muestra el foco').toBe(true);
        expect(ring.left).toBeGreaterThanOrEqual(0);
        expect(ring.right).toBeLessThanOrEqual(viewport.width);
      }
    });

    test('marks only the current book with aria-current="page"', async ({ page }) => {
      await openSwitcher(page, url);
      const current = switcherLinkOf(page, book);
      await expect(current).toHaveCount(1);
      await expect(current).toHaveAttribute('aria-current', 'page');
      await expect(current).toHaveAttribute('href', url);
      for (const other of others) {
        const link = switcherLinkOf(page, other);
        await expect(link).toHaveCount(1);
        expect(await link.getAttribute('aria-current')).toBeNull();
      }
      // En main, solo el enlace actual lleva aria-current (ni la nav ni un envoltorio).
      await expect(mainOf(page).locator('[aria-current]')).toHaveCount(1);
      await expect(switcherOf(page).locator('a[aria-current="page"]')).toHaveAttribute('href', url);
    });

    test('is made of plain links: no tab roles, no aria-selected, no hash or absolute hrefs', async ({
      page,
    }) => {
      await openSwitcher(page, url);
      await expect(page.getByRole('tab')).toHaveCount(0);
      await expect(page.getByRole('tablist')).toHaveCount(0);
      await expect(page.getByRole('tabpanel')).toHaveCount(0);
      await expect(
        page.locator(
          '[role="tab"], [role="tablist"], [role="tabpanel"], [aria-selected], [aria-controls]',
        ),
      ).toHaveCount(0);
      const attributes = await switcherLinksOf(page).evaluateAll((items) =>
        items.map((a) => ({
          tag: a.tagName,
          role: a.getAttribute('role'),
          target: a.getAttribute('target'),
          onclick: a.getAttribute('onclick'),
          download: a.hasAttribute('download'),
        })),
      );
      expect(attributes).toEqual(
        books.map(() => ({ tag: 'A', role: null, target: null, onclick: null, download: false })),
      );
      // Rutas internas con barra final: ni anclas del mockup (#relatos-…) ni el dominio.
      for (const href of await switcherLinksOf(page).evaluateAll((items) =>
        items.map((a) => a.getAttribute('href') ?? ''),
      )) {
        expect(href).toMatch(/^\/[a-z0-9-]+\/$/);
        expect(href).not.toContain('#');
      }
    });

    test('goes to the other book as a normal page load when its link is clicked', async ({
      page,
    }) => {
      // Corre en los cuatro proyectos: con JavaScript desactivado también tiene que navegar.
      for (const other of others) {
        await openSwitcher(page, url);
        const target = bookPath(other);
        const [request] = await Promise.all([
          page.waitForRequest(
            (candidate) =>
              candidate.isNavigationRequest() &&
              candidate.frame() === page.mainFrame() &&
              new URL(candidate.url()).pathname === target,
          ),
          switcherLinkOf(page, other).click(),
        ]);
        // Una carga de documento normal, no un cambio de pestaña ni un enrutador en el cliente.
        expect((await request.response())?.status()).toBe(200);
        await expect(page).toHaveURL((current) => current.pathname === target && !current.hash);
        await expect(h1Of(page)).toHaveText(plainOf(other.data.title));
        await expect(page).toHaveTitle(pageTitleOf(other));
        // En la página nueva el actual es el otro libro.
        await expect(switcherOf(page).locator('a[aria-current="page"]')).toHaveAttribute(
          'href',
          target,
        );
        await expect(switcherLinkOf(page, book)).not.toHaveAttribute('aria-current', /.*/);

        // Y el selector de esa página devuelve al libro de partida.
        await switcherLinkOf(page, book).click();
        await expect(page).toHaveURL((current) => current.pathname === url && !current.hash);
        await expect(h1Of(page)).toHaveText(heading);
      }
    });

    test('follows the other book link with the keyboard', async ({ page }) => {
      for (const other of others) {
        await openSwitcher(page, url);
        const link = switcherLinkOf(page, other);
        await link.focus();
        await expect(link).toBeFocused();
        await page.keyboard.press('Enter');
        await expect(page).toHaveURL((current) => current.pathname === bookPath(other));
        await expect(h1Of(page)).toHaveText(plainOf(other.data.title));
      }
    });

    test('each link measures at least 44 × 44 px, stays inside the viewport and does not overflow', async ({
      page,
    }) => {
      await openSwitcher(page, url);
      await page.evaluate(() => document.fonts.ready.then(() => undefined));
      const viewport = page.viewportSize();
      if (!viewport) throw new Error('Sin viewport');
      const links = switcherLinksOf(page);
      await expect(links).toHaveCount(2);
      for (const index of books.keys()) {
        const link = links.nth(index);
        const box = await link.boundingBox();
        if (!box) throw new Error(`El enlace ${index} no tiene caja`);
        expect(box.width).toBeGreaterThanOrEqual(44);
        expect(box.height).toBeGreaterThanOrEqual(44);
        // Altura del mockup: 3.5rem a 390 px y 3.75rem en escritorio.
        expect(box.height).toBeGreaterThanOrEqual(switcherLinkMinHeight(viewport.width) - 0.5);
        expect(box.x).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width).toBeLessThanOrEqual(viewport.width);
        // El título y el recuento caben en el enlace: no se salen por los lados.
        const overflow = await link.evaluate((element) => {
          const outer = element.getBoundingClientRect();
          return [...element.querySelectorAll('*')].some((child) => {
            const inner = child.getBoundingClientRect();
            return inner.left < outer.left - 0.5 || inner.right > outer.right + 0.5;
          });
        });
        expect(overflow).toBe(false);
      }
      const { scrollWidth, clientWidth } = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        clientWidth: document.documentElement.clientWidth,
      }));
      expect(scrollWidth).toBeLessThanOrEqual(clientWidth);
    });

    test('shows the two links side by side, centred, within 41rem and over a bottom line', async ({
      page,
    }) => {
      await openSwitcher(page, url);
      await page.evaluate(() => document.fonts.ready.then(() => undefined));
      const viewport = page.viewportSize();
      if (!viewport) throw new Error('Sin viewport');
      const [first, second] = await Promise.all(
        [0, 1].map((index) => switcherLinksOf(page).nth(index).boundingBox()),
      );
      if (!first || !second) throw new Error('Faltan los enlaces del selector');
      // En la misma fila (también a 390 px), el primero a la izquierda y con el mismo ancho.
      expect(Math.abs(first.y - second.y)).toBeLessThanOrEqual(1);
      expect(first.x + first.width).toBeLessThanOrEqual(second.x);
      expect(Math.abs(first.width - second.width)).toBeLessThanOrEqual(1);
      // Separación de .story-tabs: clamp(.5rem, 3vw, 2.5rem).
      expect(
        Math.abs(second.x - (first.x + first.width) - switcherGap(viewport.width)),
      ).toBeLessThanOrEqual(1.5);
      // Ancho: 41rem como máximo, dentro de los márgenes de la página, y centrado.
      const clientWidth = await page.evaluate(() => document.documentElement.clientWidth);
      const left = first.x;
      const right = second.x + second.width;
      const expectedWidth = Math.min(switcherMaxWidth, clientWidth - 2 * gutterOf(viewport.width));
      expect(Math.abs(right - left - expectedWidth)).toBeLessThanOrEqual(1.5);
      expect(Math.abs((left + right) / 2 - clientWidth / 2)).toBeLessThanOrEqual(1);
      // Línea inferior de 1 px en el color line bajo los dos enlaces (border-bottom de .story-tabs).
      const lines = await switcherOf(page).evaluate((nav) => {
        const links = [...nav.querySelectorAll('a')];
        return [nav, ...nav.querySelectorAll('*')]
          .filter((element) => links.every((link) => element.contains(link)))
          .map((element) => {
            const style = getComputedStyle(element);
            return {
              'border-bottom-width': style.borderBottomWidth,
              'border-bottom-style': style.borderBottomStyle,
              'border-bottom-color': style.borderBottomColor,
              'box-shadow': style.boxShadow,
            };
          });
      });
      expect(lines.some(hasBottomLine), JSON.stringify(lines)).toBe(true);
    });

    test('styles the current book as the selected tab and the other one as idle', async ({
      page,
    }) => {
      await openSwitcher(page, url);
      await page.evaluate(() => document.fonts.ready.then(() => undefined));
      const viewport = page.viewportSize();
      if (!viewport) throw new Error('Sin viewport');
      await page.mouse.move(0, 0);
      const current = switcherLinkOf(page, book);
      const titleIn = (link: Locator, item: Book) =>
        link.getByText(plainOf(item.data.title), { exact: true });
      const countIn = (link: Locator, item: Book) =>
        link.getByText(storyCountOf(item), { exact: true });
      const colorOf = async (locator: Locator) => (await stylesOf(locator, ['color'])).color;

      // Seleccionado: título en paper, recuento en rosa y línea rosa de 2 px debajo.
      await expect
        .poll(async () => isColor(await colorOf(titleIn(current, book)), colors.paper))
        .toBe(true);
      expectColor(await colorOf(countIn(current, book)), colors.rose, 'recuento del libro actual');
      expect(await hasRoseUnderline(current)).toBe(true);

      for (const other of others) {
        const link = switcherLinkOf(page, other);
        // Sin seleccionar: título y recuento en muted y sin línea rosa.
        await expect
          .poll(async () => isColor(await colorOf(titleIn(link, other)), colors.muted))
          .toBe(true);
        expectColor(await colorOf(countIn(link, other)), colors.muted, 'recuento del otro libro');
        expect(await hasRoseUnderline(link)).toBe(false);
      }

      // Tipografía de .story-tab: título en Instrument Serif 400 y recuento en DM Sans 500 de 12 px,
      // sin partirse.
      for (const item of books) {
        const link = switcherLinkOf(page, item);
        const title = await stylesOf(titleIn(link, item), [
          'font-family',
          'font-weight',
          'font-size',
        ]);
        expect(title['font-family']).toMatch(/^"?Instrument Serif"?/);
        expect(title['font-weight']).toBe('400');
        expectPx(title['font-size'], switcherTitleSize(viewport.width), 'tamaño del título', 0.1);
        const count = await stylesOf(countIn(link, item), [
          'font-family',
          'font-weight',
          'font-size',
          'white-space',
        ]);
        expect(count['font-family']).toMatch(/^"?DM Sans"?/);
        expect(count['font-weight']).toBe('500');
        expectPx(count['font-size'], 12, 'tamaño del recuento');
        expect(count['white-space']).toMatch(/^(nowrap|pre)$/);
        // Como .story-tab: el recuento debajo del título y los dos centrados en el enlace.
        const [linkBox, titleBox, countBox] = await Promise.all([
          link.boundingBox(),
          titleIn(link, item).boundingBox(),
          countIn(link, item).boundingBox(),
        ]);
        if (!linkBox || !titleBox || !countBox) throw new Error('Faltan las cajas del enlace');
        expect(countBox.y).toBeGreaterThanOrEqual(titleBox.y + titleBox.height - 1);
        const centre = (box: { x: number; width: number }) => box.x + box.width / 2;
        expect(Math.abs(centre(titleBox) - centre(linkBox))).toBeLessThanOrEqual(1.5);
        expect(Math.abs(centre(countBox) - centre(linkBox))).toBeLessThanOrEqual(1.5);
      }
    });

    test('the selected style depends on aria-current and an idle link turns paper on hover', async ({
      page,
    }) => {
      await openSwitcher(page, url);
      await page.mouse.move(0, 0);
      const current = switcherLinkOf(page, book);
      const title = current.getByText(heading, { exact: true });
      // Sin aria-current, el enlace del libro actual es uno más: muted y sin línea rosa.
      await current.evaluate((element) => element.removeAttribute('aria-current'));
      await expect
        .poll(async () => isColor((await stylesOf(title, ['color'])).color, colors.muted))
        .toBe(true);
      await expect.poll(() => hasRoseUnderline(current)).toBe(false);

      for (const other of others) {
        const link = switcherLinkOf(page, other);
        const otherTitle = link.getByText(plainOf(other.data.title), { exact: true });
        await link.hover();
        await expect
          .poll(async () => isColor((await stylesOf(otherTitle, ['color'])).color, colors.paper))
          .toBe(true);
      }
    });
  });

  test.describe(`served HTML of the book switcher on ${url} (no JavaScript involved)`, () => {
    test('already contains the switcher after the summary, with both links and the current one marked', async ({
      request,
    }) => {
      const response = await request.get(url);
      expect(response.status()).toBe(200);
      const html = await response.text();
      const main = html.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i)?.[1] ?? '';
      const switchers = switcherBlocksOf(main, ui.bookSwitcher.label);
      expect(switchers, 'no hay un <nav> con la etiqueta del selector en main').toHaveLength(1);
      const [switcher] = switchers;
      const anchors = anchorsIn(switcher?.inner ?? '');
      expect(anchors.map(({ tag }) => attrOf(tag, 'href'))).toEqual(books.map(bookPath));
      expect(anchors.map(({ tag }) => attrOf(tag, 'aria-current') ?? null)).toEqual(
        books.map((item) => (item.id === book.id ? 'page' : null)),
      );
      expect(anchors.map(({ texts }) => texts)).toEqual(
        books.map((item) => [plainOf(item.data.title), storyCountOf(item)]),
      );
      // Después del resumen: el primer </p> que sigue al </h1>.
      const summaryEnd = main.indexOf('</p>', main.search(/<\/h1>/i));
      expect(summaryEnd).toBeGreaterThan(0);
      expect(switcher?.index ?? -1).toBeGreaterThan(summaryEnd);
      // Sin pestañas, sin script dentro y sin la plantilla sin sustituir.
      expect(switcher?.inner ?? '').not.toMatch(/<script\b/i);
      expect(main).not.toMatch(/\srole\s*=\s*["']?tab/i);
      expect(main).not.toMatch(/\saria-selected\b/i);
      expect(decodeEntities(html)).not.toContain('{count}');
    });
  });
}

// El selector es de la página de libro, no del layout: la portada y la 404 no lo llevan
// (frontend.md, «Páginas»). Se compara con una página de libro para que la prueba no pase sola.
test.describe('book switcher only on the book pages', () => {
  test('is on each book page but not on the home page nor on the 404 page', async ({ page }) => {
    for (const book of books) {
      await openSwitcher(page, bookPath(book));
    }
    for (const [pathname, status] of [
      ['/', 200],
      ['/libro-que-no-existe/', 404],
    ] as const) {
      const response = await page.goto(pathname);
      expect(response?.status(), pathname).toBe(status);
      await expect(
        page.getByRole('navigation', { name: ui.bookSwitcher.label, exact: true }),
        pathname,
      ).toHaveCount(0);
      // Ningún enlace marca un libro como página actual fuera de su propia página.
      for (const book of books)
        await expect(
          page.locator(`a[aria-current="page"][href="${bookPath(book)}"]`),
          pathname,
        ).toHaveCount(0);
    }
  });
});

// Marcado del componente sin código, como markupOf, pero quitando antes las llaves de las cadenas
// de JavaScript ('{count}', `/${id}/`): si no, una expresión como
// {ui.bookSwitcher.storyCount.replace('{count}', …)} quedaría a medias y su código parecería texto.
const switcherMarkupOf = (source: string) =>
  markupOf(
    source
      .replace(/^---[\s\S]*?\n---/, '')
      .replace(/(['"`])(?:(?!\1)[^\\\n]|\\.)*\1/g, (literal) => literal.replace(/[{}]/g, '')),
  );

// Quita el frontmatter (tras comprobar que existe el archivo) para revisar el marcado.
const readSwitcher = () => {
  const file = path.join(root, switcherComponent);
  expect(existsSync(file), `falta ${switcherComponent}`).toBe(true);
  return readFileSync(file, 'utf8');
};

test.describe(`${switcherComponent}: links built from the books collection and ui.json`, () => {
  test('is imported by the book page template and rendered after the summary', () => {
    readSwitcher();
    const source = readTemplate();
    expect(source).toMatch(
      /import\s+BookSwitcher\s+from\s+['"][./]*components\/BookSwitcher(\.astro)?['"]/,
    );
    const markup = source.replace(/^---[\s\S]*?\n---/, '');
    const usages = [...markup.matchAll(/<BookSwitcher\b/g)];
    expect(usages).toHaveLength(1);
    const h1End = markup.search(/<\/h1>/);
    const usage = usages[0]?.index ?? -1;
    expect(h1End).toBeGreaterThan(0);
    expect(usage).toBeGreaterThan(h1End);
    // Entre el h1 y el selector se cierra el párrafo del resumen.
    expect(markup.slice(h1End, usage)).toMatch(/<\/p>/);
  });

  test('has no literal text between tags', () => {
    const texts = [...switcherMarkupOf(readSwitcher()).matchAll(/>([^<>]*)</g)]
      .map((match) => match[1].replace(/\{\}/g, '').trim())
      .filter((text) => /\p{L}/u.test(text));
    expect(texts).toEqual([]);
  });

  test('has no literal human-readable attribute values', () => {
    const markup = switcherMarkupOf(readSwitcher());
    const literals = textAttributes.flatMap((name) =>
      [...markup.matchAll(new RegExp(`\\s${name}\\s*=\\s*"([^"]*)"`, 'g'))].map(
        (match) => `${name}="${match[1]}"`,
      ),
    );
    expect(literals).toEqual([]);
  });

  test('names no book and copies no text of the books or of ui.json', () => {
    const source = readSwitcher();
    const bookTexts = books.flatMap(({ id, data }) => [id, data.title, storyCountOf({ id, data })]);
    expect(bookTexts.filter((text) => source.includes(text))).toEqual([]);
    const uiTexts = stringsOf(ui).filter((text) => /\p{L}{3}/u.test(text));
    expect(uiTexts.filter((text) => source.includes(text))).toEqual([]);
  });

  test('has no script and no tab roles', () => {
    const source = readSwitcher();
    expect(source).not.toMatch(/<script\b/i);
    expect(source).not.toMatch(/role\s*=\s*["']?tab/i);
    expect(source).not.toMatch(/aria-selected/i);
  });
});

// Compilación de una copia con otros textos del selector en ui.json y los number de los libros
// intercambiados: la etiqueta y el recuento tienen que salir de allí (un «relatos» escrito en el
// componente se nota aquí) y el orden, de number. Una sola vez, en
// desktop: el resultado no depende del ancho ni de JavaScript.
test.describe('book switcher built from a copy with other ui.json texts', () => {
  test.describe.configure({ timeout: 240_000 });

  test('takes its label and its story count template from ui.json and its order from number', () => {
    test.skip(test.info().project.name !== 'desktop', 'compila una sola vez, en desktop');
    const dir = copyProject();
    try {
      const original = readUi(dir);
      const label = 'Selector de prueba & «libros»';
      const storyCount = 'Historias: {count} & más';
      writeUiInCopy(dir, { ...original, bookSwitcher: { label, storyCount } });
      // Además se intercambian los number de los dos libros: el orden del selector sale de number,
      // no del nombre de archivo ni de una lista escrita a mano.
      for (const book of books) {
        const file = path.join(booksDir(dir), `${book.id}.yaml`);
        const source = readFileSync(file, 'utf8');
        expect(source, `${book.id}.yaml no tiene number: ${book.data.number}`).toMatch(
          new RegExp(`^number: ${book.data.number}$`, 'm'),
        );
        writeFileSync(
          file,
          source.replace(/^number: \d+$/m, `number: ${books.length + 1 - book.data.number}`),
        );
      }
      const swapped = readBooks(dir);
      expect(swapped.map(({ id }) => id)).toEqual([...books].reverse().map(({ id }) => id));
      const result = buildCopy(dir);
      expect(result.status, result.output).toBe(0);

      for (const book of books) {
        const file = path.join(result.outDir, book.id, 'index.html');
        expect(existsSync(file), `no se generó ${book.id}/index.html`).toBe(true);
        const html = readFileSync(file, 'utf8');
        const main = html.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i)?.[1] ?? '';
        const switchers = switcherBlocksOf(main, label);
        expect(switchers, book.id).toHaveLength(1);
        const anchors = anchorsIn(switchers[0]?.inner ?? '');
        expect(anchors.map(({ tag }) => attrOf(tag, 'href'))).toEqual(swapped.map(bookPath));
        expect(anchors.map(({ texts }) => texts)).toEqual(
          swapped.map((item) => [plainOf(item.data.title), storyCountOf(item, storyCount)]),
        );
        expect(anchors.map(({ tag }) => attrOf(tag, 'aria-current') ?? null)).toEqual(
          swapped.map((item) => (item.id === book.id ? 'page' : null)),
        );
        // No quedan los textos originales ni la plantilla sin sustituir.
        const decoded = decodeEntities(html);
        expect(decoded).not.toContain(original.bookSwitcher.label);
        expect(decoded).not.toContain('{count}');
        expect(switcherBlocksOf(main, original.bookSwitcher.label)).toHaveLength(0);
        expect(
          textNodesOf(switchers[0]?.inner ?? '').filter((text) => /relatos/i.test(text)),
        ).toEqual([]);
      }
    } finally {
      removeDir(dir);
    }
  });
});

// Premisa (docs/specs/003-libro.md, tarea 6 del plan; frontend.md, «Variantes de MediaBlock»,
// «Cita de la premisa» e «Imágenes»): MediaBlock con la variante premise justo después del
// selector, como .book-preface del mockup. Imagen apaisada 97/60 junto al texto en escritorio y
// apilada por debajo de 42rem; antetítulo con línea, titular h2 en serif, texto y cita en cursiva.
// La imagen es un <picture> de astro:assets con fuentes AVIF y WebP en varios anchos que no superan
// el original, y un <img> con el alt de la colección, width y height. Todo está en el HTML: corre en
// los cuatro proyectos, con y sin JavaScript.

const mediaBlockComponent = 'src/components/MediaBlock.astro';

// Medidas y colores del mockup (.book-preface, .preface-visual, .preface-copy, .eyebrow), en px
// con 1rem = 16 px y el ancho de la ventana como 100vw.
const premiseMaxWidth = 62 * 16;
const premiseGap = (width: number) =>
  isMobileWidth(width) ? 1.3 * 16 : clamp(1.5 * 16, 0.042 * width, 4 * 16);
const premiseHeadingSize = (width: number) => clamp(2.1 * 16, 0.0335 * width, 3.1 * 16);
const premiseQuoteSize = (width: number) => clamp(1.3 * 16, 0.0175 * width, 1.55 * 16);
const premiseAspect = 97 / 60;
const premiseColors = {
  // .preface-voice: #ead9d2
  quote: [234, 217, 210, 1],
  // Borde de .preface-visual: #d3948738
  frame: [211, 148, 135, 0x38 / 255],
} as const satisfies Record<string, Rgba>;

const premiseImageOf = (page: Page, book: Book) =>
  mainOf(page).getByAltText(book.data.premise.alt, { exact: true });
const premiseHeadingOf = (page: Page, book: Book) =>
  mainOf(page).getByRole('heading', {
    level: 2,
    name: normalizeSpace(plainOf(book.data.premise.heading)),
    exact: true,
  });
const premiseTextOf = (page: Page, text: string) =>
  mainOf(page).getByText(normalizeSpace(plainOf(text)), { exact: true });

// Abre la página y exige la imagen y el titular de la premisa: sin ellos, las pruebas que miden
// esperarían hasta agotar el tiempo en lugar de fallar enseguida.
const openPremise = async (page: Page, url: string, book: Book) => {
  await openBook(page, url);
  await expect(
    premiseImageOf(page, book),
    'no está la imagen de la premisa con su alt',
  ).toHaveCount(1);
  await expect(premiseHeadingOf(page, book), 'no está el titular h2 de la premisa').toHaveCount(1);
};

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface PremiseStructure {
  blockIsMain: boolean;
  navBeforeBlock: boolean;
  nested: boolean;
  between: { texts: string[]; elements: string[] };
  firstImageIsPremise: boolean;
  firstH2IsPremise: boolean;
  texts: string[];
  headings: string[];
  interactive: number;
  images: number;
  pictures: number;
  parts: Record<'eyebrow' | 'text' | 'quote', { tag: string; insideHeading: boolean } | null>;
  order: string[];
  textContainsQuote: boolean;
  boxes: Record<'block' | 'imageItem' | 'copyItem' | 'image', Box | null> &
    Record<'eyebrow' | 'heading' | 'text' | 'quote', Box | null>;
  copyTextAlign: string;
}

// Estructura de la premisa en la página: el bloque es el antecesor común más cercano de la imagen y
// del titular; sus columnas, los hijos directos del bloque que contienen cada uno.
const premiseStructureOf = (page: Page, book: Book): Promise<PremiseStructure | null> =>
  page.evaluate(
    ({ alt, heading, eyebrow, text, quote, label }) => {
      const main = document.querySelector('main');
      if (!main) return null;
      const norm = (value: string | null) => (value ?? '').replace(/\s+/g, ' ').trim();
      const image = [...main.querySelectorAll('img')].find(
        (img) => img.getAttribute('alt') === alt,
      );
      const h2 = [...main.querySelectorAll('h2')].find(
        (item) => norm(item.textContent) === heading,
      );
      const nav = [...main.querySelectorAll('nav')].find(
        (item) => item.getAttribute('aria-label') === label,
      );
      if (!image || !h2 || !nav) return null;
      let block: Element | null = image.parentElement;
      while (block && !block.contains(h2)) block = block.parentElement;
      if (!block) return null;
      const follows = (a: Node, b: Node) =>
        !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) &&
        !a.contains(b) &&
        !b.contains(a);
      const visibleTexts = (root: Node, keep: (node: Node) => boolean) => {
        const found: string[] = [];
        const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
        for (let node = walker.nextNode(); node; node = walker.nextNode())
          if (
            /\S/.test(node.textContent ?? '') &&
            !node.parentElement?.closest('script, style, template, noscript') &&
            keep(node)
          )
            found.push(norm(node.textContent));
        return found;
      };
      const container = block;
      const between = (node: Node) => follows(nav, node) && follows(node, container);
      // El elemento más interno del bloque cuyo texto es exactamente el buscado.
      const elementWithText = (wanted: string) => {
        const matches = [...container.querySelectorAll('*')].filter(
          (element) => norm(element.textContent) === wanted,
        );
        return (
          matches.find(
            (element) => !matches.some((other) => other !== element && element.contains(other)),
          ) ?? null
        );
      };
      const parts = {
        eyebrow: elementWithText(eyebrow),
        text: elementWithText(text),
        quote: elementWithText(quote),
      };
      const describe = (element: Element | null) =>
        element
          ? { tag: element.tagName, insideHeading: !!element.closest('h1, h2, h3, h4, h5, h6') }
          : null;
      const named: [string, Element | null][] = [
        ['eyebrow', parts.eyebrow],
        ['heading', h2],
        ['text', parts.text],
        ['quote', parts.quote],
      ];
      const ordered = named
        .filter((entry): entry is [string, Element] => entry[1] !== null)
        .sort(([, a], [, b]) => (a === b ? 0 : follows(a, b) ? -1 : 1))
        .map(([name]) => name);
      const childContaining = (target: Element) =>
        [...container.children].find((child) => child.contains(target)) ?? null;
      const boxOf = (element: Element | null) => {
        if (!element) return null;
        const rect = element.getBoundingClientRect();
        return { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
      };
      const copyItem = childContaining(h2);
      return {
        blockIsMain: container === main,
        navBeforeBlock: follows(nav, container),
        nested: nav.contains(container) || container.contains(nav),
        between: {
          texts: visibleTexts(main, between),
          elements: [
            ...main.querySelectorAll(
              'a, button, img, picture, svg, figure, section, article, ul, ol, dl, h1, h2, h3, h4, h5, h6',
            ),
          ]
            .filter(between)
            .map((element) => element.outerHTML.slice(0, 80)),
        },
        firstImageIsPremise: main.querySelector('img') === image,
        firstH2IsPremise: main.querySelector('h2') === h2,
        texts: visibleTexts(container, () => true),
        headings: [...container.querySelectorAll('h1, h2, h3, h4, h5, h6')].map(
          (element) => element.tagName,
        ),
        interactive: container.querySelectorAll('a, button, input, select, textarea').length,
        images: container.querySelectorAll('img').length,
        pictures: container.querySelectorAll('picture').length,
        parts: {
          eyebrow: describe(parts.eyebrow),
          text: describe(parts.text),
          quote: describe(parts.quote),
        },
        order: ordered,
        textContainsQuote: !!parts.text && !!parts.quote && parts.text.contains(parts.quote),
        boxes: {
          block: boxOf(container),
          imageItem: boxOf(childContaining(image)),
          copyItem: boxOf(copyItem),
          image: boxOf(image),
          eyebrow: boxOf(parts.eyebrow),
          heading: boxOf(h2),
          text: boxOf(parts.text),
          quote: boxOf(parts.quote),
        },
        copyTextAlign: copyItem ? getComputedStyle(copyItem).textAlign : '',
      };
    },
    {
      alt: book.data.premise.alt,
      heading: normalizeSpace(plainOf(book.data.premise.heading)),
      eyebrow: normalizeSpace(plainOf(book.data.premise.eyebrow)),
      text: normalizeSpace(plainOf(book.data.premise.text)),
      quote: normalizeSpace(plainOf(book.data.premise.quote)),
      label: ui.bookSwitcher.label,
    },
  );

// Atributos de la imagen de la premisa: el <picture> que la envuelve, sus <source> y el <img>.
interface PictureMarkup {
  parent: string;
  sources: {
    type: string | null;
    srcset: string | null;
    sizes: string | null;
    media: string | null;
  }[];
  img: {
    src: string | null;
    srcset: string | null;
    sizes: string | null;
    alt: string | null;
    width: string | null;
    height: string | null;
  };
}

const pictureMarkupOf = (image: Locator): Promise<PictureMarkup> =>
  image.evaluate((img) => {
    const picture = img.parentElement;
    return {
      parent: picture?.tagName ?? '',
      sources: [...(picture?.querySelectorAll(':scope > source') ?? [])].map((source) => ({
        type: source.getAttribute('type'),
        srcset: source.getAttribute('srcset'),
        sizes: source.getAttribute('sizes'),
        media: source.getAttribute('media'),
      })),
      img: {
        src: img.getAttribute('src'),
        srcset: img.getAttribute('srcset'),
        sizes: img.getAttribute('sizes'),
        alt: img.getAttribute('alt'),
        width: img.getAttribute('width'),
        height: img.getAttribute('height'),
      },
    };
  });

// Tipo MIME de una URL de imagen por su extensión.
const typeOfUrl = (url: string) => {
  const extension = new URL(url, 'http://localhost').pathname.match(/\.([a-z0-9]+)$/i)?.[1];
  return extension ? `image/${extension.toLowerCase().replace('jpg', 'jpeg')}` : '';
};

// Todas las URL de imagen de un <picture>: los srcset de las fuentes, el src y el srcset del <img>.
const pictureUrlsOf = (markup: PictureMarkup) => {
  const candidates = [
    ...markup.sources.flatMap((source) => parseSrcset(source.srcset ?? '')),
    ...parseSrcset(markup.img.srcset ?? ''),
  ];
  const urls = new Set(candidates.map(({ url }) => url));
  if (markup.img.src) urls.add(markup.img.src);
  return { candidates, urls: [...urls] };
};

// Valor de un atributo sizes en esta ventana: la primera condición que se cumple da el ancho (en
// px CSS); «auto» se devuelve tal cual (el navegador usa el ancho de la maqueta).
const resolveSizes = (page: Page, sizes: string) =>
  page.evaluate((value) => {
    const splitTop = (text: string, separator: RegExp) => {
      const parts: string[] = [];
      let depth = 0;
      let current = '';
      for (const char of text) {
        if (char === '(') depth += 1;
        if (char === ')') depth -= 1;
        if (depth === 0 && separator.test(char)) {
          if (current.trim()) parts.push(current.trim());
          current = '';
        } else current += char;
      }
      if (current.trim()) parts.push(current.trim());
      return parts;
    };
    for (const entry of splitTop(value, /,/)) {
      const tokens = splitTop(entry, /\s/);
      const length = tokens.pop() ?? '';
      const condition = tokens.join(' ');
      if (condition && !window.matchMedia(condition).matches) continue;
      if (length === 'auto') return 'auto';
      const probe = document.createElement('div');
      probe.style.cssText = `position:absolute;visibility:hidden;height:1px;width:${length}`;
      document.body.append(probe);
      const width = probe.getBoundingClientRect().width;
      probe.remove();
      return width;
    }
    return window.innerWidth;
  }, sizes);

// Maqueta de la premisa en la ventana actual (.book-preface del mockup): dos columnas desde 42rem
// y una por debajo. Con `pageScroll`, además, la página entera no se desplaza en horizontal.
const expectPremiseLayout = async (page: Page, book: Book, { pageScroll = true } = {}) => {
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  const viewport = page.viewportSize();
  if (!viewport) throw new Error('Sin viewport');
  const clientWidth = await page.evaluate(() => document.documentElement.clientWidth);
  const structure = await premiseStructureOf(page, book);
  const boxes = structure?.boxes;
  if (!boxes?.block || !boxes.imageItem || !boxes.copyItem || !boxes.image)
    throw new Error('Faltan las cajas de la premisa');
  const { block, imageItem, copyItem, image } = boxes;
  expect(imageItem).not.toEqual(copyItem);
  const gap = premiseGap(viewport.width);
  // Ancho de .book-preface: 62rem como máximo, dentro de los márgenes, y centrado.
  const width = Math.min(premiseMaxWidth, clientWidth - 2 * gutterOf(viewport.width));
  expect(Math.abs(block.width - width)).toBeLessThanOrEqual(1.5);
  expect(Math.abs(block.x + block.width / 2 - clientWidth / 2)).toBeLessThanOrEqual(1);

  if (isMobileWidth(viewport.width)) {
    // Por debajo de 42rem: una columna, la imagen encima y el texto debajo, con 1.3rem.
    expect(Math.abs(imageItem.width - width)).toBeLessThanOrEqual(1.5);
    expect(Math.abs(copyItem.width - width)).toBeLessThanOrEqual(1.5);
    expect(Math.abs(imageItem.x - block.x)).toBeLessThanOrEqual(1);
    expect(Math.abs(copyItem.y - (imageItem.y + imageItem.height) - gap)).toBeLessThanOrEqual(1.5);
  } else {
    // En escritorio: dos columnas 1.25fr / 1fr, la imagen a la izquierda, centradas en vertical.
    const columns = width - gap;
    expect(Math.abs(imageItem.width - (columns * 1.25) / 2.25)).toBeLessThanOrEqual(1.5);
    expect(Math.abs(copyItem.width - columns / 2.25)).toBeLessThanOrEqual(1.5);
    expect(Math.abs(imageItem.x - block.x)).toBeLessThanOrEqual(1);
    expect(Math.abs(copyItem.x - (imageItem.x + imageItem.width) - gap)).toBeLessThanOrEqual(1.5);
    const middle = (box: Box) => box.y + box.height / 2;
    expect(Math.abs(middle(imageItem) - middle(copyItem))).toBeLessThanOrEqual(1.5);
  }
  // La imagen llena su columna (salvo el borde de 1 px) con la proporción 97/60 del mockup.
  expect(Math.abs(image.width - imageItem.width)).toBeLessThanOrEqual(2.5);
  expect(Math.abs(image.width / image.height - premiseAspect)).toBeLessThanOrEqual(0.02);
  expect(image.x).toBeGreaterThanOrEqual(0);
  expect(image.x + image.width).toBeLessThanOrEqual(clientWidth);
  // Marco de .preface-visual: borde de 1 px en #d3948738 alrededor de la imagen.
  const frame = await premiseImageOf(page, book).evaluate((img) => {
    for (let node = img.parentElement; node && node.tagName !== 'MAIN'; node = node.parentElement) {
      const style = getComputedStyle(node);
      if (style.borderTopStyle === 'solid' && Number.parseFloat(style.borderTopWidth) > 0)
        return {
          width: [
            style.borderTopWidth,
            style.borderRightWidth,
            style.borderBottomWidth,
            style.borderLeftWidth,
          ],
          color: style.borderTopColor,
        };
    }
    return null;
  });
  expect(frame, 'la imagen no tiene el borde de .preface-visual').not.toBeNull();
  expect(frame?.width).toEqual(['1px', '1px', '1px', '1px']);
  expectColor(frame?.color ?? '', premiseColors.frame, 'borde de la imagen');
  // Sin desplazamiento horizontal: el bloque cabe en la ventana y, con pageScroll, la página.
  expect(block.x).toBeGreaterThanOrEqual(0);
  expect(block.x + block.width).toBeLessThanOrEqual(clientWidth);
  if (!pageScroll) return;
  const { scrollWidth } = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
  }));
  expect(scrollWidth).toBeLessThanOrEqual(clientWidth);
};

for (const book of books) {
  const url = bookPath(book);
  const { premise } = book.data;
  const expected = {
    eyebrow: normalizeSpace(plainOf(premise.eyebrow)),
    heading: normalizeSpace(plainOf(premise.heading)),
    text: normalizeSpace(plainOf(premise.text)),
    quote: normalizeSpace(plainOf(premise.quote)),
  };
  const original = imageFileSize(premiseImageFileOf(book));
  const others = books.filter((other) => other.id !== book.id);

  test.describe(`premise on ${url}`, () => {
    test('comes right after the book switcher: the first image and the first h2 of main', async ({
      page,
    }) => {
      await openPremise(page, url, book);
      const structure = await premiseStructureOf(page, book);
      expect(structure, 'faltan el selector, la imagen o el titular de la premisa').not.toBeNull();
      expect(structure?.blockIsMain, 'la imagen y el titular no comparten bloque').toBe(false);
      expect(structure?.nested).toBe(false);
      expect(structure?.navBeforeBlock).toBe(true);
      // Nada entre el selector y la premisa: ni texto, ni enlaces, ni imágenes, ni titulares.
      expect(structure?.between).toEqual({ texts: [], elements: [] });
      expect(structure?.firstImageIsPremise).toBe(true);
      expect(structure?.firstH2IsPremise).toBe(true);
    });

    test('shows the eyebrow, an h2 heading, the text and the quote of the book, in that order and nothing else', async ({
      page,
    }) => {
      await openPremise(page, url, book);
      const structure = await premiseStructureOf(page, book);
      expect(structure).not.toBeNull();
      // Exactamente los cuatro textos de la colección, en el orden del mockup.
      expect(normalizeSpace((structure?.texts ?? []).join(' '))).toBe(
        [expected.eyebrow, expected.heading, expected.text, expected.quote].join(' '),
      );
      expect(structure?.order).toEqual(['eyebrow', 'heading', 'text', 'quote']);
      // Un solo titular, h2 (frontend.md, «Titulares sin saltos»); el antetítulo no es un titular.
      expect(structure?.headings).toEqual(['H2']);
      expect(structure?.parts.eyebrow?.insideHeading).toBe(false);
      expect(structure?.parts.eyebrow?.tag).not.toMatch(/^H[1-6]$/);
      // Texto y cita, cada uno en su propio párrafo: la cita no va dentro del texto.
      expect(structure?.parts.text).toEqual({ tag: 'P', insideHeading: false });
      expect(structure?.parts.quote).toEqual({ tag: 'P', insideHeading: false });
      expect(structure?.textContainsQuote).toBe(false);
      // Una sola imagen, en un <picture>, y sin acciones: la premisa no lleva enlaces ni botones.
      expect(structure?.images).toBe(1);
      expect(structure?.pictures).toBe(1);
      expect(structure?.interactive).toBe(0);
      for (const target of [
        premiseImageOf(page, book),
        premiseHeadingOf(page, book),
        premiseTextOf(page, premise.eyebrow),
        premiseTextOf(page, premise.text),
        premiseTextOf(page, premise.quote),
      ]) {
        await target.scrollIntoViewIfNeeded();
        await expect(target).toBeVisible();
        await expect.poll(() => effectiveOpacity(target)).toBe(1);
      }
      // El antetítulo se escribe tal cual en el HTML: la mayúscula es cosa del CSS.
      await expect(premiseTextOf(page, premise.eyebrow)).toHaveText(expected.eyebrow);
      // Sin asteriscos sin convertir y sin los textos del otro libro.
      const html = await mainOf(page).innerHTML();
      expect(textNodesOf(html).filter((text) => text.includes('*'))).toEqual([]);
      for (const other of others)
        await expect(
          mainOf(page).getByText(normalizeSpace(plainOf(other.data.premise.heading))),
        ).toHaveCount(0);
    });

    test('styles eyebrow, heading, text and quote like .preface-copy of the mockup', async ({
      page,
    }) => {
      await openPremise(page, url, book);
      await page.evaluate(() => document.fonts.ready.then(() => undefined));
      const viewport = page.viewportSize();
      if (!viewport) throw new Error('Sin viewport');

      // Antetítulo (.eyebrow.eyebrow-line): rosa, 12 px, 600, mayúsculas, tracking .18em y una
      // línea de 1.45rem × 1 px delante.
      const eyebrow = premiseTextOf(page, premise.eyebrow);
      const eyebrowStyle = await stylesOf(eyebrow, [
        'color',
        'font-size',
        'font-weight',
        'text-transform',
        'letter-spacing',
        'font-family',
      ]);
      expectColor(eyebrowStyle.color ?? '', colors.rose, 'antetítulo');
      expectPx(eyebrowStyle['font-size'] ?? '', 12, 'tamaño del antetítulo');
      expect(eyebrowStyle['font-weight']).toBe('600');
      expect(eyebrowStyle['text-transform']).toBe('uppercase');
      expectPx(eyebrowStyle['letter-spacing'] ?? '', 0.18 * 12, 'tracking del antetítulo', 0.1);
      expect(eyebrowStyle['font-family']).toMatch(/^"?DM Sans"?/);
      const line = await stylesOf(
        eyebrow,
        ['content', 'display', 'width', 'height', 'background-color'],
        '::before',
      );
      expect(line.content, 'el antetítulo no tiene la línea ::before').not.toMatch(
        /^(none|normal)$/,
      );
      expect(line.display).not.toBe('none');
      expectPx(line.width ?? '', 1.45 * 16, 'ancho de la línea del antetítulo', 0.1);
      expectPx(line.height ?? '', 1, 'alto de la línea del antetítulo');
      expectColor(line['background-color'] ?? '', colors.rose, 'línea del antetítulo');

      // Titular (.preface-copy h4): Instrument Serif 400, paper, clamp(2.1rem, 3.35vw, 3.1rem)/1.02.
      const heading = await stylesOf(premiseHeadingOf(page, book), [
        'font-family',
        'font-weight',
        'font-style',
        'font-size',
        'line-height',
        'color',
      ]);
      expect(heading['font-family']).toMatch(/^"?Instrument Serif"?/);
      expect(heading['font-weight']).toBe('400');
      expect(heading['font-style']).toBe('normal');
      expectPx(
        heading['font-size'] ?? '',
        premiseHeadingSize(viewport.width),
        'tamaño del titular',
        0.1,
      );
      expectPx(
        heading['line-height'] ?? '',
        premiseHeadingSize(viewport.width) * 1.02,
        'interlineado del titular',
        0.5,
      );
      expectColor(heading.color ?? '', colors.paper, 'titular');

      // Texto: muted, como máximo 30rem de ancho.
      const text = premiseTextOf(page, premise.text);
      const textStyle = await stylesOf(text, ['color', 'font-style']);
      expectColor(textStyle.color ?? '', colors.muted, 'texto de la premisa');
      expect(textStyle['font-style']).toBe('normal');
      const textBox = await text.boundingBox();
      if (!textBox) throw new Error('El texto no tiene caja');
      expect(textBox.width).toBeLessThanOrEqual(30 * 16 + 0.5);

      // Cita (.preface-voice): Instrument Serif en cursiva, #ead9d2, clamp(1.3rem, 1.75vw, 1.55rem)/1.25.
      const quote = await stylesOf(premiseTextOf(page, premise.quote), [
        'font-family',
        'font-style',
        'font-weight',
        'font-size',
        'line-height',
        'color',
      ]);
      expect(quote['font-family']).toMatch(/^"?Instrument Serif"?/);
      expect(quote['font-style']).toBe('italic');
      expect(quote['font-weight']).toBe('400');
      expectPx(
        quote['font-size'] ?? '',
        premiseQuoteSize(viewport.width),
        'tamaño de la cita',
        0.1,
      );
      expectPx(
        quote['line-height'] ?? '',
        premiseQuoteSize(viewport.width) * 1.25,
        'interlineado de la cita',
        0.5,
      );
      expectColor(quote.color ?? '', premiseColors.quote, 'cita');

      // Separaciones verticales del mockup: .8rem sobre el titular, .9rem bajo él y sobre la cita.
      const structure = await premiseStructureOf(page, book);
      const boxes = structure?.boxes;
      if (!boxes?.eyebrow || !boxes.heading || !boxes.text || !boxes.quote)
        throw new Error('Faltan las cajas del texto de la premisa');
      expect(
        Math.abs(boxes.heading.y - (boxes.eyebrow.y + boxes.eyebrow.height) - 0.8 * 16),
      ).toBeLessThanOrEqual(1);
      expect(
        Math.abs(boxes.text.y - (boxes.heading.y + boxes.heading.height) - 0.9 * 16),
      ).toBeLessThanOrEqual(1);
      expect(
        Math.abs(boxes.quote.y - (boxes.text.y + boxes.text.height) - 0.9 * 16),
      ).toBeLessThanOrEqual(1);
      // El texto de la premisa va alineado a la izquierda, no centrado como el resumen.
      expect(structure?.copyTextAlign).toMatch(/^(start|left)$/);
    });

    test('lays out image and text side by side from 42rem and stacked below, without horizontal scroll', async ({
      page,
    }) => {
      await openPremise(page, url, book);
      await expectPremiseLayout(page, book);
    });

    // El corte es el de 42rem (max-mobile), no el de 52rem (max-tablet): a 700 y 820 px ya son dos
    // columnas, a 660 px y a 320 px una. Comprueba el bloque, no el resto de la página.
    for (const width of [320, 660, 700, 820]) {
      test(`keeps the layout of its breakpoint at ${width} px`, async ({ page }) => {
        await page.setViewportSize({ width, height: 900 });
        await openPremise(page, url, book);
        await expectPremiseLayout(page, book, { pageScroll: false });
      });
    }

    test('serves the image in a <picture> with AVIF and WebP sources in several widths and an <img> with alt, width and height', async ({
      page,
    }) => {
      await openPremise(page, url, book);
      const markup = await pictureMarkupOf(premiseImageOf(page, book));
      expect(markup.parent).toBe('PICTURE');
      // Dos fuentes, AVIF primero: el navegador usa la primera que entiende.
      expect(markup.sources.map(({ type }) => type)).toEqual(['image/avif', 'image/webp']);
      const widthSets: number[][] = [];
      for (const source of markup.sources) {
        expect(source.media, 'las fuentes no se eligen por media').toBeNull();
        expect((source.sizes ?? '').trim().length, `${source.type} sin sizes`).toBeGreaterThan(0);
        const candidates = parseSrcset(source.srcset ?? '');
        // Varios anchos, todos con descriptor w, distintos y sin superar el original.
        const widths = candidates.map(({ descriptor }) => widthOf(descriptor));
        expect(widths.every(Number.isInteger), source.srcset ?? '').toBe(true);
        expect(new Set(widths).size).toBe(widths.length);
        expect(widths.length).toBeGreaterThanOrEqual(2);
        expect(Math.max(...widths)).toBeLessThanOrEqual(original.width);
        for (const { url: candidate } of candidates) expect(typeOfUrl(candidate)).toBe(source.type);
        widthSets.push([...widths].sort((a, b) => a - b));
      }
      // Los mismos anchos en AVIF y en WebP.
      expect(widthSets[0]).toEqual(widthSets[1]);
      // <img> de reserva: el alt de la colección, width y height enteros con la proporción del
      // original y en WebP o AVIF, nunca PNG ni JPEG.
      expect(markup.img.alt).toBe(premise.alt);
      expect(markup.img.width).toMatch(/^\d+$/);
      expect(markup.img.height).toMatch(/^\d+$/);
      const width = Number(markup.img.width);
      const height = Number(markup.img.height);
      expect(width).toBeGreaterThan(0);
      expect(width).toBeLessThanOrEqual(original.width);
      expect(Math.abs(height - (width * original.height) / original.width)).toBeLessThanOrEqual(1);
      const { urls } = pictureUrlsOf(markup);
      expect(urls.length).toBeGreaterThanOrEqual(2);
      for (const candidate of urls) expect(typeOfUrl(candidate)).toMatch(/^image\/(avif|webp)$/);
      expect(typeOfUrl(markup.img.src ?? '')).toMatch(/^image\/(avif|webp)$/);
      for (const { descriptor } of parseSrcset(markup.img.srcset ?? ''))
        expect(widthOf(descriptor)).toBeLessThanOrEqual(original.width);
    });

    test('every image URL of the premise responds 200 with a real AVIF or WebP no wider than the original', async ({
      page,
      request,
    }) => {
      await openPremise(page, url, book);
      const markup = await pictureMarkupOf(premiseImageOf(page, book));
      const { candidates, urls } = pictureUrlsOf(markup);
      expect(urls.length).toBeGreaterThanOrEqual(4);
      const sizes = new Map<string, { width: number; height: number; format: string }>();
      for (const candidate of urls) {
        const response = await request.get(candidate);
        expect(response.status(), candidate).toBe(200);
        const type = response.headers()['content-type'] ?? '';
        expect(type, candidate).toMatch(/^image\/(avif|webp)\b/);
        // El tipo servido es el de la extensión y el archivo lo es de verdad.
        expect(type.split(';')[0]).toBe(typeOfUrl(candidate));
        const size = imageSizeOf(await response.body());
        expect(size, `${candidate} no es un AVIF ni un WebP`).not.toBeNull();
        expect(`image/${size?.format}`).toBe(typeOfUrl(candidate));
        if (!size) continue;
        // Ningún ancho supera el original y se conserva la proporción.
        expect(size.width, candidate).toBeLessThanOrEqual(original.width);
        expect(
          Math.abs(size.height - (size.width * original.height) / original.width),
          candidate,
        ).toBeLessThanOrEqual(1);
        sizes.set(candidate, size);
      }
      // El descriptor de cada candidato dice el ancho real del archivo.
      for (const { url: candidate, descriptor } of candidates)
        expect(sizes.get(candidate)?.width, `${candidate} ${descriptor}`).toBe(widthOf(descriptor));
    });

    test('loads the image from the AVIF source, with sizes that fit its rendered width', async ({
      page,
    }) => {
      await openPremise(page, url, book);
      const image = premiseImageOf(page, book);
      await image.scrollIntoViewIfNeeded();
      await expect
        .poll(() =>
          image.evaluate(
            (img) => (img as HTMLImageElement).complete && (img as HTMLImageElement).naturalWidth,
          ),
        )
        .toBeGreaterThan(0);
      const loaded = await image.evaluate((img) => {
        const element = img as HTMLImageElement;
        return {
          naturalWidth: element.naturalWidth,
          naturalHeight: element.naturalHeight,
          currentSrc: element.currentSrc,
          renderedWidth: element.getBoundingClientRect().width,
          loading: element.getAttribute('loading'),
        };
      });
      expect(loaded.naturalWidth).toBeGreaterThan(0);
      expect(loaded.naturalHeight).toBeGreaterThan(0);
      expect(loaded.naturalWidth).toBeLessThanOrEqual(original.width);
      // Chrome entiende AVIF: usa la primera fuente.
      const markup = await pictureMarkupOf(image);
      const avif = markup.sources.find(({ type }) => type === 'image/avif');
      expect(avif, 'no hay fuente AVIF').toBeDefined();
      const avifUrls = parseSrcset(avif?.srcset ?? '').map(
        ({ url: candidate }) => new URL(candidate, page.url()).href,
      );
      expect(avifUrls).toContain(loaded.currentSrc);
      // sizes describe el ancho con que se pinta la imagen: ni menos (se vería borrosa) ni mucho
      // más (descargaría un archivo de más, como con 100vw en escritorio).
      const resolved = await resolveSizes(page, avif?.sizes ?? '');
      if (resolved === 'auto') expect(loaded.loading).toBe('lazy');
      else {
        expect(resolved).toBeGreaterThanOrEqual(loaded.renderedWidth - 1);
        expect(resolved).toBeLessThanOrEqual(
          Math.max(loaded.renderedWidth * 1.4, loaded.renderedWidth + 48),
        );
      }
    });
  });

  test.describe(`served HTML of the premise on ${url} (no JavaScript involved)`, () => {
    test('already contains the premise after the switcher, with its picture, eyebrow, h2, text and quote', async ({
      request,
    }) => {
      const response = await request.get(url);
      expect(response.status()).toBe(200);
      const html = await response.text();
      const main = html.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i)?.[1] ?? '';
      const switchers = switcherBlocksOf(main, ui.bookSwitcher.label);
      expect(switchers).toHaveLength(1);
      const switcherEnd = main.indexOf('</nav>', switchers[0]?.index ?? 0) + '</nav>'.length;
      const after = main.slice(switcherEnd);
      // La imagen de la premisa: un <picture> con fuentes AVIF y WebP y el <img> con su alt.
      const picture = after.match(/<picture\b[^>]*>([\s\S]*?)<\/picture>/i);
      expect(picture, 'no hay <picture> después del selector').not.toBeNull();
      const sources = tagsOf(picture?.[1] ?? '', 'source');
      expect(sources.map((tag) => attrOf(tag, 'type'))).toEqual(['image/avif', 'image/webp']);
      for (const tag of sources) {
        const widths = parseSrcset(decodeEntities(attrOf(tag, 'srcset') ?? '')).map(
          ({ descriptor }) => widthOf(descriptor),
        );
        expect(widths.length).toBeGreaterThanOrEqual(2);
        expect(Math.max(...widths)).toBeLessThanOrEqual(original.width);
      }
      const imgs = tagsOf(picture?.[1] ?? '', 'img');
      expect(imgs).toHaveLength(1);
      expect(decodeEntities(attrOf(imgs[0] ?? '', 'alt') ?? '')).toBe(premise.alt);
      expect(attrOf(imgs[0] ?? '', 'width')).toMatch(/^\d+$/);
      expect(attrOf(imgs[0] ?? '', 'height')).toMatch(/^\d+$/);
      // El primer <img> de main es el de la premisa y el primer h2, su titular.
      expect(decodeEntities(attrOf(tagsOf(main, 'img')[0] ?? '', 'alt') ?? '')).toBe(premise.alt);
      const firstH2 = main.match(/<h2\b[^>]*>([\s\S]*?)<\/h2>/i)?.[1] ?? '';
      expect(normalizeSpace(textNodesOf(firstH2).join(' '))).toBe(expected.heading);
      // Los textos, en el orden del mockup y ya en el HTML, justo después del selector.
      const texts = textNodesOf(after);
      expect(texts.slice(0, 4)).toEqual([
        expected.eyebrow,
        expected.heading,
        expected.text,
        expected.quote,
      ]);
      // Entre el selector y el <picture> o el primer texto no hay enlaces, titulares ni imágenes.
      const premiseStart = Math.min(
        after.search(/<picture\b/i),
        after.indexOf(expected.eyebrow) === -1 ? Infinity : after.indexOf(expected.eyebrow),
      );
      expect(after.slice(0, premiseStart)).not.toMatch(/<(a|button|img|h[1-6])\b/i);
    });
  });
}

// Marcado de un componente sin código: quita el frontmatter, los comentarios y los scripts, y
// sustituye cada expresión {…} de primer nivel (con sus llaves anidadas y sus cadenas) por {}.
const componentMarkupOf = (source: string) => {
  const markup = source
    .replace(/^---[\s\S]*?\n---/, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<script\b[\s\S]*?<\/script>/gi, '')
    .replace(/<style\b[\s\S]*?<\/style>/gi, '');
  let result = '';
  let depth = 0;
  let quote: string | null = null;
  for (let index = 0; index < markup.length; index += 1) {
    const char = markup[index] ?? '';
    if (depth > 0) {
      if (quote) {
        if (char === '\\') index += 1;
        else if (char === quote) quote = null;
      } else if (char === "'" || char === '"' || char === '`') quote = char;
      else if (char === '{') depth += 1;
      else if (char === '}') {
        depth -= 1;
        if (depth === 0) result += '{}';
      }
    } else if (char === '{') depth = 1;
    else result += char;
  }
  return result;
};

const readMediaBlock = () => {
  const file = path.join(root, mediaBlockComponent);
  expect(existsSync(file), `falta ${mediaBlockComponent}`).toBe(true);
  return readFileSync(file, 'utf8');
};

test.describe(`${mediaBlockComponent}: one component for every variant, without texts`, () => {
  test('is imported by the book page and used with variant="premise" right after the switcher', () => {
    readMediaBlock();
    const source = readTemplate();
    expect(source).toMatch(
      /import\s+MediaBlock\s+from\s+['"][./]*components\/MediaBlock(\.astro)?['"]/,
    );
    const markup = source.replace(/^---[\s\S]*?\n---/, '');
    const premiseUsage = markup.search(
      /<MediaBlock\b[^>]*?\bvariant=(?:"premise"|\{\s*['"]premise['"]\s*\})/,
    );
    expect(premiseUsage, 'no hay <MediaBlock variant="premise">').toBeGreaterThan(0);
    expect(premiseUsage).toBeGreaterThan(markup.search(/<BookSwitcher\b/));
    // La premisa sale de la entrada del libro, no de textos escritos en la plantilla.
    expect(markup).toMatch(/premise\.(image|alt|heading|text|quote|eyebrow)\b|\.\.\.\s*\w*premise/);
  });

  test('paints the image with Picture from astro:assets, never with a bare <img>', () => {
    const source = readMediaBlock();
    expect(source).toMatch(/import\s*\{[^}]*\bPicture\b[^}]*\}\s*from\s*['"]astro:assets['"]/);
    const markup = componentMarkupOf(source);
    expect(markup).toMatch(/<Picture\b/);
    expect(markup).not.toMatch(/<img\b/i);
  });

  test('types variant with the union exported from src/lib/media-block.ts', () => {
    const source = readMediaBlock();
    expect(source).toMatch(
      /import\s+(type\s+)?\{[^}]*\bMediaBlockVariant\b[^}]*\}\s*from\s*['"][./]*lib\/media-block(\.ts)?['"]/,
    );
    expect(source).toMatch(/\bvariant\s*:\s*MediaBlockVariant\b/);
  });

  test('has no literal text between tags', () => {
    const texts = [...componentMarkupOf(readMediaBlock()).matchAll(/>([^<>]*)</g)]
      .map((match) => (match[1] ?? '').replace(/\{\}/g, '').trim())
      .filter((text) => /\p{L}/u.test(text));
    expect(texts).toEqual([]);
  });

  test('has no literal human-readable attribute values', () => {
    const markup = componentMarkupOf(readMediaBlock());
    const literals = textAttributes.flatMap((name) =>
      [...markup.matchAll(new RegExp(`\\s${name}\\s*=\\s*"([^"]*)"`, 'g'))].map(
        (match) => `${name}="${match[1]}"`,
      ),
    );
    expect(literals).toEqual([]);
  });

  test('names no book, copies no text of the books or of ui.json and no image path', () => {
    const source = readMediaBlock();
    const bookTexts = books.flatMap(({ id, data }) => [
      id,
      data.title,
      data.premise.alt,
      data.premise.eyebrow,
      data.premise.heading,
      data.premise.text,
      data.premise.quote,
    ]);
    expect(bookTexts.filter((text) => source.includes(text))).toEqual([]);
    const uiTexts = stringsOf(ui).filter((text) => /\p{L}{3}/u.test(text));
    expect(uiTexts.filter((text) => source.includes(text))).toEqual([]);
    expect(source).not.toMatch(/\.(webp|avif|png|jpe?g)\b/i);
    expect(source).not.toMatch(/assets\//);
  });
});

// Relatos de la página de libro (docs/specs/003-libro.md, tarea 7 del plan; frontend.md, «Página
// de libro» y «Variantes de MediaBlock»): justo después de la premisa, una lista ordenada (<ol>)
// con un <li> por relato de getStoriesByBook, en el orden de `order`. Cada <li> lleva el id de la
// entrada (el ancla: /susurros-de-terror/#la-foto) y scroll-margin-top de la altura de la cabecera
// fija, y dentro un MediaBlock `story` (.story-entry del mockup): imagen cuadrada con borde y, al
// lado, el número a dos cifras (decorativo, aria-hidden), el título en h2 y la sinopsis, que pasa
// por rich-text.ts. Desde 42rem, filas .82fr/1fr que alternan el lado en los pares, con una línea
// entre filas. El carrusel de menos de 42rem llega en la tarea 8: aquí la maqueta se mide a 700,
// 820, 1024 y 1440 px en los cuatro proyectos, y el resto de pruebas corre con y sin JavaScript.

const stories = readStories();

// Medidas y colores del mockup (.story-list, .story-entry, .story-visual, .story-number y
// .story-entry h4), en px con 1rem = 16 px y el ancho de la ventana como 100vw.
const storyListMaxWidth = 62 * 16;
// .story-shell: 69rem de contenido dentro de los márgenes de la página.
const storyShellMaxWidth = 69 * 16;
const storyGap = (width: number) => clamp(1.5 * 16, 0.046 * width, 4.5 * 16);
const storyPadding = (width: number) => clamp(1.65 * 16, 0.0375 * width, 3.75 * 16);
const storyHeadingSize = (width: number) => clamp(2.45 * 16, 0.0435 * width, 4.15 * 16);
const storyNumberSize = (width: number) => clamp(1.35 * 16, 0.02 * width, 1.85 * 16);
// La imagen ocupa .82fr y el texto 1fr: en las impares imagen | texto, en las pares texto | imagen.
const storyImageShare = 0.82 / 1.82;
const storyCopyShare = 1 / 1.82;
const storyColors = {
  // Borde de .story-visual: #d3948738
  frame: [211, 148, 135, 0x38 / 255],
  // Fondo de .story-visual: #1e1316
  frameBackground: [0x1e, 0x13, 0x16, 1],
} as const satisfies Record<string, Rgba>;

// Altura de la cabecera fija (--spacing-header) en cada corte: 4.25rem, 4.5rem y 5.125rem.
const headerHeightAt = (width: number) =>
  (width < 42 * 16 ? 4.25 : width < 52 * 16 ? 4.5 : 5.125) * 16;

const storySynopsisOf = (story: Story) => normalizeSpace(plainOf(story.data.synopsis));
const storyTitleOf = (story: Story) => normalizeSpace(plainOf(story.data.title));
// Fragmentos en cursiva que marca la sinopsis (*…*): los que tienen que salir dentro de <em>.
const markedItalicsOf = (text: string) =>
  [...text.matchAll(/\*([^*]+)\*/g)].map((match) => normalizeSpace(match[1] ?? ''));

const storyItemOf = (page: Page, story: Story) => mainOf(page).locator(`li[id="${story.id}"]`);
const storyHeadingOf = (page: Page, story: Story) =>
  storyItemOf(page, story).getByRole('heading', {
    level: 2,
    name: storyTitleOf(story),
    exact: true,
  });
const storyImageOf = (page: Page, story: Story) =>
  storyItemOf(page, story).getByAltText(story.data.alt, { exact: true });
const storySynopsisLocatorOf = (page: Page, story: Story) =>
  storyItemOf(page, story).getByText(storySynopsisOf(story), { exact: true });

// Abre la página y exige el primer relato con su id: sin él, las pruebas que miden esperarían
// hasta agotar el tiempo en lugar de fallar enseguida.
const openStories = async (page: Page, url: string, book: Book) => {
  await openBook(page, url);
  const [first] = storiesOfBook(book, stories);
  if (!first) throw new Error(`${book.id} no tiene relatos`);
  await expect(
    storyItemOf(page, first),
    `no hay un <li id="${first.id}"> con el primer relato`,
  ).toHaveCount(1);
};

interface StoryItemStructure {
  tag: string;
  id: string | null;
  hidden: boolean;
  text: string;
  headings: { tag: string; text: string }[];
  number: { tag: string; decorative: boolean; insideHeading: boolean } | null;
  synopsis: { tag: string; insideHeading: boolean; ems: string[]; rawText: string } | null;
  order: string[];
  images: { alt: string | null; parent: string }[];
  pictures: number;
  interactive: number;
}

interface StoriesStructure {
  listTag: string;
  listInsideMain: boolean;
  listHidden: boolean;
  childTags: string[];
  childIds: (string | null)[];
  items: StoryItemStructure[];
  listAfterPremise: boolean;
  between: { texts: string[]; elements: string[] };
  duplicateIds: string[];
  headingLevels: number[];
}

// Estructura de la lista de relatos: la lista es el padre del <li> del primer relato; cada hijo se
// describe con su número, su titular, su sinopsis, su imagen y lo que tenga de más.
const storiesStructureOf = (page: Page, book: Book): Promise<StoriesStructure | null> => {
  const ofBook = storiesOfBook(book, stories);
  return page.evaluate(
    ({ ids, numbers, synopses, premiseAlt, premiseHeading }) => {
      const main = document.querySelector('main');
      const first = document.getElementById(ids[0] ?? '');
      const list = first?.parentElement;
      if (!main || !first || !list) return null;
      const norm = (value: string | null | undefined) => (value ?? '').replace(/\s+/g, ' ').trim();
      const follows = (a: Node, b: Node) =>
        !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) &&
        !a.contains(b) &&
        !b.contains(a);
      const innermostWithText = (root: Element, wanted: string) => {
        const matches = [root, ...root.querySelectorAll('*')].filter(
          (element) => norm(element.textContent) === wanted,
        );
        return (
          matches.find(
            (element) => !matches.some((other) => other !== element && element.contains(other)),
          ) ?? null
        );
      };
      const isHidden = (element: Element) =>
        element.hasAttribute('hidden') || getComputedStyle(element).display === 'none';
      const items = [...list.children].map((item, index) => {
        const headings = [...item.querySelectorAll('h1, h2, h3, h4, h5, h6')];
        const heading = headings[0] ?? null;
        const numberElement = innermostWithText(item, numbers[index] ?? '');
        const synopsisElement = innermostWithText(item, synopses[index] ?? '');
        const decorativeAncestor = numberElement?.closest('[aria-hidden="true"]') ?? null;
        // La imagen entra en el orden: el HTML de las filas pares es el mismo que el de las impares
        // (la alternancia es solo de CSS, con nth-child(even)) y se lee imagen, número, titular y
        // sinopsis, como en el mockup.
        const named: [string, Element | null][] = [
          ['image', item.querySelector('img')],
          ['number', numberElement],
          ['heading', heading],
          ['synopsis', synopsisElement],
        ];
        return {
          tag: item.tagName,
          id: item.getAttribute('id'),
          hidden: isHidden(item),
          text: norm((item as HTMLElement).innerText),
          headings: headings.map((element) => ({
            tag: element.tagName,
            text: norm(element.textContent),
          })),
          number: numberElement
            ? {
                tag: numberElement.tagName,
                decorative:
                  !!decorativeAncestor &&
                  item.contains(decorativeAncestor) &&
                  decorativeAncestor !== item &&
                  !(heading && decorativeAncestor.contains(heading)),
                insideHeading: !!numberElement.closest('h1, h2, h3, h4, h5, h6'),
              }
            : null,
          synopsis: synopsisElement
            ? {
                tag: synopsisElement.tagName,
                insideHeading: !!synopsisElement.closest('h1, h2, h3, h4, h5, h6'),
                ems: [...synopsisElement.querySelectorAll('em')].map((em) => norm(em.textContent)),
                rawText: synopsisElement.textContent ?? '',
              }
            : null,
          order: named
            .filter((entry): entry is [string, Element] => entry[1] !== null)
            .sort(([, a], [, b]) => (a === b ? 0 : follows(a, b) ? -1 : 1))
            .map(([name]) => name),
          images: [...item.querySelectorAll('img')].map((img) => ({
            alt: img.getAttribute('alt'),
            parent: img.parentElement?.tagName ?? '',
          })),
          pictures: item.querySelectorAll('picture').length,
          interactive: item.querySelectorAll('a, button, input, select, textarea').length,
        };
      });
      // Bloque de la premisa: antecesor común más cercano de su imagen y de su titular.
      const premiseImage = [...main.querySelectorAll('img')].find(
        (img) => img.getAttribute('alt') === premiseAlt,
      );
      const premiseH2 = [...main.querySelectorAll('h2')].find(
        (element) => norm(element.textContent) === premiseHeading,
      );
      let premise: Element | null = premiseImage?.parentElement ?? null;
      while (premise && premiseH2 && !premise.contains(premiseH2)) premise = premise.parentElement;
      const premiseBlock = premise && premiseH2 ? premise : null;
      const between = (node: Node) =>
        !!premiseBlock && follows(premiseBlock, node) && follows(node, list);
      const texts: string[] = [];
      const walker = document.createTreeWalker(main, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode())
        if (
          /\S/.test(node.textContent ?? '') &&
          !node.parentElement?.closest('script, style, template, noscript') &&
          between(node)
        )
          texts.push(norm(node.textContent));
      const pageIds = [...document.querySelectorAll('[id]')].map((element) => element.id);
      return {
        listTag: list.tagName,
        listInsideMain: main.contains(list) && main !== list,
        listHidden: isHidden(list),
        childTags: [...list.children].map((child) => child.tagName),
        childIds: [...list.children].map((child) => child.getAttribute('id')),
        items,
        listAfterPremise: !!premiseBlock && follows(premiseBlock, list),
        between: {
          texts,
          elements: [
            ...main.querySelectorAll(
              'a, button, img, picture, svg, figure, ol, ul, dl, input, select, textarea',
            ),
          ]
            .filter(between)
            .map((element) => element.outerHTML.slice(0, 80)),
        },
        duplicateIds: [...new Set(pageIds.filter((id, index) => pageIds.indexOf(id) !== index))],
        headingLevels: [...main.querySelectorAll('h1, h2, h3, h4, h5, h6')].map((element) =>
          Number(element.tagName.slice(1)),
        ),
      };
    },
    {
      ids: ofBook.map(({ id }) => id),
      numbers: ofBook.map(storyNumberOf),
      synopses: ofBook.map(storySynopsisOf),
      premiseAlt: book.data.premise.alt,
      premiseHeading: normalizeSpace(plainOf(book.data.premise.heading)),
    },
  );
};

interface Line {
  width: string;
  style: string;
  color: string;
  y: number;
}

interface StoryRow {
  id: string;
  item: Box;
  imageColumn: Box | null;
  copyColumn: Box | null;
  image: Box | null;
  number: Box | null;
  heading: Box | null;
  synopsis: Box | null;
  topLine: Line | null;
  bottomLine: Line | null;
  frame: { widths: string[]; color: string; background: string; shadow: string } | null;
  // list-style-type del <li>: el número es el decorativo, sin el marcador «1.» del navegador.
  listStyle: string;
}

// Cajas de cada fila: el bloque es el antecesor común más cercano (dentro del <li>, o el propio
// <li>) de la imagen y del titular; sus columnas, los hijos del bloque que contienen cada uno. Las
// líneas separadoras se buscan en el <li> y en los elementos entre él y el bloque.
const storyRowsOf = (page: Page, book: Book): Promise<StoryRow[] | null> => {
  const ofBook = storiesOfBook(book, stories);
  return page.evaluate(
    ({ ids, numbers, synopses }) => {
      const norm = (value: string | null | undefined) => (value ?? '').replace(/\s+/g, ' ').trim();
      const boxOf = (element: Element | null) => {
        if (!element) return null;
        const rect = element.getBoundingClientRect();
        return { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
      };
      const innermostWithText = (root: Element, wanted: string) => {
        const matches = [...root.querySelectorAll('*')].filter(
          (element) => norm(element.textContent) === wanted,
        );
        return (
          matches.find(
            (element) => !matches.some((other) => other !== element && element.contains(other)),
          ) ?? null
        );
      };
      const rows = [];
      for (const [index, id] of ids.entries()) {
        const item = document.getElementById(id);
        const image = item?.querySelector('img');
        const heading = item?.querySelector('h2');
        if (!item || !image || !heading) return null;
        let block: Element | null = image.parentElement;
        while (block && !block.contains(heading)) block = block.parentElement;
        if (!block || !item.contains(block)) return null;
        const blockElement = block;
        const childContaining = (target: Element) =>
          [...blockElement.children].find((child) => child.contains(target)) ?? null;
        const chain: Element[] = [];
        for (let node: Element | null = blockElement; node; node = node.parentElement) {
          chain.unshift(node);
          if (node === item) break;
        }
        const lineOf = (side: 'Top' | 'Bottom') => {
          for (const element of chain) {
            const style = getComputedStyle(element);
            const width = style.getPropertyValue(`border-${side.toLowerCase()}-width`);
            const lineStyle = style.getPropertyValue(`border-${side.toLowerCase()}-style`);
            if (lineStyle !== 'none' && Number.parseFloat(width) > 0) {
              const rect = element.getBoundingClientRect();
              return {
                width,
                style: lineStyle,
                color: style.getPropertyValue(`border-${side.toLowerCase()}-color`),
                y: side === 'Top' ? rect.top : rect.bottom,
              };
            }
          }
          return null;
        };
        let frame = null;
        for (
          let node: Element | null = image.parentElement;
          node && node !== blockElement;
          node = node.parentElement
        ) {
          const style = getComputedStyle(node);
          const sides = ['top', 'right', 'bottom', 'left'];
          if (
            sides.every(
              (side) =>
                style.getPropertyValue(`border-${side}-style`) === 'solid' &&
                Number.parseFloat(style.getPropertyValue(`border-${side}-width`)) > 0,
            )
          ) {
            frame = {
              widths: sides.map((side) => style.getPropertyValue(`border-${side}-width`)),
              color: style.borderTopColor,
              background: style.backgroundColor,
              shadow: style.boxShadow,
            };
            break;
          }
        }
        rows.push({
          id,
          item: boxOf(item) as { x: number; y: number; width: number; height: number },
          imageColumn: boxOf(childContaining(image)),
          copyColumn: boxOf(childContaining(heading)),
          image: boxOf(image),
          number: boxOf(innermostWithText(item, numbers[index] ?? '')),
          heading: boxOf(heading),
          synopsis: boxOf(innermostWithText(item, synopses[index] ?? '')),
          topLine: lineOf('Top'),
          bottomLine: lineOf('Bottom'),
          frame,
          listStyle: getComputedStyle(item).listStyleType,
        });
      }
      return rows;
    },
    {
      ids: ofBook.map(({ id }) => id),
      numbers: ofBook.map(storyNumberOf),
      synopses: ofBook.map(storySynopsisOf),
    },
  );
};

// box-shadow calculado de .story-visual: «rgba(8, 5, 6, 0.41) 0px 17.6px 44.8px 0px», una sola
// sombra hacia abajo (1.1rem) con 2.8rem de desenfoque en #08050669.
// Las capas transparentes (las de ring de Tailwind) no se ven y se descartan.
const expectStoryShadow = (shadow: string, label: string) => {
  const layers = shadow
    .split(/,(?![^(]*\))/)
    .map((layer) => layer.trim())
    .filter((layer) => !/^rgba\(\s*\d+,\s*\d+,\s*\d+,\s*0\s*\)/.test(layer));
  expect(layers, `${label}: ${shadow}`).toHaveLength(1);
  const match = (layers[0] ?? '').match(
    /^rgba?\(\s*(\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)\s+(-?[\d.]+)px\s+(-?[\d.]+)px\s+(-?[\d.]+)px(?:\s+(-?[\d.]+)px)?$/,
  );
  expect(match, `${label}: ${shadow}`).not.toBeNull();
  if (!match) return;
  const [, r, g, b, a, x, y, blur, spread] = match;
  expect([Number(r), Number(g), Number(b)], label).toEqual([8, 5, 6]);
  expect(Math.abs(Number(a ?? 1) - 0x69 / 255), label).toBeLessThanOrEqual(0.01);
  expect(Number(x), label).toBe(0);
  expect(Math.abs(Number(y) - 1.1 * 16), label).toBeLessThanOrEqual(0.1);
  expect(Math.abs(Number(blur) - 2.8 * 16), label).toBeLessThanOrEqual(0.1);
  expect(Number(spread ?? 0), label).toBe(0);
};

// Maqueta de los relatos desde 42rem (.story-list y .story-entry del mockup): la lista de 62rem
// centrada en el contenido de 69rem; cada fila, imagen cuadrada y texto en .82fr/1fr (texto e
// imagen en 1fr/.82fr en las pares), centrados en vertical, con su relleno vertical y una línea
// arriba; la última, también abajo.
const expectStoryRows = async (page: Page, book: Book) => {
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  const viewport = page.viewportSize();
  if (!viewport) throw new Error('Sin viewport');
  expect(isMobileWidth(viewport.width), 'esta maqueta es la de 42rem en adelante').toBe(false);
  const clientWidth = await page.evaluate(() => document.documentElement.clientWidth);
  const rows = await storyRowsOf(page, book);
  expect(rows, 'faltan relatos, sus imágenes o sus titulares').not.toBeNull();
  if (!rows) return;
  expect(rows).toHaveLength(storiesOfBook(book, stories).length);
  const contentWidth = Math.min(storyShellMaxWidth, clientWidth - 2 * gutterOf(viewport.width));
  const listWidth = Math.min(storyListMaxWidth, contentWidth);
  const gap = storyGap(viewport.width);
  const padding = storyPadding(viewport.width);
  const columns = listWidth - gap;
  for (const [index, row] of rows.entries()) {
    const label = `${row.id} (fila ${index + 1}) a ${viewport.width} px`;
    const { item, imageColumn, copyColumn, image } = row;
    if (!imageColumn || !copyColumn || !image) throw new Error(`${label}: faltan sus columnas`);
    expect(imageColumn, `${label}: imagen y texto van en la misma columna`).not.toEqual(copyColumn);
    // La fila ocupa la lista: 62rem como máximo y centrada en la página.
    expect(Math.abs(item.width - listWidth), `${label}: ancho de la fila`).toBeLessThanOrEqual(1.5);
    expect(
      Math.abs(item.x + item.width / 2 - clientWidth / 2),
      `${label}: la fila no está centrada`,
    ).toBeLessThanOrEqual(1);
    // Columnas .82fr (imagen) y 1fr (texto) con el hueco del mockup.
    expect(
      Math.abs(imageColumn.width - columns * storyImageShare),
      `${label}: ancho de la columna de la imagen`,
    ).toBeLessThanOrEqual(1.5);
    expect(
      Math.abs(copyColumn.width - columns * storyCopyShare),
      `${label}: ancho de la columna del texto`,
    ).toBeLessThanOrEqual(1.5);
    const rightOf = (box: Box) => box.x + box.width;
    if (index % 2 === 0) {
      // Impares (01, 03…): la imagen a la izquierda y el texto a su derecha.
      expect(
        Math.abs(imageColumn.x - item.x),
        `${label}: imagen a la izquierda`,
      ).toBeLessThanOrEqual(1);
      expect(
        Math.abs(copyColumn.x - rightOf(imageColumn) - gap),
        `${label}: texto a la derecha de la imagen`,
      ).toBeLessThanOrEqual(1.5);
    } else {
      // Pares (02, 04…): el texto a la izquierda y la imagen a la derecha.
      expect(Math.abs(copyColumn.x - item.x), `${label}: texto a la izquierda`).toBeLessThanOrEqual(
        1,
      );
      expect(
        Math.abs(imageColumn.x - rightOf(copyColumn) - gap),
        `${label}: imagen a la derecha del texto`,
      ).toBeLessThanOrEqual(1.5);
      expect(
        Math.abs(rightOf(imageColumn) - rightOf(item)),
        `${label}: la imagen llega al borde derecho`,
      ).toBeLessThanOrEqual(1);
    }
    // Imagen y texto centrados en vertical.
    const middle = (box: Box) => box.y + box.height / 2;
    expect(
      Math.abs(middle(imageColumn) - middle(copyColumn)),
      `${label}: imagen y texto no están centrados en vertical`,
    ).toBeLessThanOrEqual(1.5);
    // Imagen cuadrada que llena su columna (salvo el borde de 1 px).
    expect(
      Math.abs(image.width - image.height),
      `${label}: la imagen no es cuadrada`,
    ).toBeLessThanOrEqual(1);
    expect(
      Math.abs(image.width - imageColumn.width),
      `${label}: la imagen no llena su columna`,
    ).toBeLessThanOrEqual(2.5);
    expect(image.x).toBeGreaterThanOrEqual(0);
    expect(rightOf(image)).toBeLessThanOrEqual(clientWidth);
    // Marco de .story-visual: borde de 1 px en #d3948738 y fondo #1e1316.
    expect(row.frame, `${label}: la imagen no tiene el borde de .story-visual`).not.toBeNull();
    expect(row.frame?.widths).toEqual(['1px', '1px', '1px', '1px']);
    expectColor(row.frame?.color ?? '', storyColors.frame, `${label}: borde de la imagen`);
    expectColor(
      row.frame?.background ?? '',
      storyColors.frameBackground,
      `${label}: fondo del marco`,
    );
    // Sombra de .story-visual: 0 1.1rem 2.8rem #08050669.
    expectStoryShadow(row.frame?.shadow ?? 'none', `${label}: sombra del marco`);
    // Sin el marcador del navegador («1.», «2.»…): el número es el de .story-number.
    expect(row.listStyle, `${label}: el <li> muestra el marcador de la lista`).toBe('none');
    // Línea separadora de 1 px arriba de cada fila; abajo, solo en la última.
    const isLast = index === rows.length - 1;
    expect(row.topLine, `${label}: sin línea arriba`).not.toBeNull();
    expect(row.topLine?.width).toBe('1px');
    expect(row.topLine?.style).toBe('solid');
    expectColor(row.topLine?.color ?? '', colors.line, `${label}: línea de arriba`);
    expect(Math.abs((row.topLine?.y ?? Number.NaN) - item.y)).toBeLessThanOrEqual(0.5);
    if (isLast) {
      expect(row.bottomLine, `${label}: la última fila no tiene línea abajo`).not.toBeNull();
      expect(row.bottomLine?.width).toBe('1px');
      expect(row.bottomLine?.style).toBe('solid');
      expectColor(row.bottomLine?.color ?? '', colors.line, `${label}: línea de abajo`);
      expect(
        Math.abs((row.bottomLine?.y ?? Number.NaN) - (item.y + item.height)),
      ).toBeLessThanOrEqual(0.5);
    } else expect(row.bottomLine, `${label}: línea doble entre filas`).toBeNull();
    // Relleno vertical (padding-block de .story-entry) por encima y por debajo de la columna más alta.
    const top = Math.min(imageColumn.y, copyColumn.y) - (item.y + 1);
    const bottom =
      item.y +
      item.height -
      (isLast ? 1 : 0) -
      Math.max(imageColumn.y + imageColumn.height, copyColumn.y + copyColumn.height);
    expect(Math.abs(top - padding), `${label}: relleno de arriba ${top}`).toBeLessThanOrEqual(1.5);
    expect(Math.abs(bottom - padding), `${label}: relleno de abajo ${bottom}`).toBeLessThanOrEqual(
      1.5,
    );
    // Las filas van seguidas, sin margen entre ellas.
    const next = rows[index + 1];
    if (next)
      expect(
        Math.abs(next.item.y - (item.y + item.height)),
        `${label}: hueco hasta la fila siguiente`,
      ).toBeLessThanOrEqual(1);
  }
  // Ninguna fila empuja la página hacia los lados.
  const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(scrollWidth, `desplazamiento horizontal a ${viewport.width} px`).toBeLessThanOrEqual(
    clientWidth,
  );
};

// Las imágenes de una fila impar y de una par (sus columnas miden lo mismo) se cargan del srcset
// AVIF y el sizes resuelto en esta ventana queda entre el ancho pintado y 1.4 veces ese ancho.
const loadsStoryImagesWithFittingSizes = async (page: Page, url: string, book: Book) => {
  await openStories(page, url, book);
  for (const story of storiesOfBook(book, stories).slice(0, 2)) {
    const image = storyImageOf(page, story);
    await image.scrollIntoViewIfNeeded();
    await expect
      .poll(() =>
        image.evaluate(
          (img) => (img as HTMLImageElement).complete && (img as HTMLImageElement).naturalWidth,
        ),
      )
      .toBeGreaterThan(0);
    const loaded = await image.evaluate((img) => {
      const element = img as HTMLImageElement;
      return {
        naturalWidth: element.naturalWidth,
        currentSrc: element.currentSrc,
        renderedWidth: element.getBoundingClientRect().width,
        loading: element.getAttribute('loading'),
      };
    });
    expect(loaded.naturalWidth).toBeLessThanOrEqual(imageFileSize(storyImageFileOf(story)).width);
    const markup = await pictureMarkupOf(image);
    const avif = markup.sources.find(({ type }) => type === 'image/avif');
    expect(avif, `${story.id}: no hay fuente AVIF`).toBeDefined();
    const avifUrls = parseSrcset(avif?.srcset ?? '').map(
      ({ url: candidate }) => new URL(candidate, page.url()).href,
    );
    expect(avifUrls, story.id).toContain(loaded.currentSrc);
    const resolved = await resolveSizes(page, avif?.sizes ?? '');
    if (resolved === 'auto') expect(loaded.loading).toBe('lazy');
    else {
      expect(resolved, story.id).toBeGreaterThanOrEqual(loaded.renderedWidth - 1);
      expect(resolved, story.id).toBeLessThanOrEqual(
        Math.max(loaded.renderedWidth * 1.4, loaded.renderedWidth + 48),
      );
    }
  }
};

test.describe('stories collection used by these tests', () => {
  test('has 10 stories of Susurros from «La foto» and 7 of Lamentos up to «La mujer», with square originals', () => {
    expect(stories).toHaveLength(17);
    const [susurros, lamentos] = books;
    if (!susurros || !lamentos) throw new Error('Faltan libros');
    const ofSusurros = storiesOfBook(susurros, stories);
    const ofLamentos = storiesOfBook(lamentos, stories);
    expect(ofSusurros.map(({ id }) => id)).toEqual([
      'la-foto',
      'el-restaurante',
      'el-amor',
      'hasta-que-la-muerte-nos-reclame',
      'el-cafe',
      'la-hora-de-comer',
      'la-habitacion-301',
      'el-tren',
      'el-viaje',
      'la-companera-de-piso',
    ]);
    expect(ofLamentos.map(({ id }) => id)).toEqual([
      'la-hermana',
      'el-peso-de-la-culpa',
      'la-ultima-pasajera',
      'el-precio-del-exito',
      'carne-para-el-diablo',
      'el-manuscrito-perfecto',
      'la-mujer',
    ]);
    expect(ofSusurros[0]?.data.title).toBe('La foto');
    // El orden de `order` no es el alfabético de los archivos: una lista sin ordenar se nota.
    expect(ofSusurros.map(({ id }) => id)).not.toEqual(ofSusurros.map(({ id }) => id).sort());
    expect(ofSusurros.map(storyNumberOf)).toEqual([
      '01',
      '02',
      '03',
      '04',
      '05',
      '06',
      '07',
      '08',
      '09',
      '10',
    ]);
    expect(ofLamentos.map(storyNumberOf)).toEqual(['01', '02', '03', '04', '05', '06', '07']);
    // Solo «La mujer» marca cursiva en la sinopsis.
    expect(
      stories.filter((story) => story.data.synopsis.includes('*')).map(({ id }) => id),
    ).toEqual(['la-mujer']);
    expect(markedItalicsOf(ofLamentos.at(-1)?.data.synopsis ?? '')).toEqual(['Susurros de terror']);
    for (const story of stories) {
      const size = imageFileSize(storyImageFileOf(story));
      expect(size.width, story.id).toBe(size.height);
    }
    for (const story of ofLamentos) expect(imageFileSize(storyImageFileOf(story)).width).toBe(600);
  });
});

for (const book of books) {
  const url = bookPath(book);
  const ofBook = storiesOfBook(book, stories);
  const ids = ofBook.map(({ id }) => id);
  const others = books.filter((other) => other.id !== book.id);
  const otherStories = others.flatMap((other) => storiesOfBook(other, stories));
  const [first] = ofBook;
  const last = ofBook.at(-1);
  if (!first || !last) throw new Error(`${book.id} no tiene relatos`);

  test.describe(`stories on ${url}`, () => {
    test(`lists its ${ofBook.length} stories in an <ol>, in the order of \`order\`, each <li> with the id of its entry`, async ({
      page,
    }) => {
      await openStories(page, url, book);
      const structure = await storiesStructureOf(page, book);
      expect(structure, 'no está la lista de relatos').not.toBeNull();
      expect(structure?.listTag).toBe('OL');
      expect(structure?.listInsideMain).toBe(true);
      expect(structure?.listHidden).toBe(false);
      // Un <li> por relato, ni uno más, con el id de su entrada y en el orden de `order`.
      expect(structure?.childTags).toEqual(ofBook.map(() => 'LI'));
      expect(structure?.childIds).toEqual(ids);
      expect(structure?.items.map(({ hidden }) => hidden)).toEqual(ofBook.map(() => false));
      // Lo es también para el árbol de accesibilidad: una lista con N elementos.
      const list = mainOf(page)
        .getByRole('list')
        // `has` se busca dentro de cada lista: el <li> sin anclarlo a main.
        .filter({ has: page.locator(`li[id="${first.id}"]`) });
      await expect(list).toHaveCount(1);
      await expect(list.getByRole('listitem')).toHaveCount(ofBook.length);
      // Ningún relato de otro libro, ni por su id ni por su título.
      for (const other of otherStories) {
        await expect(page.locator(`[id="${other.id}"]`)).toHaveCount(0);
        await expect(
          mainOf(page).getByRole('heading', { name: storyTitleOf(other), exact: true }),
        ).toHaveCount(0);
      }
    });

    test('shows the two-digit number, the h2 title and the synopsis of each story, and nothing else', async ({
      page,
    }) => {
      await openStories(page, url, book);
      const structure = await storiesStructureOf(page, book);
      expect(structure).not.toBeNull();
      expect(structure?.items).toHaveLength(ofBook.length);
      for (const [index, story] of ofBook.entries()) {
        const item = structure?.items[index];
        const label = `${story.id} (${storyNumberOf(story)})`;
        // Exactamente el número, el título y la sinopsis de la colección, en ese orden.
        expect(item?.text, label).toBe(
          `${storyNumberOf(story)} ${storyTitleOf(story)} ${storySynopsisOf(story)}`,
        );
        // Mismo orden en todas las filas: la alternancia no invierte el HTML de las pares.
        expect(item?.order, label).toEqual(['image', 'number', 'heading', 'synopsis']);
        // Un solo titular, h2, con el título (frontend.md, «Titulares sin saltos»).
        expect(item?.headings, label).toEqual([{ tag: 'H2', text: storyTitleOf(story) }]);
        await expect(storyHeadingOf(page, story), label).toHaveCount(1);
        // El número es decorativo: fuera del titular y oculto a los lectores de pantalla.
        expect(item?.number, `${label}: sin número`).not.toBeNull();
        expect(item?.number?.tag, label).not.toMatch(/^H[1-6]$/);
        expect(item?.number?.insideHeading, label).toBe(false);
        expect(item?.number?.decorative, `${label}: el número no lleva aria-hidden`).toBe(true);
        // La sinopsis, en su párrafo, con la cursiva de sus asteriscos en <em> y sin asteriscos.
        expect(item?.synopsis, `${label}: sin sinopsis`).not.toBeNull();
        expect(item?.synopsis?.tag, label).toBe('P');
        expect(item?.synopsis?.insideHeading, label).toBe(false);
        expect(item?.synopsis?.ems, label).toEqual(markedItalicsOf(story.data.synopsis));
        expect(item?.synopsis?.rawText, label).not.toContain('*');
        // Una imagen, en un <picture>, con el alt de la colección; sin enlaces ni botones.
        expect(item?.images, label).toEqual([{ alt: story.data.alt, parent: 'PICTURE' }]);
        expect(item?.pictures, label).toBe(1);
        expect(item?.interactive, label).toBe(0);
      }
      // Ningún asterisco sin convertir en toda la lista.
      const html = await mainOf(page).innerHTML();
      expect(textNodesOf(html).filter((text) => text.includes('*'))).toEqual([]);
    });

    test('comes right after the premise, with no links, images or texts outside ui.json in between', async ({
      page,
    }) => {
      await openStories(page, url, book);
      const structure = await storiesStructureOf(page, book);
      expect(structure?.listAfterPremise, 'la lista no va detrás de la premisa').toBe(true);
      expect(structure?.between.elements).toEqual([]);
      // Si hay un titular de sección, su texto sale de ui.json (frontend.md, ADR-017).
      const uiTexts = stringsOf(ui).map(normalizeSpace);
      expect(structure?.between.texts.filter((text) => !uiTexts.includes(text))).toEqual([]);
    });

    test('keeps the heading levels without skips: one h1 and every story title as h2', async ({
      page,
    }) => {
      await openStories(page, url, book);
      const structure = await storiesStructureOf(page, book);
      const levels = structure?.headingLevels ?? [];
      expect(levels[0]).toBe(1);
      expect(levels.filter((level) => level === 1)).toHaveLength(1);
      const skips = levels
        .map((level, index) => [levels[index - 1] ?? 0, level] as const)
        .filter(([previous, level]) => level > previous + 1);
      expect(skips).toEqual([]);
      await expect(mainOf(page).locator('ol > li h2')).toHaveCount(ofBook.length);
    });

    test('gives every element a unique id and each story id to its <li> only', async ({ page }) => {
      await openStories(page, url, book);
      const structure = await storiesStructureOf(page, book);
      expect(structure?.duplicateIds).toEqual([]);
      for (const story of ofBook) {
        await expect(page.locator(`[id="${story.id}"]`), story.id).toHaveCount(1);
        await expect(storyItemOf(page, story), story.id).toHaveCount(1);
      }
    });

    test('shows the image, the title and the synopsis of every story, fully opaque', async ({
      page,
    }) => {
      await openStories(page, url, book);
      for (const story of ofBook)
        for (const target of [
          storyImageOf(page, story),
          storyHeadingOf(page, story),
          storySynopsisLocatorOf(page, story),
        ]) {
          await target.scrollIntoViewIfNeeded();
          await expect(target, story.id).toBeVisible();
          await expect.poll(() => effectiveOpacity(target), { message: story.id }).toBe(1);
        }
    });

    test('serves each image in a <picture> with AVIF and WebP in several widths and an <img> with alt, width and height', async ({
      page,
    }) => {
      await openStories(page, url, book);
      for (const story of ofBook) {
        const original = imageFileSize(storyImageFileOf(story));
        const label = `${story.id} (${original.width}×${original.height})`;
        const image = storyImageOf(page, story);
        await expect(image, `${label}: sin la imagen con su alt`).toHaveCount(1);
        const markup = await pictureMarkupOf(image);
        expect(markup.parent, label).toBe('PICTURE');
        expect(
          markup.sources.map(({ type }) => type),
          label,
        ).toEqual(['image/avif', 'image/webp']);
        const widthSets: number[][] = [];
        for (const source of markup.sources) {
          expect(source.media, label).toBeNull();
          expect(
            (source.sizes ?? '').trim().length,
            `${label}: ${source.type} sin sizes`,
          ).toBeGreaterThan(0);
          const candidates = parseSrcset(source.srcset ?? '');
          const widths = candidates.map(({ descriptor }) => widthOf(descriptor));
          expect(widths.every(Number.isInteger), `${label}: ${source.srcset}`).toBe(true);
          expect(new Set(widths).size, label).toBe(widths.length);
          // Varios anchos, también en las de 600 px de Lamentos, y ninguno mayor que el original.
          expect(widths.length, label).toBeGreaterThanOrEqual(2);
          expect(Math.max(...widths), label).toBeLessThanOrEqual(original.width);
          for (const { url: candidate } of candidates)
            expect(typeOfUrl(candidate), label).toBe(source.type);
          widthSets.push([...widths].sort((a, b) => a - b));
        }
        expect(widthSets[0], label).toEqual(widthSets[1]);
        expect(markup.img.alt, label).toBe(story.data.alt);
        expect(markup.img.width, label).toMatch(/^\d+$/);
        expect(markup.img.height, label).toMatch(/^\d+$/);
        const width = Number(markup.img.width);
        const height = Number(markup.img.height);
        expect(width, label).toBeGreaterThan(0);
        expect(width, label).toBeLessThanOrEqual(original.width);
        expect(
          Math.abs(height - (width * original.height) / original.width),
          label,
        ).toBeLessThanOrEqual(1);
        expect(typeOfUrl(markup.img.src ?? ''), label).toMatch(/^image\/(avif|webp)$/);
        for (const candidate of pictureUrlsOf(markup).urls)
          expect(typeOfUrl(candidate), label).toMatch(/^image\/(avif|webp)$/);
      }
    });

    test('every story image URL responds 200 with a real AVIF or WebP no wider than its original', async ({
      page,
      request,
    }) => {
      await openStories(page, url, book);
      for (const story of ofBook) {
        const original = imageFileSize(storyImageFileOf(story));
        const markup = await pictureMarkupOf(storyImageOf(page, story));
        const { candidates, urls } = pictureUrlsOf(markup);
        expect(urls.length, story.id).toBeGreaterThanOrEqual(4);
        const sizes = new Map<string, number>();
        for (const candidate of urls) {
          const response = await request.get(candidate);
          expect(response.status(), candidate).toBe(200);
          const type = (response.headers()['content-type'] ?? '').split(';')[0];
          expect(type, candidate).toBe(typeOfUrl(candidate));
          const size = imageSizeOf(await response.body());
          expect(size, `${candidate} no es un AVIF ni un WebP`).not.toBeNull();
          if (!size) continue;
          expect(`image/${size.format}`, candidate).toBe(typeOfUrl(candidate));
          expect(size.width, candidate).toBeLessThanOrEqual(original.width);
          expect(
            Math.abs(size.height - (size.width * original.height) / original.width),
            candidate,
          ).toBeLessThanOrEqual(1);
          sizes.set(candidate, size.width);
        }
        for (const { url: candidate, descriptor } of candidates)
          expect(sizes.get(candidate), `${candidate} ${descriptor}`).toBe(widthOf(descriptor));
      }
    });

    test('at 1440 px lays out each story as a row of square image and text that alternate sides', async ({
      page,
    }) => {
      await page.setViewportSize({ width: 1440, height: 900 });
      await openStories(page, url, book);
      await expectStoryRows(page, book);
    });

    // Desde 42rem, también en tableta, las filas alternan; por debajo llega el carrusel (tarea 8).
    for (const width of [700, 820, 1024]) {
      test(`keeps the alternating rows at ${width} px`, async ({ page }) => {
        await page.setViewportSize({ width, height: 900 });
        await openStories(page, url, book);
        await expectStoryRows(page, book);
      });
    }

    // A 390 px la maqueta es la del carrusel (tarea 8), pero la página ya no se desplaza de lado.
    test('does not scroll the page sideways at 390 px', async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 844 });
      await openStories(page, url, book);
      await page.evaluate(() => document.fonts.ready.then(() => undefined));
      const { scrollWidth, clientWidth } = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        clientWidth: document.documentElement.clientWidth,
      }));
      expect(scrollWidth).toBeLessThanOrEqual(clientWidth);
    });

    for (const width of [1440, 820]) {
      test(`styles number, title and synopsis like .story-copy of the mockup at ${width} px`, async ({
        page,
      }) => {
        await page.setViewportSize({ width, height: 900 });
        await openStories(page, url, book);
        await page.evaluate(() => document.fonts.ready.then(() => undefined));
        const rows = await storyRowsOf(page, book);
        expect(rows).not.toBeNull();
        for (const [index, story] of ofBook.slice(0, 2).entries()) {
          const label = `${story.id} a ${width} px`;
          // Número (.story-number): Instrument Serif 400 en rosa, clamp(1.35rem, 2vw, 1.85rem)/1,
          // cifras de ancho fijo y una línea de 1.8rem × 1 px detrás, al 55 %.
          const number = storyItemOf(page, story).getByText(storyNumberOf(story), { exact: true });
          await expect(number, `${label}: sin número`).toHaveCount(1);
          const numberStyle = await stylesOf(number, [
            'color',
            'font-family',
            'font-weight',
            'font-size',
            'line-height',
            'font-variant-numeric',
            'display',
          ]);
          expectColor(numberStyle.color ?? '', colors.rose, `${label}: número`);
          expect(numberStyle['font-family'], label).toMatch(/^"?Instrument Serif"?/);
          expect(numberStyle['font-weight'], label).toBe('400');
          expectPx(
            numberStyle['font-size'] ?? '',
            storyNumberSize(width),
            `${label}: tamaño del número`,
            0.1,
          );
          expectPx(
            numberStyle['line-height'] ?? '',
            storyNumberSize(width),
            `${label}: interlineado del número`,
            0.5,
          );
          expect(numberStyle['font-variant-numeric'], label).toContain('tabular-nums');
          expect(numberStyle['font-variant-numeric'], label).toContain('lining-nums');
          expect(numberStyle.display, label).toBe('flex');
          const after = await stylesOf(
            number,
            ['content', 'display', 'width', 'height', 'background-color', 'opacity'],
            '::after',
          );
          expect(after.content, `${label}: el número no tiene la línea ::after`).not.toMatch(
            /^(none|normal)$/,
          );
          expect(after.display, label).not.toBe('none');
          expectPx(after.width ?? '', 1.8 * 16, `${label}: ancho de la línea del número`, 0.1);
          expectPx(after.height ?? '', 1, `${label}: alto de la línea del número`);
          expectColor(after['background-color'] ?? '', colors.rose, `${label}: línea del número`);
          expect(Math.abs(Number(after.opacity) - 0.55), label).toBeLessThanOrEqual(0.005);

          // Titular (.story-entry h4): Instrument Serif 400, paper, clamp(2.45rem, 4.35vw, 4.15rem)/.98
          // y tracking -.018em.
          const headingStyle = await stylesOf(storyHeadingOf(page, story), [
            'font-family',
            'font-weight',
            'font-style',
            'font-size',
            'line-height',
            'letter-spacing',
            'color',
          ]);
          const size = storyHeadingSize(width);
          expect(headingStyle['font-family'], label).toMatch(/^"?Instrument Serif"?/);
          expect(headingStyle['font-weight'], label).toBe('400');
          expect(headingStyle['font-style'], label).toBe('normal');
          expectPx(headingStyle['font-size'] ?? '', size, `${label}: tamaño del titular`, 0.1);
          expectPx(
            headingStyle['line-height'] ?? '',
            size * 0.98,
            `${label}: interlineado del titular`,
            0.5,
          );
          expectPx(
            headingStyle['letter-spacing'] ?? '',
            -0.018 * size,
            `${label}: tracking del titular`,
            0.1,
          );
          expectColor(headingStyle.color ?? '', colors.paper, `${label}: titular`);

          // Sinopsis: DM Sans en muted, sin cursiva, de 28rem como máximo.
          const synopsis = storySynopsisLocatorOf(page, story);
          const synopsisStyle = await stylesOf(synopsis, ['color', 'font-style', 'font-family']);
          expectColor(synopsisStyle.color ?? '', colors.muted, `${label}: sinopsis`);
          expect(synopsisStyle['font-style'], label).toBe('normal');
          expect(synopsisStyle['font-family'], label).toMatch(/^"?DM Sans"?/);

          // Separaciones: .8rem bajo el número y bajo el titular; la sinopsis, 28rem como máximo.
          const row = rows?.[index];
          if (!row?.number || !row.heading || !row.synopsis)
            throw new Error(`${label}: faltan cajas`);
          expect(
            Math.abs(row.heading.y - (row.number.y + row.number.height) - 0.8 * 16),
            `${label}: separación entre número y titular`,
          ).toBeLessThanOrEqual(1);
          expect(
            Math.abs(row.synopsis.y - (row.heading.y + row.heading.height) - 0.8 * 16),
            `${label}: separación entre titular y sinopsis`,
          ).toBeLessThanOrEqual(1);
          expect(row.synopsis.width, label).toBeLessThanOrEqual(28 * 16 + 0.5);
          // El número, el titular y la sinopsis empiezan en el borde izquierdo de su columna.
          for (const box of [row.number, row.heading, row.synopsis])
            expect(Math.abs(box.x - (row.copyColumn?.x ?? Number.NaN)), label).toBeLessThanOrEqual(
              1,
            );
        }
      });
    }

    // También en tableta: un sizes fijo (26rem) cuadra a 1440 px pero pide el doble a 700 px.
    for (const width of [1440, 1024, 700])
      test(`loads the images from the AVIF source with sizes that fit their rendered width at ${width} px`, async ({
        page,
      }) => {
        await page.setViewportSize({ width, height: 900 });
        await loadsStoryImagesWithFittingSizes(page, url, book);
      });
  });

  test.describe(`story anchors on ${url}`, () => {
    // El primero, uno del medio y el último del libro: el último no siempre puede subir hasta la
    // cabecera, porque la página se acaba; entonces la página baja hasta el final.
    const middle = ofBook[Math.floor(ofBook.length / 2)];
    const targets = [...new Set([first, middle, last])].filter((story): story is Story => !!story);
    for (const story of targets) {
      test(`opening ${url}#${story.id} scrolls that story just below the fixed header`, async ({
        page,
      }) => {
        const response = await page.goto(`${url}#${story.id}`);
        expect(response?.status()).toBe(200);
        await expect(storyItemOf(page, story)).toHaveCount(1);
        const header = page.getByRole('banner');
        await expect(header).toHaveCount(1);
        const measure = () =>
          page.evaluate((id) => {
            const item = document.getElementById(id);
            const header = document.querySelector('header');
            if (!item || !header) return null;
            const top = item.getBoundingClientRect().top;
            const headerHeight = header.getBoundingClientRect().height;
            const maxScroll = document.documentElement.scrollHeight - window.innerHeight;
            // Donde tiene que quedar: el relato justo bajo la cabecera, o el final de la página.
            const wanted = Math.min(Math.max(top + window.scrollY - headerHeight, 0), maxScroll);
            return {
              scrollY: window.scrollY,
              offBy: Math.round(Math.abs(window.scrollY - wanted)),
              belowHeader: top >= headerHeight - 1,
              inViewport: top < window.innerHeight - 40,
            };
          }, story.id);
        await expect
          .poll(async () => (await measure())?.offBy, {
            message: `${story.id}: la página no baja hasta el relato, justo bajo la cabecera`,
          })
          .toBeLessThanOrEqual(2);
        const result = await measure();
        expect(result?.scrollY, `${story.id}: la página no se ha movido`).toBeGreaterThan(0);
        expect(result?.belowHeader, `${story.id}: la cabecera tapa el relato`).toBe(true);
        expect(result?.inViewport, `${story.id}: el relato queda fuera de la pantalla`).toBe(true);
        // Su titular se ve y no queda bajo la cabecera.
        const heading = await storyHeadingOf(page, story).boundingBox();
        const headerBox = await header.boundingBox();
        if (!heading || !headerBox) throw new Error('Faltan el titular o la cabecera');
        expect(heading.y).toBeGreaterThanOrEqual(headerBox.y + headerBox.height - 1);
        expect(heading.y).toBeLessThan((page.viewportSize()?.height ?? 0) - 20);
      });
    }

    // Un relato del otro libro no es un ancla de esta página: la página se abre arriba del todo.
    const foreign = otherStories[0];
    if (foreign)
      test(`opening ${url}#${foreign.id} (a story of the other book) stays at the top`, async ({
        page,
      }) => {
        const response = await page.goto(`${url}#${foreign.id}`);
        expect(response?.status()).toBe(200);
        await expect(
          storyItemOf(page, first),
          `no hay un <li id="${first.id}"> con el primer relato`,
        ).toHaveCount(1);
        await expect(page.locator(`[id="${foreign.id}"]`)).toHaveCount(0);
        await page.evaluate(() => document.fonts.ready.then(() => undefined));
        expect(await page.evaluate(() => window.scrollY)).toBe(0);
      });

    test('gives every story a scroll-margin-top equal to the height of the fixed header at 390, 700 and 1440 px', async ({
      page,
    }) => {
      await openStories(page, url, book);
      for (const width of [390, 700, 1440]) {
        await page.setViewportSize({ width, height: 900 });
        const measured = await page.evaluate((storyIds) => {
          const header = document.querySelector('header');
          return {
            header: header?.getBoundingClientRect().height ?? Number.NaN,
            margins: storyIds.map((id) => {
              const item = document.getElementById(id);
              return item ? getComputedStyle(item).scrollMarginTop : null;
            }),
          };
        }, ids);
        expect(
          Math.abs(measured.header - headerHeightAt(width)),
          `cabecera a ${width} px`,
        ).toBeLessThanOrEqual(0.5);
        for (const [index, margin] of measured.margins.entries())
          expectPx(
            margin ?? '',
            headerHeightAt(width),
            `scroll-margin-top de ${ids[index]} a ${width} px`,
            0.5,
          );
      }
    });
  });

  test.describe(`served HTML of the stories on ${url} (no JavaScript involved)`, () => {
    test(`already contains the ${ofBook.length} stories in one <ol> after the premise, each with id, number, h2, synopsis and picture`, async ({
      request,
    }) => {
      const response = await request.get(url);
      expect(response.status()).toBe(200);
      const html = await response.text();
      const main = (html.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i)?.[1] ?? '')
        .replace(/<!--[\s\S]*?-->/g, '')
        .replace(/<(template|noscript)\b[\s\S]*?<\/\1>/gi, '');
      const lists = [
        ...main.matchAll(/<ol\b((?:[^>"']|"[^"]*"|'[^']*')*)>([\s\S]*?)<\/ol>/gi),
      ].filter((match) => ids.some((id) => new RegExp(`\\sid="${id}"`).test(match[2] ?? '')));
      expect(lists, 'los relatos no están en un único <ol>').toHaveLength(1);
      const [list] = lists;
      const inner = list?.[2] ?? '';
      expect(attrOf(`<ol${list?.[1] ?? ''}>`, 'hidden')).toBeUndefined();
      // Detrás de la premisa: el primer <picture> de main es el suyo y va antes de la lista.
      const firstPicture = main.search(/<picture\b/i);
      expect(firstPicture).toBeGreaterThanOrEqual(0);
      expect(list?.index ?? -1).toBeGreaterThan(firstPicture);
      expect(decodeEntities(inner)).not.toContain(book.data.premise.alt);
      // Un <li> por relato, en orden, con su id y sin hidden.
      const itemTags = tagsOf(inner, 'li');
      expect(itemTags.map((tag) => attrOf(tag, 'id'))).toEqual(ids);
      expect(itemTags.filter((tag) => attrOf(tag, 'hidden') !== undefined)).toEqual([]);
      const chunks = inner.split(/(?=<li\b)/i).filter((chunk) => /^<li\b/i.test(chunk));
      expect(chunks).toHaveLength(ofBook.length);
      for (const [index, story] of ofBook.entries()) {
        const chunk = chunks[index] ?? '';
        const label = story.id;
        // El mismo HTML en todas las filas: la imagen va antes del titular también en las pares.
        expect(chunk.search(/<picture\b/i), `${label}: <picture> antes del h2`).toBeLessThan(
          chunk.search(/<h2\b/i),
        );
        expect(chunk.search(/<picture\b/i), label).toBeGreaterThanOrEqual(0);
        // Titular h2 con el título.
        const h2s = [...chunk.matchAll(/<h2\b[^>]*>([\s\S]*?)<\/h2>/gi)];
        expect(h2s, label).toHaveLength(1);
        expect(
          normalizeSpace(decodeEntities((h2s[0]?.[1] ?? '').replace(/<[^>]+>/g, ''))),
          label,
        ).toBe(storyTitleOf(story));
        expect(chunk, label).not.toMatch(/<h[13-6]\b/i);
        // Número a dos cifras dentro de un elemento con aria-hidden="true".
        expect(chunk, `${label}: sin número decorativo`).toMatch(
          new RegExp(`aria-hidden="true"[^>]*>(?:\\s*<[^>]+>)*\\s*${storyNumberOf(story)}\\s*<`),
        );
        // Sinopsis en un <p>, sin asteriscos y con su cursiva en <em>.
        const paragraphs = [...chunk.matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/gi)].map(
          (match) => match[1] ?? '',
        );
        const synopsis = paragraphs.find(
          (paragraph) =>
            normalizeSpace(decodeEntities(paragraph.replace(/<[^>]+>/g, ''))) ===
            storySynopsisOf(story),
        );
        expect(synopsis, `${label}: sin el <p> de la sinopsis`).toBeDefined();
        expect(synopsis ?? '', label).not.toContain('*');
        expect(
          [...(synopsis ?? '').matchAll(/<em\b[^>]*>([\s\S]*?)<\/em>/gi)].map((match) =>
            normalizeSpace(decodeEntities(match[1] ?? '')),
          ),
          label,
        ).toEqual(markedItalicsOf(story.data.synopsis));
        // La imagen: un <picture> con AVIF y WebP en varios anchos y el <img> con alt, width y height.
        const picture = chunk.match(/<picture\b[^>]*>([\s\S]*?)<\/picture>/i);
        expect(picture, `${label}: sin <picture>`).not.toBeNull();
        const sources = tagsOf(picture?.[1] ?? '', 'source');
        expect(
          sources.map((tag) => attrOf(tag, 'type')),
          label,
        ).toEqual(['image/avif', 'image/webp']);
        const original = imageFileSize(storyImageFileOf(story));
        for (const tag of sources) {
          const widths = parseSrcset(decodeEntities(attrOf(tag, 'srcset') ?? '')).map(
            ({ descriptor }) => widthOf(descriptor),
          );
          expect(widths.length, label).toBeGreaterThanOrEqual(2);
          expect(Math.max(...widths), label).toBeLessThanOrEqual(original.width);
        }
        const imgs = tagsOf(picture?.[1] ?? '', 'img');
        expect(imgs, label).toHaveLength(1);
        expect(decodeEntities(attrOf(imgs[0] ?? '', 'alt') ?? ''), label).toBe(story.data.alt);
        expect(attrOf(imgs[0] ?? '', 'width'), label).toMatch(/^\d+$/);
        expect(attrOf(imgs[0] ?? '', 'height'), label).toMatch(/^\d+$/);
        expect(tagsOf(chunk, 'img'), label).toHaveLength(1);
      }
    });

    test('has unique ids and none of the stories of the other book', async ({ request }) => {
      const html = await (await request.get(url)).text();
      const allIds = [...html.matchAll(/<[a-z][^>]*?\sid="([^"]*)"/gi)].map((match) => match[1]);
      expect(allIds.filter((id, index) => allIds.indexOf(id) !== index)).toEqual([]);
      for (const id of ids)
        expect(
          allIds.filter((value) => value === id),
          id,
        ).toHaveLength(1);
      for (const other of otherStories) {
        expect(allIds, other.id).not.toContain(other.id);
        expect(decodeEntities(html), other.id).not.toContain(other.data.alt);
      }
    });
  });
}

// Carrusel de relatos por debajo de 42rem (docs/specs/003-libro.md, tarea 8 del plan; frontend.md,
// «Carrusel de relatos en móvil»): solo CSS, sin JavaScript. Como .story-list del mockup en ese
// corte, la lista pasa a una rejilla en columnas de 84 % con .9rem de separación, sangrada hasta el
// borde de la pantalla (margen negativo del gutter y relleno del gutter), con overflow-x auto,
// scroll-snap-type x mandatory, scroll-padding-inline del gutter, overscroll-behavior-x contain y
// sin barra; cada relato es una tarjeta (.story-entry: borde #cea29c38, fondo #150f11, sin relleno)
// con la imagen arriba (sin marco ni sombra, solo una línea debajo), el texto con su relleno
// (.story-copy: 1.05rem 1.1rem 1.35rem) y scroll-snap-align start. Las pruebas cambian la ventana
// con setViewportSize, así que corren en los cuatro proyectos: también sin JavaScript.

const carouselGap = 0.9 * 16;
const carouselColumnShare = 0.84;
const carouselColors = {
  // Borde de .story-entry en el carrusel: #cea29c38
  cardBorder: [0xce, 0xa2, 0x9c, 0x38 / 255],
  // Fondo de .story-entry en el carrusel: #150f11
  cardBackground: [0x15, 0x0f, 0x11, 1],
} as const satisfies Record<string, Rgba>;

interface CarouselCard {
  id: string;
  box: Box;
  snapAlign: string;
  listStyle: string;
  // Elemento que dibuja la tarjeta: el <li> o el bloque de dentro con borde en los cuatro lados.
  frame: { box: Box; widths: string[]; styles: string[]; color: string; background: string } | null;
  liBackground: string;
  visual: {
    box: Box;
    widths: string[];
    bottomStyle: string;
    bottomColor: string;
    shadow: string;
  } | null;
  image: Box | null;
  number: Box | null;
  heading: Box | null;
  headingSize: string;
  synopsis: Box | null;
}

interface CarouselList {
  box: Box;
  scrollWidth: number;
  clientWidth: number;
  scrollHeight: number;
  clientHeight: number;
  scrollLeft: number;
  display: string;
  gridAutoFlow: string;
  columnGap: string;
  overflowX: string;
  scrollSnapType: string;
  scrollPaddingLeft: string;
  scrollPaddingRight: string;
  overscrollBehaviorX: string;
  scrollbarWidth: string;
  paddingTop: string;
  paddingBottom: string;
  paddingLeft: string;
  paddingRight: string;
}

interface Carousel {
  clientWidth: number;
  innerHeight: number;
  docScrollWidth: number;
  scrollX: number;
  list: CarouselList;
  cards: CarouselCard[];
}

// Lista de relatos (padre del <li> del primer relato) y cada tarjeta, con cajas y estilos calculados.
const carouselOf = (page: Page, book: Book): Promise<Carousel | null> => {
  const ofBook = storiesOfBook(book, stories);
  return page.evaluate(
    ({ ids, numbers, synopses }) => {
      const norm = (value: string | null | undefined) => (value ?? '').replace(/\s+/g, ' ').trim();
      const boxOf = (element: Element | null) => {
        if (!element) return null;
        const rect = element.getBoundingClientRect();
        return { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
      };
      const innermostWithText = (root: Element, wanted: string) => {
        const matches = [...root.querySelectorAll('*')].filter(
          (element) => norm(element.textContent) === wanted,
        );
        return (
          matches.find(
            (element) => !matches.some((other) => other !== element && element.contains(other)),
          ) ?? null
        );
      };
      const sides = ['top', 'right', 'bottom', 'left'];
      const first = document.getElementById(ids[0] ?? '');
      const list = first?.parentElement;
      if (!first || !list) return null;
      const listStyle = getComputedStyle(list);
      const cards = [];
      for (const [index, id] of ids.entries()) {
        const item = document.getElementById(id);
        const image = item?.querySelector('img');
        const heading = item?.querySelector('h2');
        if (!item || !image || !heading) return null;
        let block: Element | null = image.parentElement;
        while (block && !block.contains(heading)) block = block.parentElement;
        if (!block || !item.contains(block)) return null;
        const blockElement = block;
        // Del <li> al bloque de MediaBlock: el primero con borde sólido en los cuatro lados.
        const chain: Element[] = [];
        for (let node: Element | null = blockElement; node; node = node.parentElement) {
          chain.unshift(node);
          if (node === item) break;
        }
        const framed = chain.find((element) => {
          const style = getComputedStyle(element);
          return sides.every(
            (side) =>
              style.getPropertyValue(`border-${side}-style`) === 'solid' &&
              Number.parseFloat(style.getPropertyValue(`border-${side}-width`)) > 0,
          );
        });
        const frameStyle = framed ? getComputedStyle(framed) : null;
        const visualElement =
          [...blockElement.children].find((child) => child.contains(image)) ?? null;
        const visualStyle = visualElement ? getComputedStyle(visualElement) : null;
        const itemStyle = getComputedStyle(item);
        cards.push({
          id,
          box: boxOf(item) as { x: number; y: number; width: number; height: number },
          snapAlign: itemStyle.scrollSnapAlign,
          listStyle: itemStyle.listStyleType,
          frame:
            framed && frameStyle
              ? {
                  box: boxOf(framed) as { x: number; y: number; width: number; height: number },
                  widths: sides.map((side) => frameStyle.getPropertyValue(`border-${side}-width`)),
                  styles: sides.map((side) => frameStyle.getPropertyValue(`border-${side}-style`)),
                  color: frameStyle.borderTopColor,
                  background: frameStyle.backgroundColor,
                }
              : null,
          liBackground: itemStyle.backgroundColor,
          visual:
            visualElement && visualStyle
              ? {
                  box: boxOf(visualElement) as {
                    x: number;
                    y: number;
                    width: number;
                    height: number;
                  },
                  widths: sides.map((side) =>
                    visualStyle.getPropertyValue(`border-${side}-style`) === 'none'
                      ? '0px'
                      : visualStyle.getPropertyValue(`border-${side}-width`),
                  ),
                  bottomStyle: visualStyle.borderBottomStyle,
                  bottomColor: visualStyle.borderBottomColor,
                  shadow: visualStyle.boxShadow,
                }
              : null,
          image: boxOf(image),
          number: boxOf(innermostWithText(item, numbers[index] ?? '')),
          heading: boxOf(heading),
          headingSize: getComputedStyle(heading).fontSize,
          synopsis: boxOf(innermostWithText(item, synopses[index] ?? '')),
        });
      }
      return {
        clientWidth: document.documentElement.clientWidth,
        innerHeight: window.innerHeight,
        docScrollWidth: document.documentElement.scrollWidth,
        scrollX: window.scrollX,
        list: {
          box: boxOf(list) as { x: number; y: number; width: number; height: number },
          scrollWidth: list.scrollWidth,
          clientWidth: list.clientWidth,
          scrollHeight: list.scrollHeight,
          clientHeight: list.clientHeight,
          scrollLeft: list.scrollLeft,
          display: listStyle.display,
          gridAutoFlow: listStyle.gridAutoFlow,
          columnGap: listStyle.columnGap,
          overflowX: listStyle.overflowX,
          scrollSnapType: listStyle.scrollSnapType,
          scrollPaddingLeft: listStyle.scrollPaddingLeft,
          scrollPaddingRight: listStyle.scrollPaddingRight,
          overscrollBehaviorX: listStyle.overscrollBehaviorX,
          scrollbarWidth: listStyle.scrollbarWidth,
          paddingTop: listStyle.paddingTop,
          paddingBottom: listStyle.paddingBottom,
          paddingLeft: listStyle.paddingLeft,
          paddingRight: listStyle.paddingRight,
        },
        cards,
      };
    },
    {
      ids: ofBook.map(({ id }) => id),
      numbers: ofBook.map(storyNumberOf),
      synopses: ofBook.map(storySynopsisOf),
    },
  );
};

// Medidas esperadas del carrusel con la ventana de `width` px y el documento de `clientWidth` px:
// cada tarjeta mide el 84 % del contenido de la lista (su ancho menos el gutter a cada lado).
const carouselMetricsAt = (width: number, clientWidth: number) => {
  const gutter = gutterOf(width);
  const card = carouselColumnShare * (clientWidth - 2 * gutter);
  return { gutter, card, step: card + carouselGap };
};

// Posiciones de ajuste del carrusel: la tarjeta i alineada al inicio (i pasos), salvo las del final,
// que no pueden subir hasta ahí y se quedan en el máximo de la lista.
const snapPositionsOf = (count: number, step: number, max: number) =>
  [...new Set(Array.from({ length: count }, (_, index) => Math.min(index * step, max)))].sort(
    (a, b) => a - b,
  );
const nearestSnapDistance = (scrollLeft: number, positions: number[]) =>
  Math.min(...positions.map((position) => Math.abs(position - scrollLeft)));

// Capas de box-shadow que se ven: descarta «none» y las transparentes (las de ring de Tailwind).
const visibleShadowLayers = (shadow: string) =>
  shadow === 'none'
    ? []
    : shadow
        .split(/,(?![^(]*\))/)
        .map((layer) => layer.trim())
        .filter((layer) => !/^rgba\(\s*\d+,\s*\d+,\s*\d+,\s*0\s*\)/.test(layer));

const listLocatorOf = (page: Page, book: Book) => {
  const [first] = storiesOfBook(book, stories);
  return mainOf(page)
    .locator('ol')
    .filter({ has: page.locator(`li[id="${first?.id ?? ''}"]`) });
};

// Ventana de `width` × 844, la página del libro abierta, las fuentes cargadas y la lista a la vista.
const openCarousel = async (page: Page, url: string, book: Book, width = 390) => {
  await page.setViewportSize({ width, height: 844 });
  await openStories(page, url, book);
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  const list = listLocatorOf(page, book);
  await expect(list, 'no hay una única lista con los relatos').toHaveCount(1);
  await list.scrollIntoViewIfNeeded();
  return list;
};

const listScrollLeftOf = (list: Locator) => list.evaluate((element) => element.scrollLeft);

// Espera a que el desplazamiento de la lista se pare (el ajuste termina después del gesto).
const settledScrollLeftOf = async (list: Locator) => {
  let previous = Number.NaN;
  await expect
    .poll(
      async () => {
        const current = await listScrollLeftOf(list);
        const stable = Math.abs(current - previous) < 0.5;
        previous = current;
        return stable;
      },
      { intervals: [150, 150, 200, 250, 300], timeout: 5_000 },
    )
    .toBe(true);
  return listScrollLeftOf(list);
};

const expectCarouselLayout = async (page: Page, book: Book, width: number) => {
  const carousel = await carouselOf(page, book);
  expect(carousel, 'faltan relatos, sus imágenes o sus titulares').not.toBeNull();
  if (!carousel) return;
  const { list, cards, clientWidth } = carousel;
  const { gutter, card, step } = carouselMetricsAt(width, clientWidth);
  const label = `${book.id} a ${width} px`;
  expect(cards).toHaveLength(storiesOfBook(book, stories).length);
  // La lista se desplaza de lado; la página, no.
  expect(
    list.scrollWidth,
    `${label}: la lista no se desplaza en horizontal (scrollWidth ${list.scrollWidth}, clientWidth ${list.clientWidth})`,
  ).toBeGreaterThan(list.clientWidth + step);
  expect(carousel.docScrollWidth, `${label}: la página se desplaza de lado`).toBeLessThanOrEqual(
    clientWidth,
  );
  expect(carousel.scrollX, label).toBe(0);
  // Ni barra ni desplazamiento vertical dentro de la lista: las tarjetas caben enteras en alto.
  expect(
    list.scrollHeight,
    `${label}: la lista recorta las tarjetas en vertical`,
  ).toBeLessThanOrEqual(list.clientHeight + 1);
  // Sangrada hasta los dos bordes de la pantalla.
  expect(
    Math.abs(list.box.x),
    `${label}: la lista no llega al borde izquierdo`,
  ).toBeLessThanOrEqual(0.5);
  expect(
    Math.abs(list.box.width - clientWidth),
    `${label}: la lista no ocupa todo el ancho (${list.box.width})`,
  ).toBeLessThanOrEqual(0.5);
  // Estilos de .story-list en el carrusel.
  expect(list.display, label).toBe('grid');
  expect(list.gridAutoFlow, label).toBe('column');
  expectPx(list.columnGap, carouselGap, `${label}: separación entre tarjetas`, 0.1);
  expect(list.overflowX, label).toBe('auto');
  expect(list.scrollSnapType, label).toBe('x mandatory');
  expect(list.overscrollBehaviorX, label).toBe('contain');
  expect(list.scrollbarWidth, `${label}: la lista muestra la barra`).toBe('none');
  expectPx(list.paddingLeft, gutter, `${label}: relleno izquierdo de la lista`, 0.1);
  expectPx(list.paddingRight, gutter, `${label}: relleno derecho de la lista`, 0.1);
  expectPx(list.scrollPaddingLeft, gutter, `${label}: scroll-padding izquierdo`, 0.1);
  expectPx(list.scrollPaddingRight, gutter, `${label}: scroll-padding derecho`, 0.1);
  expectPx(list.paddingTop, 0.25 * 16, `${label}: relleno de arriba de la lista`, 0.1);
  expectPx(list.paddingBottom, 1 * 16, `${label}: relleno de abajo de la lista`, 0.1);
  // Todas las tarjetas en una fila, del mismo ancho (84 %) y alto, separadas .9rem.
  for (const [index, entry] of cards.entries()) {
    const cardLabel = `${label}: ${entry.id} (tarjeta ${index + 1})`;
    expect(
      Math.abs(entry.box.width - card),
      `${cardLabel}: ancho ${entry.box.width}`,
    ).toBeLessThanOrEqual(1);
    expect(
      Math.abs(entry.box.x - (gutter + index * step)),
      `${cardLabel}: posición ${entry.box.x}`,
    ).toBeLessThanOrEqual(1.5);
    expect(
      Math.abs(entry.box.y - (list.box.y + 0.25 * 16)),
      `${cardLabel}: no está en la fila del carrusel`,
    ).toBeLessThanOrEqual(1);
    expect(
      Math.abs(entry.box.height - (cards[0]?.box.height ?? Number.NaN)),
      `${cardLabel}: las tarjetas no miden lo mismo de alto`,
    ).toBeLessThanOrEqual(1);
  }
  // Una tarjeta entera y la siguiente asomando; la tercera, todavía fuera.
  const [firstCard, secondCard, thirdCard] = cards;
  if (!firstCard || !secondCard) throw new Error(`${label}: faltan tarjetas`);
  expect(firstCard.box.x, `${label}: la primera tarjeta no se ve entera`).toBeGreaterThanOrEqual(0);
  expect(
    firstCard.box.x + firstCard.box.width,
    `${label}: la primera tarjeta no se ve entera`,
  ).toBeLessThanOrEqual(clientWidth);
  expect(secondCard.box.x, `${label}: la segunda tarjeta no asoma`).toBeLessThan(clientWidth);
  expect(
    secondCard.box.x + secondCard.box.width,
    `${label}: la segunda tarjeta se ve entera`,
  ).toBeGreaterThan(clientWidth);
  if (thirdCard)
    expect(thirdCard.box.x, `${label}: asoma también la tercera`).toBeGreaterThanOrEqual(
      clientWidth,
    );
};

for (const book of books) {
  const url = bookPath(book);
  const ofBook = storiesOfBook(book, stories);
  const last = ofBook.at(-1);
  const beforeLast = ofBook.at(-2);
  if (!last || !beforeLast) throw new Error(`${book.id} no tiene relatos suficientes`);

  test.describe(`story carousel below 42rem on ${url}`, () => {
    // 390 (el móvil de referencia), 320 (el más estrecho) y 671 (justo por debajo de 42rem).
    for (const width of [390, 320, 671])
      test(`at ${width} px lays out the stories as a full-bleed horizontal carousel: one card whole and the next peeking`, async ({
        page,
      }) => {
        await openCarousel(page, url, book, width);
        await expectCarouselLayout(page, book, width);
      });

    test('at 390 px every story is a card: border, #150f11 background, image on top and padded text', async ({
      page,
    }) => {
      await openCarousel(page, url, book);
      const carousel = await carouselOf(page, book);
      expect(carousel).not.toBeNull();
      if (!carousel) return;
      for (const [index, entry] of carousel.cards.entries()) {
        const label = `${entry.id} (tarjeta ${index + 1}) a 390 px`;
        // Sin el marcador del navegador.
        expect(entry.listStyle, label).toBe('none');
        // La tarjeta: borde de 1 px en #cea29c38 en los cuatro lados, del tamaño del <li>.
        expect(
          entry.frame,
          `${label}: la tarjeta no tiene borde en los cuatro lados`,
        ).not.toBeNull();
        if (!entry.frame) continue;
        expect(entry.frame.widths, label).toEqual(['1px', '1px', '1px', '1px']);
        expect(entry.frame.styles, label).toEqual(['solid', 'solid', 'solid', 'solid']);
        expectColor(entry.frame.color, carouselColors.cardBorder, `${label}: borde de la tarjeta`);
        for (const key of ['x', 'y', 'width', 'height'] as const)
          expect(
            Math.abs(entry.frame.box[key] - entry.box[key]),
            `${label}: el borde no rodea el <li> (${key})`,
          ).toBeLessThanOrEqual(1);
        // Fondo #150f11 en la tarjeta (en el elemento del borde o en el <li>).
        const backgrounds = [entry.frame.background, entry.liBackground];
        expect(
          backgrounds.some((value) => isColor(value, carouselColors.cardBackground)),
          `${label}: fondo de la tarjeta ${backgrounds.join(' / ')}`,
        ).toBe(true);
        // La imagen arriba, a todo el ancho de la tarjeta y cuadrada, pegada al borde: sin relleno.
        const { image, visual, number, heading, synopsis } = entry;
        if (!image || !visual || !number || !heading || !synopsis)
          throw new Error(`${label}: faltan la imagen o el texto`);
        expect(
          Math.abs(image.x - (entry.box.x + 1)),
          `${label}: imagen a la izquierda`,
        ).toBeLessThanOrEqual(1);
        expect(
          Math.abs(image.y - (entry.box.y + 1)),
          `${label}: imagen arriba del todo`,
        ).toBeLessThanOrEqual(1);
        expect(
          Math.abs(image.width - (entry.box.width - 2)),
          `${label}: la imagen no ocupa el ancho de la tarjeta (${image.width})`,
        ).toBeLessThanOrEqual(1);
        expect(
          Math.abs(image.width - image.height),
          `${label}: la imagen no es cuadrada`,
        ).toBeLessThanOrEqual(1);
        // El marco de escritorio desaparece: solo una línea de 1 px debajo y ninguna sombra.
        expect(visual.widths, `${label}: bordes de la imagen`).toEqual([
          '0px',
          '0px',
          '1px',
          '0px',
        ]);
        expect(visual.bottomStyle, label).toBe('solid');
        expectColor(visual.bottomColor, colors.line, `${label}: línea bajo la imagen`);
        expect(visibleShadowLayers(visual.shadow), `${label}: sombra ${visual.shadow}`).toEqual([]);
        // El texto debajo de la imagen, con el relleno de .story-copy (1.05rem 1.1rem 1.35rem).
        const visualBottom = visual.box.y + visual.box.height;
        expect(
          Math.abs(number.y - visualBottom - 1.05 * 16),
          `${label}: relleno sobre el número`,
        ).toBeLessThanOrEqual(1);
        for (const box of [number, heading, synopsis]) {
          expect(
            Math.abs(box.x - (entry.box.x + 1 + 1.1 * 16)),
            `${label}: relleno izquierdo del texto`,
          ).toBeLessThanOrEqual(1);
          expect(
            box.x + box.width,
            `${label}: el texto invade el relleno derecho`,
          ).toBeLessThanOrEqual(entry.box.x + entry.box.width - 1 - 1.1 * 16 + 0.5);
        }
        expect(
          entry.box.y + entry.box.height - 1 - (synopsis.y + synopsis.height),
          `${label}: relleno bajo la sinopsis`,
        ).toBeGreaterThanOrEqual(1.35 * 16 - 1);
        // Titular de 2.15rem; .55rem bajo el número y .65rem bajo el titular.
        expectPx(entry.headingSize, 2.15 * 16, `${label}: tamaño del titular`, 0.1);
        expect(
          Math.abs(heading.y - (number.y + number.height) - 0.55 * 16),
          `${label}: separación entre número y titular`,
        ).toBeLessThanOrEqual(1);
        expect(
          Math.abs(synopsis.y - (heading.y + heading.height) - 0.65 * 16),
          `${label}: separación entre titular y sinopsis`,
        ).toBeLessThanOrEqual(1);
      }
      // La tarjeta más alta marca la fila: su sinopsis queda justo a 1.35rem del borde de abajo.
      const bottoms = carousel.cards.map(
        (entry) =>
          entry.box.y +
          entry.box.height -
          1 -
          ((entry.synopsis?.y ?? 0) + (entry.synopsis?.height ?? 0)),
      );
      expect(
        Math.abs(Math.min(...bottoms) - 1.35 * 16),
        `rellenos de abajo ${bottoms}`,
      ).toBeLessThanOrEqual(1);
    });

    test('at 390 px snaps every card to the start: scroll-snap-type x mandatory and scroll-snap-align start', async ({
      page,
    }) => {
      const list = await openCarousel(page, url, book);
      const carousel = await carouselOf(page, book);
      expect(carousel).not.toBeNull();
      if (!carousel) return;
      expect(carousel.list.scrollSnapType).toBe('x mandatory');
      expect(carousel.cards.map(({ id, snapAlign }) => [id, snapAlign])).toEqual(
        ofBook.map(({ id }) => [id, 'start']),
      );
      // Un desplazamiento que se queda entre dos tarjetas acaba en una de ellas, alineada al inicio.
      const { step } = carouselMetricsAt(390, carousel.clientWidth);
      const max = carousel.list.scrollWidth - carousel.list.clientWidth;
      const positions = snapPositionsOf(ofBook.length, step, max);
      for (const [target, expected] of [
        [1.3, 1],
        [2.75, 3],
      ] as const) {
        await list.evaluate((element, left) => {
          element.scrollLeft = left;
        }, target * step);
        const settled = await settledScrollLeftOf(list);
        expect(
          nearestSnapDistance(settled, positions),
          `scrollLeft ${settled}: no se ajusta a ninguna tarjeta (${positions.join(', ')})`,
        ).toBeLessThanOrEqual(1.5);
        expect(Math.abs(settled - expected * step), `scrollLeft ${settled}`).toBeLessThanOrEqual(
          1.5,
        );
        const box = await storyItemOf(page, ofBook[expected] as Story).boundingBox();
        expect(
          Math.abs((box?.x ?? Number.NaN) - gutterOf(390)),
          `${ofBook[expected]?.id}: no queda alineada al gutter`,
        ).toBeLessThanOrEqual(1.5);
      }
    });

    test('at 390 px slides with the wheel, without moving the page, to the last card, which ends whole and aligned', async ({
      page,
    }) => {
      const list = await openCarousel(page, url, book);
      const firstBox = await storyItemOf(page, ofBook[0] as Story).boundingBox();
      if (!firstBox) throw new Error('Sin la primera tarjeta');
      await page.mouse.move(firstBox.x + firstBox.width / 2, firstBox.y + firstBox.height / 3);
      const before = await page.evaluate(() => ({ x: window.scrollX, y: window.scrollY }));
      // Un gesto corto se ajusta a la tarjeta siguiente o se queda; nunca a medias.
      const carousel = await carouselOf(page, book);
      if (!carousel) throw new Error('Sin carrusel');
      const { step, gutter } = carouselMetricsAt(390, carousel.clientWidth);
      const max = carousel.list.scrollWidth - carousel.list.clientWidth;
      expect(max, 'la lista no tiene recorrido horizontal').toBeGreaterThan(step);
      const positions = snapPositionsOf(ofBook.length, step, max);
      await page.mouse.wheel(step * 0.8, 0);
      const afterOne = await settledScrollLeftOf(list);
      expect(afterOne, 'la rueda no desplaza la lista').toBeGreaterThan(0);
      expect(
        nearestSnapDistance(afterOne, positions),
        `scrollLeft ${afterOne}: se queda entre dos tarjetas`,
      ).toBeLessThanOrEqual(1.5);
      // Hasta el final: la lista deja de avanzar en su máximo.
      for (let attempt = 0; attempt < ofBook.length * 2; attempt += 1) {
        if ((await listScrollLeftOf(list)) >= max - 1) break;
        await page.mouse.wheel(step, 0);
        await settledScrollLeftOf(list);
      }
      const end = await settledScrollLeftOf(list);
      expect(
        Math.abs(end - max),
        `la rueda no llega al final (${end} de ${max})`,
      ).toBeLessThanOrEqual(1);
      // La última tarjeta, entera y alineada al gutter derecho; la página no se ha movido de lado.
      const lastBox = await storyItemOf(page, last).boundingBox();
      if (!lastBox) throw new Error('Sin la última tarjeta');
      const clientWidth = await page.evaluate(() => document.documentElement.clientWidth);
      expect(lastBox.x, `${last.id}: no se ve entera`).toBeGreaterThanOrEqual(0);
      expect(
        Math.abs(lastBox.x + lastBox.width - (clientWidth - gutter)),
        `${last.id}: no queda alineada al gutter derecho`,
      ).toBeLessThanOrEqual(1.5);
      const after = await page.evaluate(() => ({
        x: window.scrollX,
        y: window.scrollY,
        width: document.documentElement.scrollWidth,
        client: document.documentElement.clientWidth,
      }));
      expect(after.x, 'la página se ha desplazado de lado').toBe(0);
      expect(after.y, 'la rueda horizontal ha movido la página').toBe(before.y);
      expect(after.width).toBeLessThanOrEqual(after.client);
      // La imagen de la última tarjeta se ha cargado al llegar a ella (también si es diferida).
      await expect
        .poll(
          () =>
            storyImageOf(page, last).evaluate(
              (img) =>
                (img as HTMLImageElement).complete && (img as HTMLImageElement).naturalWidth > 0,
            ),
          { message: `${last.id}: la imagen de la última tarjeta no se carga` },
        )
        .toBe(true);
      // La rueda vertical sobre el carrusel sigue moviendo la página: la lista solo atrapa el eje x.
      // Hacia abajo si queda página por debajo y, si no (la lista está al final), hacia arriba.
      const vertical = await page.evaluate(() => ({
        y: window.scrollY,
        max: document.documentElement.scrollHeight - window.innerHeight,
      }));
      expect(vertical.y, 'la página no se puede mover en vertical').toBeGreaterThan(100);
      const down = vertical.max - vertical.y > 100;
      await page.mouse.wheel(0, down ? 200 : -200);
      await expect
        .poll(async () => Math.abs((await page.evaluate(() => window.scrollY)) - vertical.y), {
          message: 'la rueda vertical sobre el carrusel no mueve la página',
        })
        .toBeGreaterThan(50);
      expect(Math.abs((await listScrollLeftOf(list)) - max)).toBeLessThanOrEqual(1);
    });

    test('at 390 px the list is reached with Tab and scrolls with the arrow keys', async ({
      page,
    }) => {
      const list = await openCarousel(page, url, book);
      // Desde el último enlace del selector, Tab hasta la lista (o algo dentro de ella).
      await switcherLinksOf(page).last().focus();
      let reached = false;
      for (let step = 0; step < 6 && !reached; step += 1) {
        await page.keyboard.press('Tab');
        reached = await list.evaluate((element) => element.contains(document.activeElement));
      }
      expect(reached, 'la lista de relatos no recibe el foco con Tab').toBe(true);
      // El foco se ve: :focus-visible con un contorno de verdad (ni «none», ni 0 px, ni transparente).
      const focus = await page.evaluate(() => {
        const active = document.activeElement;
        if (!active) return null;
        const style = getComputedStyle(active);
        return {
          visible: active.matches(':focus-visible'),
          style: style.outlineStyle,
          width: style.outlineWidth,
          color: style.outlineColor,
        };
      });
      expect(focus?.visible, 'la lista enfocada no está en :focus-visible').toBe(true);
      expect(focus?.style, 'la lista enfocada no muestra el foco').not.toBe('none');
      expect(px(focus?.width ?? '0px'), 'contorno del foco de 0 px').toBeGreaterThanOrEqual(1);
      expect(
        parseColor(focus?.color ?? '')?.[3] ?? 0,
        `contorno del foco transparente (${focus?.color})`,
      ).toBeGreaterThan(0);
      expect(await listScrollLeftOf(list)).toBe(0);
      await page.keyboard.press('ArrowRight');
      const carousel = await carouselOf(page, book);
      if (!carousel) throw new Error('Sin carrusel');
      const { step } = carouselMetricsAt(390, carousel.clientWidth);
      const max = carousel.list.scrollWidth - carousel.list.clientWidth;
      const positions = snapPositionsOf(ofBook.length, step, max);
      const moved = await settledScrollLeftOf(list);
      expect(moved, 'la flecha derecha no desplaza la lista').toBeGreaterThan(0);
      expect(
        nearestSnapDistance(moved, positions),
        `scrollLeft ${moved}: la flecha deja la lista entre dos tarjetas`,
      ).toBeLessThanOrEqual(1.5);
      expect(await page.evaluate(() => window.scrollX)).toBe(0);
      // Y la flecha izquierda la devuelve al principio.
      await page.keyboard.press('ArrowLeft');
      expect(await settledScrollLeftOf(list), 'la flecha izquierda no vuelve atrás').toBeLessThan(
        moved,
      );
      for (let attempt = 0; attempt < 4 && (await listScrollLeftOf(list)) > 0.5; attempt += 1) {
        await page.keyboard.press('ArrowLeft');
        await settledScrollLeftOf(list);
      }
      expect(
        await listScrollLeftOf(list),
        'la flecha izquierda no llega al principio',
      ).toBeLessThanOrEqual(0.5);
      // Una sola parada de tabulación para todo el carrusel: el siguiente Tab sale de la lista (con
      // un tabindex en cada tarjeta habría que pulsar Tab una vez por relato para pasarlo).
      await page.keyboard.press('Tab');
      expect(
        await list.evaluate((element) => element.contains(document.activeElement)),
        'el carrusel tiene más de una parada de tabulación',
      ).toBe(false);
    });

    test('at 390 px the scrollable list passes axe scrollable-region-focusable', async ({
      page,
      browser,
    }) => {
      await withAxePage(page, browser, url, async (target, status) => {
        expect(status).toBe(200);
        await target.setViewportSize({ width: 390, height: 844 });
        await target.evaluate(() => document.fonts.ready.then(() => undefined));
        const results = await new AxeBuilder({ page: target })
          .include('main')
          .withRules(['scrollable-region-focusable'])
          .analyze();
        expect(
          results.violations.flatMap(({ id, nodes }) =>
            nodes.map((node) => `${id}: ${node.target.join(' ')}`),
          ),
        ).toEqual([]);
        // La regla se ha aplicado a la lista: axe la ve como una región desplazable.
        const applied = results.passes
          .filter(({ id }) => id === 'scrollable-region-focusable')
          .flatMap(({ nodes }) => nodes.map((node) => node.html));
        expect(
          applied.some((html) => /^<ol\b/i.test(html)),
          'axe no encuentra la lista como región desplazable',
        ).toBe(true);
      });
    });

    test('at 390 px without JavaScript the carousel shows no arrows and no counter', async ({
      page,
    }) => {
      test.skip(isJsProject(), 'con JavaScript el script muestra las flechas (tarea 9)');
      await openCarousel(page, url, book);
      // Ningún botón visible en la página: las flechas están ocultas (hidden) o no existen.
      const buttons = mainOf(page).getByRole('button');
      for (const button of await buttons.all()) await expect(button).toBeHidden();
      await expect(mainOf(page).locator('button:visible')).toHaveCount(0);
      // Ni el contador «01 / 10».
      await expect(
        mainOf(page)
          .getByText(/^\s*\d{2}\s*\/\s*\d{2}\s*$/)
          .filter({ visible: true }),
      ).toHaveCount(0);
    });

    // Chromium oculta la barra con scrollbar-width; Safari anterior a la 18.2 solo atiende a
    // ::-webkit-scrollbar. El Chromium de las pruebas no pinta barras, así que se mira en el CSSOM
    // que alguna regla ::-webkit-scrollbar activa en esta ventana alcanza a la lista y la oculta.
    test('at 390 px also hides the scrollbar for engines that only read ::-webkit-scrollbar', async ({
      page,
    }) => {
      const list = await openCarousel(page, url, book);
      const rules = await list.evaluate((element) => {
        const found: string[] = [];
        const splitSelectors = (text: string) => {
          const parts: string[] = [];
          let depth = 0;
          let current = '';
          for (const char of text) {
            if (char === '(') depth += 1;
            if (char === ')') depth -= 1;
            if (char === ',' && depth === 0) {
              parts.push(current.trim());
              current = '';
            } else current += char;
          }
          if (current.trim()) parts.push(current.trim());
          return parts;
        };
        const hides = (style: CSSStyleDeclaration) =>
          style.getPropertyValue('display') === 'none' ||
          ['0', '0px'].includes(style.getPropertyValue('height').trim());
        const visit = (list: CSSRuleList, parent: string | null) => {
          for (const rule of [...list]) {
            if (rule instanceof CSSMediaRule) {
              if (window.matchMedia(rule.media.mediaText).matches) visit(rule.cssRules, parent);
            } else if (rule instanceof CSSSupportsRule) {
              if (CSS.supports(rule.conditionText)) visit(rule.cssRules, parent);
            } else if (rule instanceof CSSStyleRule) {
              const resolved = splitSelectors(rule.selectorText).map((selector) => {
                if (!parent) return selector;
                return selector.includes('&')
                  ? selector.replaceAll('&', `:is(${parent})`)
                  : `:is(${parent}) ${selector}`;
              });
              for (const selector of resolved) {
                const match = selector.match(/^(.*?)::-webkit-scrollbar(?![-\w])/);
                if (!match) continue;
                const base = (match[1] ?? '').trim() || '*';
                try {
                  if (element.matches(base) && hides(rule.style)) found.push(selector);
                } catch {
                  // Selector que matches() no entiende: no cuenta.
                }
              }
              visit(rule.cssRules, resolved.join(', '));
            } else if ('cssRules' in rule) visit((rule as CSSGroupingRule).cssRules, parent);
          }
        };
        for (const sheet of [...document.styleSheets]) {
          try {
            visit(sheet.cssRules, null);
          } catch {
            // Hoja de otro origen: no se puede leer.
          }
        }
        return found;
      });
      expect(rules, 'ninguna regla ::-webkit-scrollbar oculta la barra de la lista').not.toEqual(
        [],
      );
    });

    // El ancla del ejemplo de la especificación (/susurros-de-terror/#la-foto es el primer relato)
    // también funciona con el carrusel ya movido: la lista vuelve atrás hasta su tarjeta.
    test(`at 390 px following #${ofBook[0]?.id} after sliding to the end brings its card back`, async ({
      page,
    }) => {
      const first = ofBook[0];
      if (!first) throw new Error(`${book.id} no tiene relatos`);
      const list = await openCarousel(page, url, book);
      await list.evaluate((element) => {
        element.scrollLeft = element.scrollWidth;
      });
      const carousel = await carouselOf(page, book);
      if (!carousel) throw new Error('Sin carrusel');
      const { step, gutter } = carouselMetricsAt(390, carousel.clientWidth);
      expect(
        await settledScrollLeftOf(list),
        'la lista no se ha podido llevar al final',
      ).toBeGreaterThan(step);
      await page.evaluate((id) => {
        window.location.hash = id;
      }, first.id);
      await expect
        .poll(() => listScrollLeftOf(list), {
          message: `${first.id}: la lista no vuelve a su tarjeta`,
        })
        .toBeLessThanOrEqual(0.5);
      const box = await storyItemOf(page, first).boundingBox();
      expect(
        Math.abs((box?.x ?? Number.NaN) - gutter),
        `${first.id}: no queda alineada al gutter`,
      ).toBeLessThanOrEqual(1.5);
      expect(await page.evaluate(() => window.scrollX)).toBe(0);
      await expect(storyHeadingOf(page, first)).toBeInViewport();
    });

    // El penúltimo se alinea al inicio; el último no puede y queda entero al final de la lista.
    for (const story of [beforeLast, last])
      test(`at 390 px opening ${url}#${story.id} brings its card into the viewport`, async ({
        page,
      }) => {
        await page.setViewportSize({ width: 390, height: 844 });
        const response = await page.goto(`${url}#${story.id}`);
        expect(response?.status()).toBe(200);
        await expect(storyItemOf(page, story)).toHaveCount(1);
        const list = listLocatorOf(page, book);
        await expect(list).toHaveCount(1);
        const measure = () =>
          page.evaluate((id) => {
            const item = document.getElementById(id);
            const header = document.querySelector('header');
            const list = item?.parentElement;
            if (!item || !header || !list) return null;
            const rect = item.getBoundingClientRect();
            return {
              left: rect.left,
              right: rect.right,
              top: rect.top,
              headerBottom: header.getBoundingClientRect().bottom,
              innerHeight: window.innerHeight,
              clientWidth: document.documentElement.clientWidth,
              listScrollLeft: list.scrollLeft,
              listMax: list.scrollWidth - list.clientWidth,
              scrollX: window.scrollX,
              scrollY: window.scrollY,
              // Donde tiene que quedar la página: el relato justo bajo la cabecera, o el final.
              verticalOffBy: Math.abs(
                window.scrollY -
                  Math.min(
                    Math.max(rect.top + window.scrollY - header.getBoundingClientRect().height, 0),
                    document.documentElement.scrollHeight - window.innerHeight,
                  ),
              ),
            };
          }, story.id);
        const gutter = gutterOf(390);
        const isLast = story.id === last.id;
        // html lleva scroll-behavior: smooth: se espera a que la página termine de bajar.
        await expect
          .poll(async () => Math.round((await measure())?.verticalOffBy ?? Number.NaN), {
            message: `${story.id}: la página no baja hasta el relato, justo bajo la cabecera`,
          })
          .toBeLessThanOrEqual(2);
        await expect
          .poll(
            async () => {
              const result = await measure();
              if (!result) return Number.NaN;
              return Math.round(
                isLast
                  ? Math.abs(result.right - (result.clientWidth - gutter))
                  : Math.abs(result.left - gutter),
              );
            },
            { message: `${story.id}: su tarjeta no se alinea en el carrusel` },
          )
          .toBeLessThanOrEqual(1);
        const result = await measure();
        if (!result) throw new Error(`${story.id}: sin tarjeta`);
        // La lista se ha movido de lado y la página, no.
        expect(result.listScrollLeft, `${story.id}: la lista no se ha desplazado`).toBeGreaterThan(
          0,
        );
        if (isLast) expect(Math.abs(result.listScrollLeft - result.listMax)).toBeLessThanOrEqual(1);
        expect(result.scrollX).toBe(0);
        // La tarjeta, entera en horizontal y bajo la cabecera, dentro de la pantalla.
        expect(result.left, `${story.id}: se sale por la izquierda`).toBeGreaterThanOrEqual(0);
        expect(result.right, `${story.id}: se sale por la derecha`).toBeLessThanOrEqual(
          result.clientWidth,
        );
        expect(result.scrollY, `${story.id}: la página no ha bajado`).toBeGreaterThan(0);
        expect(result.top, `${story.id}: la cabecera la tapa`).toBeGreaterThanOrEqual(
          result.headerBottom - 1,
        );
        expect(result.top, `${story.id}: queda fuera de la pantalla`).toBeLessThan(
          result.innerHeight - 40,
        );
        await expect(storyHeadingOf(page, story)).toBeInViewport();
      });
  });

  test.describe(`story list from 42rem on ${url}`, () => {
    // 672 px es justo 42rem: el corte lo excluye y ya no hay carrusel.
    for (const width of [1440, 672])
      test(`at ${width} px the list does not scroll sideways and keeps the alternating rows`, async ({
        page,
      }) => {
        await page.setViewportSize({ width, height: 900 });
        await openStories(page, url, book);
        await page.evaluate(() => document.fonts.ready.then(() => undefined));
        const carousel = await carouselOf(page, book);
        expect(carousel).not.toBeNull();
        if (!carousel) return;
        expect(carousel.list.scrollWidth, `${width} px`).toBeLessThanOrEqual(
          carousel.list.clientWidth,
        );
        expect(carousel.list.scrollSnapType, `${width} px`).toBe('none');
        expect(carousel.list.gridAutoFlow === 'column' && carousel.list.display === 'grid').toBe(
          false,
        );
        expect(carousel.cards.map(({ snapAlign }) => snapAlign)).toEqual(ofBook.map(() => 'none'));
        // Los estilos de tarjeta del carrusel no se escapan del corte: ni borde alrededor ni fondo.
        for (const entry of carousel.cards) {
          expect(
            entry.frame,
            `${entry.id} a ${width} px: sigue siendo una tarjeta con borde`,
          ).toBeNull();
          expect(
            isColor(entry.liBackground, carouselColors.cardBackground),
            `${entry.id} a ${width} px: fondo de tarjeta ${entry.liBackground}`,
          ).toBe(false);
        }
        await expectStoryRows(page, book);
      });
  });
}

// «La mujer» (Lamentos, 07) es el único relato con cursiva en la sinopsis: *Susurros de terror*
// sale en <em>, sin los asteriscos, y en cursiva de verdad.
test.describe('the synopsis of «La mujer» on /lamentos-de-terror/', () => {
  const lamentos = books.find(({ id }) => id === 'lamentos-de-terror');
  const laMujer = stories.find(({ id }) => id === 'la-mujer');

  test('shows Susurros de terror inside <em>, in italics and without asterisks', async ({
    page,
  }) => {
    if (!lamentos || !laMujer) throw new Error('Faltan Lamentos o «La mujer»');
    await openStories(page, bookPath(lamentos), lamentos);
    const synopsis = storySynopsisLocatorOf(page, laMujer);
    await expect(synopsis, 'no está la sinopsis de «La mujer» sin asteriscos').toHaveCount(1);
    await expect(synopsis).toHaveText(storySynopsisOf(laMujer));
    expect(await synopsis.evaluate((element) => element.tagName)).toBe('P');
    const em = synopsis.locator('em');
    await expect(em).toHaveCount(1);
    await expect(em).toHaveText('Susurros de terror');
    expect((await stylesOf(em, ['font-style']))['font-style']).toBe('italic');
    expect(await synopsis.textContent()).not.toContain('*');
    // Y el titular de «La mujer» no se contagia de la cursiva.
    await expect(storyHeadingOf(page, laMujer).locator('em')).toHaveCount(0);
  });

  test('is already in the served HTML with <em>Susurros de terror</em>', async ({ request }) => {
    if (!lamentos) throw new Error('Faltan Lamentos');
    const html = await (await request.get(bookPath(lamentos))).text();
    const item = html.match(/<li\b[^>]*\sid="la-mujer"[^>]*>([\s\S]*?)<\/li>/i)?.[1];
    expect(item, 'no hay <li id="la-mujer">').toBeDefined();
    expect(item ?? '').toMatch(/<em\b[^>]*>Susurros de terror<\/em>/);
    expect(textNodesOf(item ?? '').filter((text) => text.includes('*'))).toEqual([]);
  });
});

test.describe(`${template}: stories from getStoriesByBook in MediaBlock story`, () => {
  test('gets the stories with getStoriesByBook and paints them as <MediaBlock variant="story"> in an <ol> after the premise', () => {
    const source = readTemplate();
    expect(source).toMatch(
      /import\s*\{[^}]*\bgetStoriesByBook\b[^}]*\}\s*from\s*['"][./]*lib\/stories(\.ts)?['"]/,
    );
    expect(source).toMatch(/getStoriesByBook\(\s*[\w.]*\bid\s*\)/);
    // El orden ya lo da getStoriesByBook: la plantilla no vuelve a leer ni a ordenar los relatos.
    expect(source).not.toMatch(/getCollection\(\s*['"]stories['"]/);
    expect(source).not.toMatch(/\.sort\(/);
    const markup = source.replace(/^---[\s\S]*?\n---/, '');
    const premiseUsage = markup.search(
      /<MediaBlock\b[^>]*?\bvariant=(?:"premise"|\{\s*['"]premise['"]\s*\})/,
    );
    const storyUsage = markup.search(
      /<MediaBlock\b[^>]*?\bvariant=(?:"story"|\{\s*['"]story['"]\s*\})/,
    );
    expect(storyUsage, 'no hay <MediaBlock variant="story">').toBeGreaterThan(premiseUsage);
    const list = markup.search(/<ol\b/);
    expect(list, 'no hay <ol>').toBeGreaterThan(premiseUsage);
    expect(storyUsage).toBeGreaterThan(list);
  });

  test('names no story: no id, title, synopsis, alt or image path of the stories in the template or in MediaBlock', () => {
    for (const file of [template, mediaBlockComponent]) {
      const source = readFileSync(path.join(root, file), 'utf8');
      const storyTexts = stories.flatMap(({ id, data }) => [
        id,
        data.title,
        data.synopsis,
        data.alt,
      ]);
      expect(
        storyTexts.filter((text) => source.includes(text)),
        file,
      ).toEqual([]);
    }
  });
});

// Flechas y contador del carrusel (docs/specs/003-libro.md, tarea 9 del plan; frontend.md,
// «Carrusel, marcado» y «Carrusel de relatos en móvil»): bajo la lista, como .story-pager del
// mockup, un botón anterior, el contador «01 / 10» y un botón siguiente, con los iconos SVG del
// mockup, botones de 2.75rem y las etiquetas accesibles de ui.json (carousel). El marcado está en el
// HTML pero oculto; un script de la página lo muestra solo por debajo de 42rem. El script calcula el
// índice con scrollLeft y el paso entre tarjetas, escribe el contador a dos cifras al deslizar y al
// pulsar, mueve una tarjeta con scrollBy (smooth salvo con prefers-reduced-motion) y desactiva la
// flecha del extremo. Sin JavaScript, flechas y contador no aparecen. El total es el número de
// relatos del libro. Las pruebas con JavaScript corren en mobile y desktop (cambian la ventana con
// setViewportSize antes de abrir la página); las de sin JavaScript, en los proyectos -no-js.

// Medidas del mockup (.story-pager, .pager-button y .pager-count), en px con 1rem = 16 px.
const pagerButtonSize = 2.75 * 16;
const pagerGap = 1.1 * 16;
const pagerMarginTop = 0.1 * 16;
const pagerCountMinWidth = 4.75 * 16;
const pagerCountSize = 1.4 * 16;
const pagerColors = {
  // Borde de .pager-button: #c0757b54
  buttonBorder: [0xc0, 0x75, 0x7b, 0x54 / 255],
} as const satisfies Record<string, Rgba>;
// Iconos de .pager-button del mockup: viewBox 0 0 16 16 y un trazo de 1.5 con currentColor.
const pagerIcons = { previous: 'M10 3 5 8l5 5', next: 'm6 3 5 5-5 5' } as const;
type PagerDirection = keyof typeof pagerIcons;

const twoDigits = (value: number) => String(value).padStart(2, '0');
const counterTextOf = (current: number, total: number) =>
  `${twoDigits(current)} / ${twoDigits(total)}`;
// Cualquier contador del carrusel: dos cifras, barra y dos cifras.
const counterPattern = /^\s*\d{2}\s*\/\s*\d{2}\s*$/;

// getByRole se salta lo oculto: con includeHidden encuentra también las flechas sin mostrar.
const pagerButtonOf = (page: Page, direction: PagerDirection, includeHidden = false) =>
  mainOf(page).getByRole('button', { name: ui.carousel[direction], exact: true, includeHidden });
const pagerCounterOf = (page: Page) => mainOf(page).getByText(counterPattern);

const skipWithoutJs = () => test.skip(!isJsProject(), 'sin JavaScript no hay flechas ni contador');
const skipWithJs = () =>
  test.skip(isJsProject(), 'con JavaScript el script muestra las flechas por debajo de 42rem');

// Ventana de 390 × 844 (o `width`), la página abierta, la lista a la vista y las flechas visibles.
const openPager = async (page: Page, url: string, book: Book, width = 390) => {
  const list = await openCarousel(page, url, book, width);
  const previous = pagerButtonOf(page, 'previous');
  const next = pagerButtonOf(page, 'next');
  await expect(next, 'el script no muestra la flecha siguiente').toBeVisible();
  await expect(previous, 'el script no muestra la flecha anterior').toBeVisible();
  return { list, previous, next, counter: pagerCounterOf(page) };
};

// Paso entre dos tarjetas y recorrido máximo de la lista, medidos en la página.
const listStepOf = (list: Locator) =>
  list.evaluate((element) => {
    const [first, second] = [...element.children] as HTMLElement[];
    return {
      step: (second?.offsetLeft ?? 0) - (first?.offsetLeft ?? 0),
      max: element.scrollWidth - element.clientWidth,
    };
  });

const isNativelyDisabled = (button: Locator) =>
  button.evaluate((element) => (element as HTMLButtonElement).disabled);

// El elemento recibe el foco si se le pide: lo oculto (hidden o display none) no lo recibe.
const takesFocus = (locator: Locator) =>
  locator.evaluate((element) => {
    (element as HTMLElement).focus();
    const focused = document.activeElement === element;
    (element as HTMLElement).blur();
    return focused;
  });

// Guarda cada scrollLeft que la lista anuncia en sus eventos scroll a partir de ahora.
const recordListScroll = (list: Locator) =>
  list.evaluate((element) => {
    const target = element as HTMLElement & { recordedScroll?: number[] };
    target.recordedScroll = [];
    element.addEventListener('scroll', () => target.recordedScroll?.push(element.scrollLeft), {
      passive: true,
    });
  });
const recordedScrollOf = (list: Locator) =>
  list.evaluate(
    (element) => (element as HTMLElement & { recordedScroll?: number[] }).recordedScroll ?? [],
  );

// Espera a que el script haya corrido: carga completa y dos fotogramas.
const afterScripts = async (page: Page) => {
  await page.waitForLoadState('load');
  await page.evaluate(
    () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      ),
  );
};

// Errores de JavaScript de la página a partir de ahora: el script no puede romper al cambiar de
// ventana ni con la lista en vertical (en escritorio el paso entre tarjetas es 0).
const collectPageErrors = (page: Page) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  return errors;
};

// Los números de dos cifras del contador que van en su propio elemento, con su color.
const counterNumbersOf = (counter: Locator) =>
  counter.evaluate((element) =>
    [...element.querySelectorAll('*')]
      .filter((node) => /^\d{2}$/.test((node.textContent ?? '').trim()))
      .map((node) => ({
        text: (node.textContent ?? '').trim(),
        color: getComputedStyle(node).color,
      })),
  );
const roseNumbersOf = async (counter: Locator) =>
  (await counterNumbersOf(counter))
    .filter(({ color }) => isColor(color, colors.rose))
    .map(({ text }) => text);

// Guarda cada texto distinto que muestra el contador a partir de ahora.
const recordCounter = (counter: Locator) =>
  counter.evaluate((element) => {
    const target = element as HTMLElement & { seenTexts?: string[] };
    target.seenTexts = [];
    const note = () => {
      const text = (element.textContent ?? '').replace(/\s+/g, ' ').trim();
      if (target.seenTexts?.at(-1) !== text) target.seenTexts?.push(text);
    };
    new MutationObserver(note).observe(element, {
      childList: true,
      characterData: true,
      subtree: true,
    });
  });
const recordedCounterOf = (counter: Locator) =>
  counter.evaluate(
    (element) => (element as HTMLElement & { seenTexts?: string[] }).seenTexts ?? [],
  );
const counterNumberOf = (text: string) => Number(/^\s*(\d{2})/.exec(text)?.[1] ?? Number.NaN);

test.describe('carousel arrow labels used by these tests', () => {
  test('come from ui.json: two different texts for the previous and the next arrow', () => {
    expect(ui.carousel).toEqual({ previous: 'Relato anterior', next: 'Relato siguiente' });
    expect(ui.carousel.previous).not.toBe(ui.carousel.next);
    // El total del contador es el número de relatos: el de la ficha y el de la colección.
    for (const book of books)
      expect(storiesOfBook(book, stories)).toHaveLength(book.data.details.stories);
    expect(books.map((book) => counterTextOf(1, storiesOfBook(book, stories).length))).toEqual([
      '01 / 10',
      '01 / 07',
    ]);
  });
});

for (const book of books) {
  const url = bookPath(book);
  const ofBook = storiesOfBook(book, stories);
  const total = ofBook.length;
  const last = ofBook.at(-1);
  const beforeLast = ofBook.at(-2);
  if (!last || !beforeLast) throw new Error(`${book.id} no tiene relatos suficientes`);

  test.describe(`story carousel arrows and counter at 390 px on ${url}`, () => {
    test(`shows two arrow buttons named from ui.json and the counter «${counterTextOf(1, total)}» below the list`, async ({
      page,
    }) => {
      skipWithoutJs();
      const { previous, next, counter } = await openPager(page, url, book);
      // Solo las dos flechas: ningún otro botón visible en main.
      await expect(mainOf(page).locator('button:visible')).toHaveCount(2);
      await expect(previous).toHaveCount(1);
      await expect(next).toHaveCount(1);
      await expect(counter).toHaveCount(1);
      await expect(counter).toBeVisible();
      await expect(counter).toHaveText(counterTextOf(1, total));
      for (const [direction, button] of [
        ['previous', previous],
        ['next', next],
      ] as const) {
        const label = `flecha ${direction}`;
        await expect(button, label).toHaveAttribute('type', 'button');
        await expect(button, label).toHaveAccessibleName(ui.carousel[direction]);
        // Solo el icono: ningún texto visible dentro del botón.
        expect((await button.innerText()).trim(), `${label}: texto visible`).toBe('');
        // El icono del mockup, decorativo.
        const icon = await button.evaluate((element) => {
          const svgs = element.querySelectorAll('svg');
          const svg = svgs[0];
          const paths = svg ? [...svg.querySelectorAll('path')] : [];
          return {
            count: svgs.length,
            ariaHidden: svg?.getAttribute('aria-hidden') ?? null,
            viewBox: svg?.getAttribute('viewBox') ?? null,
            paths: paths.map((path) => (path.getAttribute('d') ?? '').replace(/\s+/g, ' ').trim()),
          };
        });
        expect(icon.count, `${label}: iconos`).toBe(1);
        expect(icon.ariaHidden, `${label}: el icono no es decorativo`).toBe('true');
        expect(icon.viewBox, label).toBe('0 0 16 16');
        expect(icon.paths, `${label}: trazo del icono`).toEqual([pagerIcons[direction]]);
      }
      // En el orden del documento: la lista, la flecha anterior, el contador y la siguiente,
      // todo fuera de la lista.
      const order = await page.evaluate(
        ({ firstId, previousLabel, nextLabel }) => {
          const list = document.getElementById(firstId)?.parentElement;
          const buttons = [...document.querySelectorAll('main button')];
          const previousButton = buttons.find(
            (button) => button.getAttribute('aria-label') === previousLabel,
          );
          const nextButton = buttons.find(
            (button) => button.getAttribute('aria-label') === nextLabel,
          );
          const counter = [...document.querySelectorAll('main *')].find(
            (element) =>
              /^\d{2} \/ \d{2}$/.test((element.textContent ?? '').replace(/\s+/g, ' ').trim()) &&
              ![...element.children].some((child) =>
                /^\d{2} \/ \d{2}$/.test((child.textContent ?? '').replace(/\s+/g, ' ').trim()),
              ),
          );
          if (!list || !previousButton || !nextButton || !counter) return null;
          const follows = (a: Node, b: Node) =>
            !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
          return {
            insideList: [previousButton, nextButton, counter].some((node) => list.contains(node)),
            listThenPrevious: follows(list, previousButton),
            previousThenCounter: follows(previousButton, counter),
            counterThenNext: follows(counter, nextButton),
          };
        },
        {
          firstId: ofBook[0]?.id ?? '',
          previousLabel: ui.carousel.previous,
          nextLabel: ui.carousel.next,
        },
      );
      expect(order).toEqual({
        insideList: false,
        listThenPrevious: true,
        previousThenCounter: true,
        counterThenNext: true,
      });
    });

    test('lays out the pager like .story-pager: previous, counter and next in a centred row just below the list', async ({
      page,
    }) => {
      skipWithoutJs();
      const { list, previous, next, counter } = await openPager(page, url, book);
      await next.scrollIntoViewIfNeeded();
      const [listBox, previousBox, counterBox, nextBox] = await Promise.all(
        [list, previous, counter, next].map((locator) => locator.boundingBox()),
      );
      if (!listBox || !previousBox || !counterBox || !nextBox) throw new Error('Sin cajas');
      const clientWidth = await page.evaluate(() => document.documentElement.clientWidth);
      // En una fila: los tres centrados en la misma línea.
      const middle = (box: { y: number; height: number }) => box.y + box.height / 2;
      expect(
        Math.abs(middle(counterBox) - middle(previousBox)),
        'contador fuera de la fila',
      ).toBeLessThanOrEqual(1);
      expect(
        Math.abs(middle(nextBox) - middle(previousBox)),
        'flechas a distinta altura',
      ).toBeLessThanOrEqual(1);
      // Anterior a la izquierda y siguiente a la derecha, a 1.1rem del contador.
      expect(
        Math.abs(counterBox.x - (previousBox.x + previousBox.width) - pagerGap),
        `separación entre la flecha anterior y el contador (${counterBox.x - previousBox.x - previousBox.width})`,
      ).toBeLessThanOrEqual(1);
      expect(
        Math.abs(nextBox.x - (counterBox.x + counterBox.width) - pagerGap),
        `separación entre el contador y la flecha siguiente (${nextBox.x - counterBox.x - counterBox.width})`,
      ).toBeLessThanOrEqual(1);
      // Centrados en la pantalla.
      const groupCentre = (previousBox.x + nextBox.x + nextBox.width) / 2;
      expect(Math.abs(groupCentre - clientWidth / 2), `centro ${groupCentre}`).toBeLessThanOrEqual(
        1,
      );
      // Justo debajo de la lista (margin-top .1rem, tras el relleno de abajo de la lista).
      const listBottom = listBox.y + listBox.height;
      expect(
        Math.abs(previousBox.y - listBottom - pagerMarginTop),
        `distancia entre la lista y las flechas (${previousBox.y - listBottom})`,
      ).toBeLessThanOrEqual(1.5);
      // Dentro de la pantalla y sin desplazar la página de lado.
      expect(previousBox.x).toBeGreaterThanOrEqual(0);
      expect(nextBox.x + nextBox.width).toBeLessThanOrEqual(clientWidth);
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
        ),
      ).toBe(true);
    });

    test('styles arrows and counter like .pager-button and .pager-count of the mockup', async ({
      page,
    }) => {
      skipWithoutJs();
      const { previous, next, counter } = await openPager(page, url, book);
      await page.evaluate(() => document.fonts.ready.then(() => undefined));
      for (const [direction, button] of [
        ['previous', previous],
        ['next', next],
      ] as const) {
        const label = `flecha ${direction}`;
        const box = await button.boundingBox();
        expect(
          Math.abs((box?.width ?? 0) - pagerButtonSize),
          `${label}: ancho ${box?.width}`,
        ).toBeLessThanOrEqual(0.5);
        expect(
          Math.abs((box?.height ?? 0) - pagerButtonSize),
          `${label}: alto ${box?.height}`,
        ).toBeLessThanOrEqual(0.5);
        const style = await stylesOf(button, [
          'border-top-width',
          'border-right-width',
          'border-bottom-width',
          'border-left-width',
          'border-top-style',
          'border-right-style',
          'border-bottom-style',
          'border-left-style',
          'border-top-color',
          'border-left-color',
          'background-color',
          'background-image',
          'color',
        ]);
        expect(
          ['top', 'right', 'bottom', 'left'].map((side) => style[`border-${side}-width`]),
          label,
        ).toEqual(['1px', '1px', '1px', '1px']);
        expect(
          ['top', 'right', 'bottom', 'left'].map((side) => style[`border-${side}-style`]),
          label,
        ).toEqual(['solid', 'solid', 'solid', 'solid']);
        expectColor(style['border-top-color'] ?? '', pagerColors.buttonBorder, `${label}: borde`);
        expectColor(style['border-left-color'] ?? '', pagerColors.buttonBorder, `${label}: borde`);
        // Sin fondo: background none.
        expect(parseColor(style['background-color'] ?? '')?.[3], `${label}: fondo`).toBe(0);
        expect(style['background-image'], `${label}: fondo`).toBe('none');
        expectColor(style.color ?? '', colors.paper, `${label}: color`);
        // El icono, de 16 × 16, en el centro del botón y con el trazo en el color del botón.
        const svg = button.locator('svg');
        const svgBox = await svg.boundingBox();
        if (!box || !svgBox) throw new Error(`${label}: sin caja`);
        expect(Math.abs(svgBox.width - 16), `${label}: ancho del icono`).toBeLessThanOrEqual(0.5);
        expect(Math.abs(svgBox.height - 16), `${label}: alto del icono`).toBeLessThanOrEqual(0.5);
        expect(
          Math.abs(svgBox.x + svgBox.width / 2 - (box.x + box.width / 2)),
          `${label}: icono descentrado en horizontal`,
        ).toBeLessThanOrEqual(1);
        expect(
          Math.abs(svgBox.y + svgBox.height / 2 - (box.y + box.height / 2)),
          `${label}: icono descentrado en vertical`,
        ).toBeLessThanOrEqual(1);
        const stroke = await stylesOf(svg.locator('path'), ['stroke', 'stroke-width', 'fill']);
        expectColor(stroke.stroke ?? '', colors.paper, `${label}: trazo del icono`);
        expectPx(stroke['stroke-width'] ?? '', 1.5, `${label}: grosor del trazo`);
        expect(stroke.fill, `${label}: relleno del icono`).toBe('none');
      }
      // La flecha desactivada se atenúa (.35) y la activa no.
      expect(Number((await stylesOf(previous, ['opacity'])).opacity)).toBeCloseTo(0.35, 2);
      expect(Number((await stylesOf(next, ['opacity'])).opacity)).toBe(1);
      // El contador: serif de 1.4rem en muted, cifras tabulares, centrado y de 4.75rem como mínimo.
      const count = await stylesOf(counter, [
        'color',
        'font-family',
        'font-size',
        'font-weight',
        'font-variant-numeric',
        'text-align',
        'min-width',
      ]);
      expectColor(count.color ?? '', colors.muted, 'color del contador');
      expect(count['font-family'], 'tipografía del contador').toMatch(/^"?Instrument Serif"?/);
      expectPx(count['font-size'] ?? '', pagerCountSize, 'tamaño del contador', 0.1);
      expect(count['font-weight']).toBe('400');
      expect(count['font-variant-numeric']).toContain('tabular-nums');
      expect(count['font-variant-numeric']).toContain('lining-nums');
      expect(count['text-align']).toBe('center');
      expect((await counter.boundingBox())?.width ?? 0).toBeGreaterThanOrEqual(
        pagerCountMinWidth - 0.5,
      );
      // La tarjeta actual, en rosa; la barra y el total, en muted.
      const current = await counter.evaluate((element) => {
        const child = [...element.querySelectorAll('*')].find(
          (node) => (node.textContent ?? '').trim() === '01',
        );
        return child ? getComputedStyle(child).color : null;
      });
      expect(current, 'el número actual no va en su propio elemento').not.toBeNull();
      expectColor(current ?? '', colors.rose, 'color del número actual');
    });

    test('on load the previous arrow is disabled and the next one is enabled', async ({ page }) => {
      skipWithoutJs();
      const { list, previous, next, counter } = await openPager(page, url, book);
      await afterScripts(page);
      await expect(counter).toHaveText(counterTextOf(1, total));
      await expect(previous).toBeDisabled();
      expect(await isNativelyDisabled(previous), 'la flecha anterior no lleva disabled').toBe(true);
      await expect(next).toBeEnabled();
      expect(await isNativelyDisabled(next)).toBe(false);
      await expect(next).not.toHaveAttribute('aria-disabled', 'true');
      expect(await listScrollLeftOf(list)).toBe(0);
    });

    test('the next arrow moves one card and sets the counter to 02; the previous arrow goes back to 01', async ({
      page,
    }) => {
      skipWithoutJs();
      const { list, previous, next, counter } = await openPager(page, url, book);
      const { step } = await listStepOf(list);
      expect(step, 'la lista no es un carrusel').toBeGreaterThan(100);
      await next.scrollIntoViewIfNeeded();
      const before = await page.evaluate(() => ({ x: window.scrollX, y: window.scrollY }));
      await next.click();
      await expect(counter).toHaveText(counterTextOf(2, total));
      const moved = await settledScrollLeftOf(list);
      expect(
        Math.abs(moved - step),
        `scrollLeft ${moved}: no avanza una tarjeta (${step})`,
      ).toBeLessThanOrEqual(1.5);
      // La segunda tarjeta queda alineada al gutter; la página no se mueve.
      const second = await storyItemOf(page, ofBook[1] as Story).boundingBox();
      expect(
        Math.abs((second?.x ?? Number.NaN) - gutterOf(390)),
        `${ofBook[1]?.id}: no queda alineada`,
      ).toBeLessThanOrEqual(1.5);
      const after = await page.evaluate(() => ({ x: window.scrollX, y: window.scrollY }));
      expect(after.x).toBe(0);
      expect(Math.abs(after.y - before.y), 'pulsar la flecha mueve la página').toBeLessThanOrEqual(
        1,
      );
      await expect(previous).toBeEnabled();
      await expect(next).toBeEnabled();
      // El número actual sigue en su elemento rosa: el script no reescribe el contador entero
      // (perdería el color) ni deja el 01.
      expect(await roseNumbersOf(counter), 'el número rosa no pasa a 02').toEqual(['02']);
      // Y de vuelta.
      await previous.click();
      await expect(counter).toHaveText(counterTextOf(1, total));
      expect(
        await settledScrollLeftOf(list),
        'la flecha anterior no vuelve al principio',
      ).toBeLessThanOrEqual(0.5);
      await expect(previous).toBeDisabled();
      await expect(next).toBeEnabled();
    });

    test('sliding the list (programmatically or with the wheel) updates the counter to the card in view', async ({
      page,
    }) => {
      skipWithoutJs();
      const { list, previous, next, counter } = await openPager(page, url, book);
      const { step } = await listStepOf(list);
      const slideTo = (left: number) =>
        list.evaluate((element, value) => {
          element.scrollLeft = value;
        }, left);
      // Hasta la tercera tarjeta.
      await slideTo(2 * step);
      await expect(counter).toHaveText(counterTextOf(3, total));
      await expect(previous).toBeEnabled();
      await expect(next).toBeEnabled();
      // Entre dos tarjetas el ajuste la deja en una: 1.3 pasos acaba en la segunda.
      await slideTo(1.3 * step);
      await settledScrollLeftOf(list);
      await expect(counter).toHaveText(counterTextOf(2, total));
      // De vuelta al principio: 01 y la flecha anterior desactivada otra vez.
      await slideTo(0);
      await expect(counter).toHaveText(counterTextOf(1, total));
      await expect(previous).toBeDisabled();
      // Con la rueda sobre la lista (el gesto del usuario): el contador sigue a la tarjeta.
      const firstBox = await storyItemOf(page, ofBook[0] as Story).boundingBox();
      if (!firstBox) throw new Error('Sin la primera tarjeta');
      await page.mouse.move(firstBox.x + firstBox.width / 2, firstBox.y + firstBox.height / 3);
      await page.mouse.wheel(step * 2, 0);
      const settled = await settledScrollLeftOf(list);
      const index = Math.round(settled / step);
      expect(index, `la rueda no desplaza la lista (${settled})`).toBeGreaterThan(0);
      await expect(counter).toHaveText(counterTextOf(index + 1, total));
      await expect(previous).toBeEnabled();
    });

    // «Al deslizar» es mientras la lista se mueve (scroll con requestAnimationFrame), no solo al
    // pararse: un script que escuchara scrollend o esperase con un temporizador saltaría de 01 a 04.
    test('the counter follows the list while it slides, card by card, not only when it stops', async ({
      page,
    }) => {
      skipWithoutJs();
      await page.emulateMedia({ reducedMotion: 'no-preference' });
      const { list, counter } = await openPager(page, url, book);
      const { step } = await listStepOf(list);
      const target = 3;
      await recordCounter(counter);
      await list.evaluate(
        (element, left) => element.scrollTo({ left, behavior: 'smooth' }),
        target * step,
      );
      await expect(counter).toHaveText(counterTextOf(target + 1, total));
      await settledScrollLeftOf(list);
      const seen = await recordedCounterOf(counter);
      expect(seen.at(-1)).toBe(counterTextOf(target + 1, total));
      // Pasa por las tarjetas de en medio, en orden y sin volver atrás.
      const numbers = seen.map(counterNumberOf);
      expect(numbers, `el contador solo cambia al pararse (${seen.join(' → ')})`).toContain(2);
      expect(numbers, `el contador solo cambia al pararse (${seen.join(' → ')})`).toContain(3);
      expect(
        numbers.every((value, position) => position === 0 || value > (numbers[position - 1] ?? 0)),
        `el contador va y viene (${seen.join(' → ')})`,
      ).toBe(true);
      for (const text of seen) expect(text).toMatch(counterPattern);
    });

    // El paso entre tarjetas depende del ancho: se mide cada vez, no una sola al cargar.
    test('measures the step again when the window changes width below 42rem', async ({ page }) => {
      skipWithoutJs();
      await page.emulateMedia({ reducedMotion: 'reduce' });
      const errors = collectPageErrors(page);
      const { list, previous, next, counter } = await openPager(page, url, book);
      const { step: narrow } = await listStepOf(list);
      await page.setViewportSize({ width: 640, height: 844 });
      await expect
        .poll(async () => (await listStepOf(list)).step, 'la tarjeta no crece con la ventana')
        .toBeGreaterThan(narrow + 50);
      const { step } = await listStepOf(list);
      await expect(next).toBeVisible();
      // Deslizada hasta la tercera tarjeta con el paso nuevo.
      await list.evaluate((element, left) => {
        element.scrollLeft = left;
      }, 2 * step);
      await settledScrollLeftOf(list);
      await expect(counter).toHaveText(counterTextOf(3, total));
      // Y una flecha mueve una tarjeta del ancho nuevo.
      await next.click();
      await expect(counter).toHaveText(counterTextOf(4, total));
      expect(
        Math.abs((await settledScrollLeftOf(list)) - 3 * step),
        'la flecha no avanza una tarjeta del ancho nuevo',
      ).toBeLessThanOrEqual(1.5);
      await previous.click();
      await expect(counter).toHaveText(counterTextOf(3, total));
      expect(errors).toEqual([]);
    });

    // Deslizar con el teclado (la lista enfocada y las flechas del teclado) también es deslizar.
    test('sliding the focused list with the keyboard updates the counter and the arrows', async ({
      page,
    }) => {
      skipWithoutJs();
      const { list, previous, next, counter } = await openPager(page, url, book);
      await list.focus();
      await page.keyboard.press('ArrowRight');
      await settledScrollLeftOf(list);
      await expect(counter).toHaveText(counterTextOf(2, total));
      await expect(previous).toBeEnabled();
      await expect(next).toBeEnabled();
      await page.keyboard.press('ArrowLeft');
      await settledScrollLeftOf(list);
      await expect(counter).toHaveText(counterTextOf(1, total));
      await expect(previous).toBeDisabled();
    });

    test('at the last card the counter shows the total and the next arrow is disabled', async ({
      page,
    }) => {
      skipWithoutJs();
      const { list, previous, next, counter } = await openPager(page, url, book);
      await list.evaluate((element) => {
        element.scrollLeft = element.scrollWidth;
      });
      await expect(counter).toHaveText(counterTextOf(total, total));
      const { max } = await listStepOf(list);
      expect(Math.abs((await settledScrollLeftOf(list)) - max)).toBeLessThanOrEqual(1);
      await expect(next).toBeDisabled();
      expect(await isNativelyDisabled(next), 'la flecha siguiente no lleva disabled').toBe(true);
      await expect(previous).toBeEnabled();
      // La anterior lleva al penúltimo y reactiva la siguiente.
      await previous.click();
      await expect(counter).toHaveText(counterTextOf(total - 1, total));
      await expect(next).toBeEnabled();
      await expect(previous).toBeEnabled();
    });

    test('walking with the arrows visits every card once, in order, and stops at both ends', async ({
      page,
    }) => {
      skipWithoutJs();
      // Sin animación, para que cada pulsación termine antes de la siguiente.
      await page.emulateMedia({ reducedMotion: 'reduce' });
      const { list, previous, next, counter } = await openPager(page, url, book);
      const { max } = await listStepOf(list);
      for (let card = 2; card <= total; card += 1) {
        await next.click();
        await expect(counter, `tras ${card - 1} pulsaciones`).toHaveText(
          counterTextOf(card, total),
        );
        await settledScrollLeftOf(list);
      }
      await expect(next).toBeDisabled();
      expect(
        Math.abs((await listScrollLeftOf(list)) - max),
        'no llega al final',
      ).toBeLessThanOrEqual(1);
      // La última tarjeta, entera y a la vista.
      const lastBox = await storyItemOf(page, last).boundingBox();
      const clientWidth = await page.evaluate(() => document.documentElement.clientWidth);
      expect(lastBox?.x ?? -1).toBeGreaterThanOrEqual(0);
      expect((lastBox?.x ?? 0) + (lastBox?.width ?? Infinity)).toBeLessThanOrEqual(clientWidth);
      for (let card = total - 1; card >= 1; card -= 1) {
        await previous.click();
        await expect(counter, `volviendo a ${card}`).toHaveText(counterTextOf(card, total));
        await settledScrollLeftOf(list);
      }
      await expect(previous).toBeDisabled();
      await expect(next).toBeEnabled();
      expect(await listScrollLeftOf(list)).toBeLessThanOrEqual(0.5);
    });

    test('with prefers-reduced-motion an arrow moves the list at once, without intermediate positions', async ({
      page,
    }) => {
      skipWithoutJs();
      await page.emulateMedia({ reducedMotion: 'reduce' });
      const { list, next, counter } = await openPager(page, url, book);
      const { step } = await listStepOf(list);
      await recordListScroll(list);
      await next.click();
      // scrollBy sin animación: la lista ya está en su sitio al volver del clic.
      expect(
        Math.abs((await listScrollLeftOf(list)) - step),
        'la lista se anima',
      ).toBeLessThanOrEqual(1.5);
      await settledScrollLeftOf(list);
      await expect(counter).toHaveText(counterTextOf(2, total));
      const positions = await recordedScrollOf(list);
      expect(positions.length, 'la lista no se ha movido').toBeGreaterThan(0);
      expect(
        positions.filter((left) => Math.abs(left - step) > 1.5),
        'posiciones intermedias con movimiento reducido',
      ).toEqual([]);
    });

    test('without reduced motion an arrow scrolls the list smoothly, through intermediate positions', async ({
      page,
    }) => {
      skipWithoutJs();
      await page.emulateMedia({ reducedMotion: 'no-preference' });
      const { list, next, counter } = await openPager(page, url, book);
      const { step } = await listStepOf(list);
      await recordListScroll(list);
      await next.click();
      await expect(counter).toHaveText(counterTextOf(2, total));
      const settled = await settledScrollLeftOf(list);
      expect(Math.abs(settled - step)).toBeLessThanOrEqual(1.5);
      const positions = await recordedScrollOf(list);
      expect(
        positions.filter((left) => left > 2 && left < step - 2).length,
        `sin posiciones intermedias: el desplazamiento no es suave (${positions.join(', ')})`,
      ).toBeGreaterThan(0);
    });

    for (const story of [beforeLast, last]) {
      const index = ofBook.indexOf(story);
      test(`opening ${url}#${story.id} shows «${counterTextOf(index + 1, total)}» in the counter`, async ({
        page,
      }) => {
        skipWithoutJs();
        await page.setViewportSize({ width: 390, height: 844 });
        const response = await page.goto(`${url}#${story.id}`);
        expect(response?.status()).toBe(200);
        const counter = pagerCounterOf(page);
        await expect(counter).toHaveText(counterTextOf(index + 1, total));
        await expect(pagerButtonOf(page, 'previous')).toBeEnabled();
        if (story === last) await expect(pagerButtonOf(page, 'next')).toBeDisabled();
        else await expect(pagerButtonOf(page, 'next')).toBeEnabled();
      });
    }

    test('the arrows are reached with Tab right after the list and work with Enter and Space', async ({
      page,
    }) => {
      skipWithoutJs();
      await page.emulateMedia({ reducedMotion: 'reduce' });
      const { list, previous, next, counter } = await openPager(page, url, book);
      await list.focus();
      // La flecha anterior está desactivada: Tab salta a la siguiente.
      await page.keyboard.press('Tab');
      await expect(next, 'Tab desde la lista no llega a la flecha siguiente').toBeFocused();
      const ring = await next.evaluate((element) => {
        const style = getComputedStyle(element);
        return {
          visible: element.matches(':focus-visible'),
          style: style.outlineStyle,
          width: style.outlineWidth,
        };
      });
      expect(ring.visible).toBe(true);
      expect(ring.style, 'la flecha enfocada no muestra el foco').not.toBe('none');
      expect(px(ring.width)).toBeGreaterThanOrEqual(1);
      await page.keyboard.press('Enter');
      await expect(counter).toHaveText(counterTextOf(2, total));
      await page.keyboard.press('Shift+Tab');
      await expect(previous, 'la flecha anterior activa no recibe el foco').toBeFocused();
      await page.keyboard.press('Space');
      await expect(counter).toHaveText(counterTextOf(1, total));
      await expect(previous).toBeDisabled();
    });

    test('each arrow measures at least 44 × 44 px and stays inside the viewport', async ({
      page,
    }) => {
      skipWithoutJs();
      const { previous, next } = await openPager(page, url, book);
      const clientWidth = await page.evaluate(() => document.documentElement.clientWidth);
      for (const button of [previous, next]) {
        await button.scrollIntoViewIfNeeded();
        const box = await button.boundingBox();
        if (!box) throw new Error('Sin caja');
        expect(box.width).toBeGreaterThanOrEqual(44);
        expect(box.height).toBeGreaterThanOrEqual(44);
        expect(box.x).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width).toBeLessThanOrEqual(clientWidth);
      }
    });

    test('has no serious or critical axe violations with the arrows shown, and names both buttons', async ({
      page,
    }) => {
      skipWithoutJs();
      await openPager(page, url, book);
      const results = await new AxeBuilder({ page }).include('main').analyze();
      expect(
        results.violations
          .filter(({ impact }) => impact === 'serious' || impact === 'critical')
          .flatMap(({ id, nodes }) => nodes.map((node) => `${id}: ${node.target.join(' ')}`)),
      ).toEqual([]);
      const named = results.passes
        .filter(({ id }) => id === 'button-name')
        .flatMap(({ nodes }) => nodes.map((node) => node.html));
      for (const label of [ui.carousel.previous, ui.carousel.next])
        expect(
          named.some((html) => html.includes(`aria-label="${label}"`)),
          `axe no comprueba el nombre de «${label}»`,
        ).toBe(true);
    });
  });

  test.describe(`story carousel arrows and counter around 42rem on ${url}`, () => {
    // 671 px está justo por debajo de 42rem: carrusel con flechas. 672 px ya no.
    test('shows the pager at 671 px and hides it at 672 px', async ({ page }) => {
      skipWithoutJs();
      await openPager(page, url, book, 671);
      await expect(pagerCounterOf(page)).toHaveText(counterTextOf(1, total));
      await page.setViewportSize({ width: 672, height: 844 });
      await openStories(page, url, book);
      await afterScripts(page);
      await expect(pagerButtonOf(page, 'previous', true)).toBeHidden();
      await expect(pagerButtonOf(page, 'next', true)).toBeHidden();
      await expect(pagerCounterOf(page)).toBeHidden();
    });

    test('follows the window when it crosses 42rem after loading', async ({ page }) => {
      skipWithoutJs();
      await page.emulateMedia({ reducedMotion: 'reduce' });
      const errors = collectPageErrors(page);
      // Abierta en móvil y llevada a escritorio: desaparecen; de vuelta a móvil, vuelven.
      await openPager(page, url, book);
      await page.setViewportSize({ width: 1440, height: 900 });
      await expect(pagerButtonOf(page, 'next', true)).toBeHidden();
      await expect(pagerButtonOf(page, 'previous', true)).toBeHidden();
      await expect(pagerCounterOf(page)).toBeHidden();
      await page.setViewportSize({ width: 390, height: 844 });
      await expect(pagerButtonOf(page, 'next')).toBeVisible();
      await expect(pagerCounterOf(page)).toBeVisible();
      // Abierta en escritorio y llevada a móvil: aparecen, en la primera tarjeta.
      await page.setViewportSize({ width: 1440, height: 900 });
      await openStories(page, url, book);
      await afterScripts(page);
      await expect(pagerButtonOf(page, 'next', true)).toBeHidden();
      await page.setViewportSize({ width: 390, height: 844 });
      await expect(pagerButtonOf(page, 'next')).toBeVisible();
      await expect(pagerButtonOf(page, 'previous')).toBeVisible();
      await expect(pagerButtonOf(page, 'previous')).toBeDisabled();
      await expect(pagerCounterOf(page)).toHaveText(counterTextOf(1, total));
      await expect(pagerCounterOf(page)).toBeVisible();
      // Y funcionan: el paso no se quedó en el de escritorio (0, la lista en vertical).
      const list = listLocatorOf(page, book);
      await list.scrollIntoViewIfNeeded();
      await pagerButtonOf(page, 'next').click();
      await expect(pagerCounterOf(page), 'la flecha no funciona tras pasar a móvil').toHaveText(
        counterTextOf(2, total),
      );
      await expect(pagerButtonOf(page, 'previous')).toBeEnabled();
      const { step } = await listStepOf(list);
      expect(
        Math.abs((await settledScrollLeftOf(list)) - step),
        'la flecha no avanza una tarjeta',
      ).toBeLessThanOrEqual(1.5);
      await list.evaluate((element, left) => {
        element.scrollLeft = left;
      }, 2 * step);
      await expect(pagerCounterOf(page)).toHaveText(counterTextOf(3, total));
      expect(errors, 'errores de JavaScript al cambiar de ventana').toEqual([]);
    });
  });

  test.describe(`story carousel arrows and counter hidden on ${url}`, () => {
    for (const width of [390, 1440])
      test(`at ${width} px without JavaScript the arrows and the counter are in the page but hidden and out of the tab order`, async ({
        page,
      }) => {
        skipWithJs();
        await page.setViewportSize({ width, height: 844 });
        await openStories(page, url, book);
        const previous = pagerButtonOf(page, 'previous', true);
        const next = pagerButtonOf(page, 'next', true);
        // El marcado está en el HTML: dos botones y el contador inicial.
        await expect(previous).toHaveCount(1);
        await expect(next).toHaveCount(1);
        await expect(pagerCounterOf(page)).toHaveCount(1);
        await expect(pagerCounterOf(page)).toHaveText(counterTextOf(1, total));
        // Pero no se ven ni reciben el foco (ni con opacity 0 ni fuera de la pantalla).
        await expect(previous).toBeHidden();
        await expect(next).toBeHidden();
        await expect(pagerCounterOf(page)).toBeHidden();
        expect(await takesFocus(previous), 'la flecha anterior oculta recibe el foco').toBe(false);
        expect(await takesFocus(next), 'la flecha siguiente oculta recibe el foco').toBe(false);
        await expect(mainOf(page).locator('button:visible')).toHaveCount(0);
      });

    test('at 1440 px, with or without JavaScript, the arrows and the counter are not visible nor focusable', async ({
      page,
    }) => {
      const errors = collectPageErrors(page);
      await page.setViewportSize({ width: 1440, height: 900 });
      await openStories(page, url, book);
      if (isJsProject()) await afterScripts(page);
      // Con la lista en vertical el script no rompe (el paso entre tarjetas es 0).
      expect(errors, 'errores de JavaScript a 1440 px').toEqual([]);
      const previous = pagerButtonOf(page, 'previous', true);
      const next = pagerButtonOf(page, 'next', true);
      await expect(previous).toHaveCount(1);
      await expect(next).toHaveCount(1);
      await expect(previous).toBeHidden();
      await expect(next).toBeHidden();
      await expect(pagerCounterOf(page)).toBeHidden();
      await expect(mainOf(page).locator('button:visible')).toHaveCount(0);
      expect(await takesFocus(previous)).toBe(false);
      expect(await takesFocus(next)).toBe(false);
      // Tab desde la lista sale sin pasar por las flechas.
      const list = listLocatorOf(page, book);
      await list.focus();
      await page.keyboard.press('Tab');
      const active = await page.evaluate(
        () => document.activeElement?.getAttribute('aria-label') ?? null,
      );
      expect([ui.carousel.previous, ui.carousel.next]).not.toContain(active);
    });
  });

  test.describe(`served HTML of the carousel pager on ${url} (no JavaScript involved)`, () => {
    test(`already contains, after the list, the two arrows with their icons and the counter «${counterTextOf(1, total)}»`, async ({
      request,
    }) => {
      const html = await (await request.get(url)).text();
      const main = html.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i)?.[1] ?? '';
      const firstAt = main.search(new RegExp(`<li\\b[^>]*\\sid="${ofBook[0]?.id ?? ''}"`));
      expect(firstAt, 'no está la lista de relatos').toBeGreaterThanOrEqual(0);
      const listEnd = main.indexOf('</ol>', firstAt);
      expect(listEnd).toBeGreaterThan(firstAt);
      const list = main.slice(firstAt, listEnd);
      expect(list, 'hay botones dentro de la lista').not.toMatch(/<button\b/i);
      const after = main.slice(listEnd);
      const buttons = [
        ...after.matchAll(/<button\b((?:[^>"']|"[^"]*"|'[^']*')*)>([\s\S]*?)<\/button>/gi),
      ]
        .map((match) => ({
          tag: `<button${match[1]}>`,
          inner: match[2] ?? '',
          start: match.index ?? 0,
          end: (match.index ?? 0) + match[0].length,
        }))
        .filter(({ tag }) =>
          [ui.carousel.previous, ui.carousel.next].includes(
            decodeEntities(attrOf(tag, 'aria-label') ?? ''),
          ),
        );
      expect(buttons.map(({ tag }) => decodeEntities(attrOf(tag, 'aria-label') ?? ''))).toEqual([
        ui.carousel.previous,
        ui.carousel.next,
      ]);
      for (const [index, button] of buttons.entries()) {
        const direction = index === 0 ? 'previous' : 'next';
        expect(attrOf(button.tag, 'type'), direction).toBe('button');
        const svg = tagsOf(button.inner, 'svg');
        expect(svg, `${direction}: icono`).toHaveLength(1);
        expect(attrOf(svg[0] ?? '', 'aria-hidden')).toBe('true');
        expect(
          tagsOf(button.inner, 'path').map((tag) =>
            (attrOf(tag, 'd') ?? '').replace(/\s+/g, ' ').trim(),
          ),
        ).toEqual([pagerIcons[direction]]);
        // Sin texto: el nombre lo da aria-label.
        expect(textNodesOf(button.inner)).toEqual([]);
      }
      // Entre las dos flechas, el contador de la primera tarjeta con el total del libro.
      const [first, second] = buttons;
      const between = decodeEntities(
        after.slice(first?.end ?? 0, second?.start ?? 0).replace(/<[^>]*>/g, ' '),
      )
        .replace(/\s+/g, ' ')
        .trim();
      expect(between).toBe(counterTextOf(1, total));
    });
  });
}

// Los textos de las flechas viven solo en ui.json: ningún archivo de src/ fuera de src/content/
// los copia (la prueba de la copia compilada comprueba además que salen de allí).
test.describe('carousel arrow labels only in ui.json', () => {
  test('no file of src/ outside src/content/ contains the arrow labels', () => {
    const files = listFiles(path.join(root, 'src')).filter(
      (file) =>
        !file.startsWith(path.join(root, 'src/content') + path.sep) &&
        /\.(astro|ts|tsx|js|mjs|css)$/.test(file),
    );
    expect(files.length).toBeGreaterThan(0);
    const copies = files.flatMap((file) => {
      const source = readFileSync(file, 'utf8');
      return [ui.carousel.previous, ui.carousel.next]
        .filter((label) => source.includes(label))
        .map((label) => `${path.relative(root, file)}: ${label}`);
    });
    expect(copies).toEqual([]);
  });
});

// Compila una copia con otras etiquetas para las flechas y un libro de un solo relato, y la sirve
// con page.route: las etiquetas salen de ui.json y el total, del número de relatos. Con una sola
// tarjeta no hay adónde moverse: el contador marca «01 / 01» y las dos flechas quedan desactivadas.
test.describe('carousel pager built from a copy with other labels and a one-story book', () => {
  test.describe.configure({ timeout: 240_000 });

  test('names the arrows from ui.json and counts the stories of each book', async ({ browser }) => {
    test.skip(test.info().project.name !== 'mobile', 'compila una sola vez, en mobile');
    const lamentos = books.find(({ id }) => id === 'lamentos-de-terror');
    const susurros = books.find(({ id }) => id === 'susurros-de-terror');
    if (!lamentos || !susurros) throw new Error('Faltan los libros');
    const [kept, ...removed] = storiesOfBook(lamentos, stories);
    if (!kept) throw new Error('Lamentos no tiene relatos');
    const dir = copyProject();
    try {
      const labels = {
        previous: 'Flecha de prueba & «antes»',
        next: 'Flecha de prueba & «después»',
      };
      writeUiInCopy(dir, { ...readUi(dir), carousel: labels });
      for (const story of removed)
        unlinkSync(path.join(dir, 'src/content/stories', `${story.id}.md`));
      const bookFile = path.join(booksDir(dir), `${lamentos.id}.yaml`);
      const source = readFileSync(bookFile, 'utf8');
      expect(source).toMatch(/^ {2}stories: 7$/m);
      writeFileSync(bookFile, source.replace(/^ {2}stories: 7$/m, '  stories: 1'));
      const result = buildCopy(dir);
      expect(result.status, result.output).toBe(0);

      const baseURL = test.info().project.use.baseURL ?? 'http://localhost:4321';
      const context = await browser.newContext({ viewport: { width: 390, height: 844 }, baseURL });
      try {
        await context.route(`${baseURL}/**`, async (route) => {
          const { pathname } = new URL(route.request().url());
          let file = path.join(result.outDir, decodeURIComponent(pathname));
          if (pathname.endsWith('/')) file = path.join(file, 'index.html');
          if (!existsSync(file)) return route.fulfill({ status: 404, body: 'Not found' });
          return route.fulfill({ path: file });
        });
        const page = await context.newPage();
        page.setDefaultTimeout(10_000);

        // Susurros: las etiquetas nuevas y sus diez relatos.
        expect((await page.goto(bookPath(susurros)))?.status()).toBe(200);
        const previous = mainOf(page).getByRole('button', { name: labels.previous, exact: true });
        const next = mainOf(page).getByRole('button', { name: labels.next, exact: true });
        await expect(next).toBeVisible();
        await expect(previous).toBeVisible();
        await expect(pagerCounterOf(page)).toHaveText(counterTextOf(1, 10));
        for (const original of [ui.carousel.previous, ui.carousel.next])
          await expect(
            mainOf(page).getByRole('button', { name: original, exact: true, includeHidden: true }),
          ).toHaveCount(0);

        // Lamentos con un solo relato: «01 / 01» y ninguna flecha disponible.
        expect((await page.goto(bookPath(lamentos)))?.status()).toBe(200);
        await expect(mainOf(page).locator(`li[id="${kept.id}"]`)).toHaveCount(1);
        await expect(mainOf(page).locator('ol > li')).toHaveCount(1);
        await afterScripts(page);
        await expect(pagerCounterOf(page)).toHaveText(counterTextOf(1, 1));
        await expect(previous).toBeDisabled();
        await expect(next).toBeDisabled();
      } finally {
        await context.close();
      }
    } finally {
      removeDir(dir);
    }
  });
});

// Cierre del libro (docs/specs/003-libro.md, tarea 10 del plan; frontend.md, «Acciones del
// cierre» y «Variantes de MediaBlock»): MediaBlock con la variante closing al final de main, como
// .book-closing del mockup: tarjeta con la imagen, el titular h2, el texto (con la cursiva de la
// colección) y, en el slot, tres acciones en este orden: AmazonButton («Ver en Amazon», a la
// edición del libro, en pestaña nueva con rel="noopener" y un nombre accesible que empieza por el
// texto visible e incluye el título, WCAG 2.5.3), el fragmento (excerpt, pestaña nueva, noopener) y
// el enlace al otro libro (ruta interna; «Seguir con» o «Empezar por», según vaya al siguiente o al
// anterior de la serie, y su título en cursiva). A 390 px el botón ocupa el ancho de la tarjeta y
// las tres acciones miden al menos 44 × 44 px. Todo está en el HTML: corre en los cuatro proyectos,
// con y sin JavaScript. Los textos salen de ui.json (amazon y bookActions).

const amazonButtonComponent = 'src/components/AmazonButton.astro';

// Medidas y colores del mockup (.book-closing, .closing-visual, .closing-copy, .button y
// .sample-link), en px con 1rem = 16 px.
const closingMaxWidth = 62 * 16;
const closingVisualMinHeight = 21 * 16;
const closingMobileAspect = 16 / 10;
const closingColors = {
  // .book-closing: borde #cea29c38 y fondo #150f11.
  border: [206, 162, 156, 0x38 / 255],
  background: [21, 15, 17, 1],
  // .button: fondo --wine (#8d2d39), texto #fff3ed y borde #c0757b54.
  buttonBackground: [141, 45, 57, 1],
  buttonText: [255, 243, 237, 1],
  buttonBorder: [192, 117, 123, 0x54 / 255],
  // .sample-link: #eac5be; .story-link (enlace al otro libro): --rose.
  sampleLink: [234, 197, 190, 1],
} as const satisfies Record<string, Rgba>;
const minTouchTarget = 44;

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

interface ActionTexts {
  amazon: string;
  excerpt: string;
  nextBook: string;
  previousBook: string;
}

// Textos del cierre en ui.json. Si faltan, la prueba falla con un mensaje claro en lugar de un
// «Cannot read properties of undefined».
const actionTextsOf = (source: Partial<Pick<Ui, 'amazon' | 'bookActions'>>): ActionTexts => {
  const texts = {
    amazon: source.amazon?.label,
    excerpt: source.bookActions?.excerpt,
    nextBook: source.bookActions?.nextBook,
    previousBook: source.bookActions?.previousBook,
  };
  const missing = Object.entries(texts)
    .filter(([, value]) => typeof value !== 'string' || value.trim() === '')
    .map(([key]) => key);
  if (missing.length > 0)
    throw new Error(
      `ui.json no tiene los textos del cierre (amazon.label, bookActions.excerpt, bookActions.nextBook, bookActions.previousBook); faltan: ${missing.join(', ')}`,
    );
  return texts as ActionTexts;
};
const actionTexts = () => actionTextsOf(ui);

const otherBookOf = (book: Book, list: Book[] = books): Book => {
  const other = list.find(({ id }) => id !== book.id);
  if (!other) throw new Error(`No hay otro libro que ${book.id}`);
  return other;
};
// Comienzo del enlace al otro libro: hacia el siguiente de la serie, «Seguir con»; hacia el
// anterior, «Empezar por» (mockup: Susurros → «Seguir con Lamentos», Lamentos → «Empezar por
// Susurros»). Lo decide number, no el nombre del archivo.
const otherBookPrefixOf = (book: Book, other: Book, texts = actionTexts()) =>
  other.data.number > book.data.number ? texts.nextBook : texts.previousBook;
const otherBookNameOf = (book: Book, list: Book[] = books, texts = actionTexts()) => {
  const other = otherBookOf(book, list);
  return `${otherBookPrefixOf(book, other, texts)} ${normalizeSpace(plainOf(other.data.title))}`;
};

const closingHeadingOf = (page: Page, book: Book) =>
  mainOf(page).getByRole('heading', {
    level: 2,
    name: normalizeSpace(plainOf(book.data.closing.heading)),
    exact: true,
  });
const closingImageOf = (page: Page, book: Book) =>
  mainOf(page).getByAltText(book.data.closing.alt, { exact: true });
const amazonLinksOf = (page: Page) =>
  mainOf(page).getByRole('link', { name: new RegExp(`^${escapeRegExp(actionTexts().amazon)}`) });
const excerptLinksOf = (page: Page) =>
  mainOf(page).getByRole('link', { name: new RegExp(`^${escapeRegExp(actionTexts().excerpt)}`) });
const otherBookLinksOf = (page: Page, book: Book) =>
  mainOf(page).getByRole('link', { name: otherBookNameOf(book), exact: true });

// Cómo se pinta la imagen del cierre ya cargada. Cubre su caja con object-fit: cover
// (.closing-visual img del mockup): si el archivo es más apaisado que la caja, se pinta más ancho
// que la caja y se recorta por los lados. `painted` es ese ancho en px CSS: el mayor entre el de
// la caja y su alto por la proporción del original (width / height del <img>). `picked` es el
// ancho (descriptor w) del archivo que eligió el navegador en la fuente AVIF y `widest`, el mayor
// del srcset. Espera a que la imagen (lazy) termine de cargar.
interface ClosingPaint {
  objectFit: string;
  box: { width: number; height: number };
  aspect: number;
  painted: number;
  sizes: string;
  currentSrc: string;
  picked: number;
  widest: number;
  widths: number[];
}

// Archivo que elige un navegador para un hueco de `slot` px CSS con densidad `dpr`: el más estrecho
// que llega a slot × dpr; si ninguno llega, el más ancho. Chrome nunca elige uno más ancho que este
// (a veces, con DPR > 1, uno más estrecho), así que sirve de techo para lo que puede descargar.
const pickCandidate = (widths: number[], slot: number, dpr: number) => {
  const sorted = [...widths].sort((a, b) => a - b);
  return sorted.find((width) => width >= slot * dpr) ?? sorted.at(-1) ?? 0;
};

// Hasta dónde puede pasarse el sizes del ancho pintado sin descargar de más: un 40 % o 48 px.
const generousSlotOf = (painted: number) => Math.max(painted * 1.4, painted + 48);

const closingPaintOf = async (page: Page, book: Book): Promise<ClosingPaint> => {
  const image = closingImageOf(page, book);
  await image.scrollIntoViewIfNeeded();
  await expect
    .poll(() =>
      image.evaluate(
        (img) => (img as HTMLImageElement).complete && (img as HTMLImageElement).naturalWidth,
      ),
    )
    .toBeGreaterThan(0);
  const loaded = await image.evaluate((img) => {
    const element = img as HTMLImageElement;
    const rect = element.getBoundingClientRect();
    return {
      objectFit: getComputedStyle(element).objectFit,
      box: { width: rect.width, height: rect.height },
      aspect: Number(element.getAttribute('width')) / Number(element.getAttribute('height')),
      currentSrc: element.currentSrc,
    };
  });
  const markup = await pictureMarkupOf(image);
  const avif = markup.sources.find(({ type }) => type === 'image/avif');
  expect(avif, 'no hay fuente AVIF').toBeDefined();
  const candidates = parseSrcset(avif?.srcset ?? '').map(({ url: candidate, descriptor }) => ({
    href: new URL(candidate, page.url()).href,
    width: widthOf(descriptor),
  }));
  const picked = candidates.find(({ href }) => href === loaded.currentSrc);
  expect(picked, `${loaded.currentSrc} no es un candidato de la fuente AVIF`).toBeDefined();
  expect(Number.isFinite(loaded.aspect) && loaded.aspect > 0, 'width y height del <img>').toBe(
    true,
  );
  return {
    ...loaded,
    painted: Math.max(loaded.box.width, loaded.box.height * loaded.aspect),
    sizes: avif?.sizes ?? '',
    picked: picked?.width ?? 0,
    widest: Math.max(...candidates.map(({ width }) => width)),
    widths: candidates.map(({ width }) => width),
  };
};

// Abre la página y exige el titular y la imagen del cierre: sin ellos, las pruebas que miden o
// pulsan esperarían hasta agotar el tiempo en lugar de fallar enseguida.
const openClosing = async (page: Page, url: string, book: Book) => {
  await openBook(page, url);
  await expect(closingHeadingOf(page, book), 'no está el titular h2 del cierre').toHaveCount(1);
  await expect(closingImageOf(page, book), 'no está la imagen del cierre con su alt').toHaveCount(
    1,
  );
  actionTexts();
};

interface ClosingAction {
  href: string | null;
  target: string | null;
  rel: string | null;
  text: string;
  ems: string[];
  dataAttributes: string[];
  hidden: boolean;
}

interface ClosingStructure {
  insideList: boolean;
  afterList: boolean;
  afterPager: boolean;
  pagerButtons: number;
  after: { texts: string[]; elements: string[] };
  sameColumn: boolean;
  imageFirst: boolean;
  headings: { tag: string; text: string }[];
  textParagraph: { found: boolean; ems: string[]; afterHeading: boolean } | null;
  // Párrafos del bloque que no llevan enlaces: el texto y, si lo hubiera, un antetítulo.
  paragraphs: string[];
  blockText: string;
  actions: ClosingAction[];
  actionsAfterText: boolean;
  actionsShareParent: boolean;
  pictures: number;
}

// Estructura del cierre: el bloque es el antecesor común más cercano de la imagen y del titular;
// sus columnas, los hijos del bloque que contienen cada uno. «after» es lo que queda en main
// detrás del bloque: texto, enlaces, botones, imágenes y titulares.
const closingStructureOf = (page: Page, book: Book): Promise<ClosingStructure | null> =>
  page.evaluate(
    ({ heading, alt, text, carousel }) => {
      const normalize = (value: string) => value.replace(/\s+/g, ' ').trim();
      const main = document.querySelector('main');
      if (!main) return null;
      const h2 = [...main.querySelectorAll('h2')].find(
        (element) => normalize(element.innerText) === heading,
      );
      const img = [...main.querySelectorAll('img')].find(
        (element) => element.getAttribute('alt') === alt,
      );
      if (!h2 || !img) return null;
      let block: HTMLElement | null = h2.parentElement;
      while (block && !block.contains(img)) block = block.parentElement;
      if (!block || block === main || !main.contains(block)) return null;
      const columnOf = (element: Element) =>
        [...block.children].find((child) => child.contains(element)) ?? null;
      const imageColumn = columnOf(img);
      const copyColumn = columnOf(h2);
      const follows = (first: Node, second: Node) =>
        !!(first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING) &&
        !first.contains(second) &&
        !second.contains(first);
      const list = main.querySelector('ol');
      const pagerButtons = [...main.querySelectorAll('button')].filter((button) =>
        carousel.includes(button.getAttribute('aria-label') ?? ''),
      );
      const isOutsideScripts = (node: Node) =>
        !node.parentElement?.closest('script, style, template, noscript');
      const texts: string[] = [];
      const walker = document.createTreeWalker(main, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode())
        if (isOutsideScripts(node) && /\S/.test(node.textContent ?? '') && follows(block, node))
          texts.push(normalize(node.textContent ?? ''));
      const elements = [
        ...main.querySelectorAll('a, button, img, picture, svg, h1, h2, h3, h4, h5, h6'),
      ]
        .filter((element) => follows(block, element))
        .map((element) => element.outerHTML.slice(0, 80));
      const paragraph = [...block.querySelectorAll('p')].find(
        (element) => normalize(element.innerText) === text,
      );
      const anchors = [...block.querySelectorAll('a')];
      const hiddenOf = (element: HTMLElement) => {
        for (let node: HTMLElement | null = element; node; node = node.parentElement) {
          const style = getComputedStyle(node);
          if (node.hidden || style.display === 'none' || style.visibility !== 'visible')
            return true;
        }
        return false;
      };
      const parents = new Set(anchors.map((anchor) => anchor.parentElement));
      return {
        insideList: !!block.closest('ol, ul, li'),
        afterList: list ? follows(list, block) : false,
        afterPager:
          pagerButtons.length > 0 && pagerButtons.every((button) => follows(button, block)),
        pagerButtons: pagerButtons.length,
        after: { texts, elements },
        sameColumn: imageColumn === copyColumn,
        imageFirst: !!imageColumn && !!copyColumn && follows(imageColumn, copyColumn),
        headings: [...block.querySelectorAll('h1, h2, h3, h4, h5, h6')].map((element) => ({
          tag: element.tagName.toLowerCase(),
          text: normalize((element as HTMLElement).innerText),
        })),
        textParagraph: paragraph
          ? {
              found: true,
              ems: [...paragraph.querySelectorAll('em')].map((em) =>
                normalize(em.textContent ?? ''),
              ),
              afterHeading: follows(h2, paragraph),
            }
          : null,
        paragraphs: [...block.querySelectorAll('p')]
          .filter((element) => !element.querySelector('a'))
          .map((element) => normalize(element.innerText)),
        blockText: normalize(block.innerText),
        actions: anchors.map((anchor) => ({
          href: anchor.getAttribute('href'),
          target: anchor.getAttribute('target'),
          rel: anchor.getAttribute('rel'),
          text: normalize(anchor.innerText),
          ems: [...anchor.querySelectorAll('em, i')].map((em) => normalize(em.textContent ?? '')),
          dataAttributes: anchor
            .getAttributeNames()
            .filter((name) => name.startsWith('data-') && !name.startsWith('data-astro-')),
          hidden: hiddenOf(anchor),
        })),
        actionsAfterText:
          !!paragraph &&
          anchors.length > 0 &&
          anchors.every((anchor) => follows(paragraph, anchor)),
        actionsShareParent: anchors.length > 0 && parents.size === 1,
        pictures: block.querySelectorAll('picture').length,
      };
    },
    {
      heading: normalizeSpace(plainOf(book.data.closing.heading)),
      alt: book.data.closing.alt,
      text: normalizeSpace(plainOf(book.data.closing.text)),
      carousel: [ui.carousel.previous, ui.carousel.next],
    },
  );

// Exige la estructura del cierre: sin ella, la prueba falla diciendo qué falta.
const requireClosingStructure = async (page: Page, book: Book) => {
  const structure = await closingStructureOf(page, book);
  expect(structure, 'no hay un bloque de cierre con su imagen y su titular h2').not.toBeNull();
  if (!structure) throw new Error('sin cierre');
  return structure;
};

const relTokensOf = (rel: string | null) => (rel ?? '').toLowerCase().split(/\s+/).filter(Boolean);

interface ClosingLayout {
  block: Box;
  parent: Box;
  imageColumn: Box;
  copyColumn: Box;
  copyContent: Box;
  figure: Box;
  image: Box;
  actions: (Box & { href: string })[];
  scrollWidth: number;
  clientWidth: number;
}

// Cajas del cierre en la ventana actual: bloque, columnas, contenido de la columna del texto (sin
// el relleno), la figura y la imagen, y cada acción por su href.
const closingLayoutOf = (page: Page, book: Book, hrefs: string[]): Promise<ClosingLayout | null> =>
  page.evaluate(
    ({ heading, alt, hrefs: wanted }) => {
      const normalize = (value: string) => value.replace(/\s+/g, ' ').trim();
      const main = document.querySelector('main');
      const h2 = [...(main?.querySelectorAll('h2') ?? [])].find(
        (element) => normalize(element.innerText) === heading,
      );
      const img = [...(main?.querySelectorAll('img') ?? [])].find(
        (element) => element.getAttribute('alt') === alt,
      );
      if (!main || !h2 || !img) return null;
      let block: HTMLElement | null = h2.parentElement;
      while (block && !block.contains(img)) block = block.parentElement;
      if (!block || block === main) return null;
      const columnOf = (element: Element) =>
        [...block.children].find((child) => child.contains(element)) ?? null;
      const imageColumn = columnOf(img);
      const copyColumn = columnOf(h2);
      const figure = img.closest('figure') ?? imageColumn;
      if (!imageColumn || !copyColumn || !figure || !block.parentElement) return null;
      const box = (element: Element) => {
        const rect = element.getBoundingClientRect();
        return { x: rect.x, y: rect.y + window.scrollY, width: rect.width, height: rect.height };
      };
      const copyStyle = getComputedStyle(copyColumn);
      const copyBox = box(copyColumn);
      const left = parseFloat(copyStyle.paddingLeft) + parseFloat(copyStyle.borderLeftWidth);
      const right = parseFloat(copyStyle.paddingRight) + parseFloat(copyStyle.borderRightWidth);
      const anchors = [...block.querySelectorAll('a')];
      return {
        block: box(block),
        parent: box(block.parentElement),
        imageColumn: box(imageColumn),
        copyColumn: copyBox,
        copyContent: {
          x: copyBox.x + left,
          y: copyBox.y,
          width: copyBox.width - left - right,
          height: copyBox.height,
        },
        figure: box(figure),
        image: box(img),
        actions: wanted.map((href) => {
          const anchor = anchors.find((element) => element.getAttribute('href') === href);
          return anchor
            ? { ...box(anchor), href }
            : { x: Number.NaN, y: Number.NaN, width: 0, height: 0, href };
        }),
        scrollWidth: document.documentElement.scrollWidth,
        clientWidth: document.documentElement.clientWidth,
      };
    },
    {
      heading: normalizeSpace(plainOf(book.data.closing.heading)),
      alt: book.data.closing.alt,
      hrefs,
    },
  );

const requireClosingLayout = async (page: Page, book: Book, hrefs: string[]) => {
  const layout = await closingLayoutOf(page, book, hrefs);
  expect(layout, 'no hay un bloque de cierre con su imagen y su titular h2').not.toBeNull();
  if (!layout) throw new Error('sin cierre');
  return layout;
};

interface ClosingSpacing {
  // Del borde inferior de lo último visible de main antes del cierre al borde superior del bloque.
  gapAbove: number;
  // Del borde izquierdo de la columna del texto al titular: el relleno de .closing-copy.
  headingInset: number;
  // Centro vertical del contenido del texto (del titular a la última acción) y del bloque.
  copyCenter: number;
  blockCenter: number;
}

// Espaciado del cierre en la ventana actual. Lo de antes se mide con todo lo visible de main que
// va delante del bloque en el documento, sea cual sea la sección (relatos, flechas, ficha…).
const closingSpacingOf = (page: Page, book: Book): Promise<ClosingSpacing | null> =>
  page.evaluate(
    ({ heading, alt }) => {
      const normalize = (value: string) => value.replace(/\s+/g, ' ').trim();
      const main = document.querySelector('main');
      const h2 = [...(main?.querySelectorAll('h2') ?? [])].find(
        (element) => normalize(element.innerText) === heading,
      );
      const img = [...(main?.querySelectorAll('img') ?? [])].find(
        (element) => element.getAttribute('alt') === alt,
      );
      if (!main || !h2 || !img) return null;
      let block: HTMLElement | null = h2.parentElement;
      while (block && !block.contains(img)) block = block.parentElement;
      if (!block || block === main) return null;
      const copyColumn = [...block.children].find((child) => child.contains(h2));
      if (!copyColumn) return null;
      const blockRect = block.getBoundingClientRect();
      let bottom = Number.NEGATIVE_INFINITY;
      for (const element of main.querySelectorAll('*')) {
        const precedes =
          !!(element.compareDocumentPosition(block) & Node.DOCUMENT_POSITION_FOLLOWING) &&
          !element.contains(block);
        if (!precedes) continue;
        const rect = element.getBoundingClientRect();
        if (rect.width === 0 || rect.height === 0) continue;
        if (!element.checkVisibility({ visibilityProperty: true })) continue;
        bottom = Math.max(bottom, rect.bottom);
      }
      const anchors = [...block.querySelectorAll('a')];
      const copyTop = h2.getBoundingClientRect().top;
      const copyBottom = Math.max(
        ...anchors.map((anchor) => anchor.getBoundingClientRect().bottom),
        h2.getBoundingClientRect().bottom,
      );
      return {
        gapAbove: blockRect.top - bottom,
        headingInset: h2.getBoundingClientRect().left - copyColumn.getBoundingClientRect().left,
        copyCenter: (copyTop + copyBottom) / 2,
        blockCenter: blockRect.top + blockRect.height / 2,
      };
    },
    { heading: normalizeSpace(plainOf(book.data.closing.heading)), alt: book.data.closing.alt },
  );

const requireClosingSpacing = async (page: Page, book: Book) => {
  const spacing = await closingSpacingOf(page, book);
  expect(spacing, 'no hay un bloque de cierre con su imagen y su titular h2').not.toBeNull();
  if (!spacing) throw new Error('sin cierre');
  return spacing;
};

// clamp(min, vw, max) en px para el ancho de ventana dado.
const clampPx = (min: number, vw: number, max: number, width: number) =>
  Math.min(max, Math.max(min, (vw / 100) * width));

// El elemento enfocado está en :focus-visible y pinta un contorno de verdad (ni «none», ni 0 px,
// ni transparente), como el :focus-visible global del mockup.
const expectVisibleFocus = async (page: Page, label: string) => {
  const focus = await page.evaluate(() => {
    const active = document.activeElement;
    if (!active) return null;
    const style = getComputedStyle(active);
    return {
      visible: active.matches(':focus-visible'),
      style: style.outlineStyle,
      width: style.outlineWidth,
      color: style.outlineColor,
    };
  });
  expect(focus?.visible, `${label}: no está en :focus-visible`).toBe(true);
  expect(focus?.style, `${label}: no muestra el foco`).not.toBe('none');
  expect(px(focus?.width ?? '0px'), `${label}: contorno de 0 px`).toBeGreaterThanOrEqual(1);
  expect(
    parseColor(focus?.color ?? '')?.[3] ?? 0,
    `${label}: contorno transparente`,
  ).toBeGreaterThan(0);
};

// Responde en local a las direcciones externas (Amazon y el fragmento): las pruebas no salen a la
// red y la pestaña nueva carga igual.
const stubExternalPages = async (page: Page) => {
  for (const pattern of [
    'https://www.amazon.es/**',
    'https://amazon.es/**',
    'https://micllorente.com/**',
  ])
    await page.context().route(pattern, (route) =>
      route.fulfill({
        status: 200,
        contentType: 'text/html; charset=utf-8',
        body: '<!doctype html><title>Externa</title><p>Página externa de prueba</p>',
      }),
    );
};

test.describe('closing texts used by these tests', () => {
  test('ui.json has the texts of the Amazon button, the excerpt and the link to the other book from the mockup', () => {
    expect(actionTexts()).toEqual({
      amazon: 'Ver en Amazon',
      excerpt: 'Leer un fragmento',
      nextBook: 'Seguir con',
      previousBook: 'Empezar por',
    });
  });

  test('the two books have one kindle edition each, with different ASINs, and an excerpt', () => {
    expect(
      books.map(({ id, data }) => [id, data.editions.map(({ format, asin }) => [format, asin])]),
    ).toEqual([
      ['susurros-de-terror', [['kindle', 'B0FVQFTXS6']]],
      ['lamentos-de-terror', [['kindle', 'B0HN65S3HJ']]],
    ]);
    for (const book of books) {
      expect(book.data.editions[0]?.url).toBe(
        `https://www.amazon.es/dp/${book.data.editions[0]?.asin}`,
      );
      expect(book.data.excerpt).toMatch(/^https:\/\//);
      expect(existsSync(closingImageFileOf(book)), `${book.id}: imagen del cierre`).toBe(true);
    }
    expect(otherBookOf(books[0] as Book).id).toBe('lamentos-de-terror');
    expect(otherBookOf(books[1] as Book).id).toBe('susurros-de-terror');
  });
});

for (const book of books) {
  const url = bookPath(book);
  const other = otherBookOf(book);
  const edition = book.data.editions[0];
  const otherEdition = other.data.editions[0];
  const title = normalizeSpace(plainOf(book.data.title));
  const otherTitle = normalizeSpace(plainOf(other.data.title));
  const closingText = normalizeSpace(plainOf(book.data.closing.text));
  const hrefsOf = () => [edition?.url ?? '', book.data.excerpt, bookPath(other)];

  test.describe(`closing on ${url}`, () => {
    test('is the last block of main: after the stories and the carousel pager, outside the list', async ({
      page,
    }) => {
      await openClosing(page, url, book);
      const structure = await requireClosingStructure(page, book);
      expect(structure.insideList, 'el cierre está dentro de la lista de relatos').toBe(false);
      expect(structure.afterList, 'el cierre no va detrás de la lista de relatos').toBe(true);
      expect(structure.pagerButtons, 'no están las flechas del carrusel').toBe(2);
      expect(structure.afterPager, 'el cierre no va detrás de las flechas del carrusel').toBe(true);
      // Nada de contenido en main detrás del cierre.
      expect(structure.after).toEqual({ texts: [], elements: [] });
      // Imagen y texto en columnas distintas, la imagen primero (.closing-visual y .closing-copy).
      expect(structure.sameColumn).toBe(false);
      expect(structure.imageFirst).toBe(true);
      expect(structure.pictures).toBe(1);
    });

    test('shows an h2 heading and the text of the collection, with its italics in <em> and no asterisks', async ({
      page,
    }) => {
      await openClosing(page, url, book);
      const structure = await requireClosingStructure(page, book);
      // Un solo titular en el bloque, h2 (frontend.md, «Titulares sin saltos»).
      expect(structure.headings).toEqual([
        { tag: 'h2', text: normalizeSpace(plainOf(book.data.closing.heading)) },
      ]);
      expect(structure.textParagraph, 'el texto del cierre no está en un <p>').not.toBeNull();
      expect(structure.textParagraph?.afterHeading).toBe(true);
      expect(structure.textParagraph?.ems).toEqual(markedItalicsOf(book.data.closing.text));
      expect(structure.blockText).toContain(closingText);
      expect(structure.blockText).not.toContain('*');
      // Ni el titular ni el texto del otro libro.
      expect(structure.blockText).not.toContain(
        normalizeSpace(plainOf(other.data.closing.heading)),
      );
      expect(structure.blockText).not.toContain(normalizeSpace(plainOf(other.data.closing.text)));
      await expect(closingHeadingOf(page, book)).toBeVisible();
    });

    test('has three visible actions after the text, in one row container and in this order: Amazon, excerpt, other book', async ({
      page,
    }) => {
      await openClosing(page, url, book);
      const structure = await requireClosingStructure(page, book);
      expect(structure.actions.map(({ href }) => href)).toEqual(hrefsOf());
      expect(structure.actions.map(({ text }) => text)).toEqual([
        actionTexts().amazon,
        actionTexts().excerpt,
        otherBookNameOf(book),
      ]);
      expect(structure.actions.map(({ hidden }) => hidden)).toEqual([false, false, false]);
      expect(structure.actionsAfterText, 'las acciones no van detrás del texto').toBe(true);
      expect(structure.actionsShareParent, 'las tres acciones no comparten contenedor').toBe(true);
    });

    test(`has exactly one «Ver en Amazon» link in main, to the edition of ${book.data.title} and not to the other book`, async ({
      page,
    }) => {
      await openClosing(page, url, book);
      const links = amazonLinksOf(page);
      await expect(links).toHaveCount(1);
      const link = links.first();
      await expect(link).toBeVisible();
      // La URL tal como está en la colección: sin etiqueta de Attribution ni parámetros (PR-07).
      await expect(link).toHaveAttribute('href', edition?.url ?? '');
      const href = (await link.getAttribute('href')) ?? '';
      expect(new URL(href).search).toBe('');
      expect(href).toContain(edition?.asin ?? '—');
      expect(href).not.toContain(otherEdition?.asin ?? '—');
      // Ningún enlace de la página va a la edición del otro libro.
      await expect(page.locator(`a[href*="${otherEdition?.asin ?? '—'}"]`)).toHaveCount(0);
      await expect(page.locator(`a[href="${edition?.url ?? ''}"]`)).toHaveCount(1);
      // El texto visible es el de ui.json, sin más.
      expect(normalizeSpace(await link.innerText())).toBe(actionTexts().amazon);
      // Ni datos de analítica ni etiquetas todavía.
      const dataAttributes = await link.evaluate((element) =>
        element
          .getAttributeNames()
          .filter((name) => name.startsWith('data-') && !name.startsWith('data-astro-')),
      );
      expect(dataAttributes).toEqual([]);
      // Es el botón del cierre: va dentro del bloque del titular del cierre.
      const inClosing = await link.evaluate(
        (element, heading) => {
          for (
            let node = element.parentElement;
            node && node.tagName !== 'MAIN';
            node = node.parentElement
          )
            if (
              [...node.querySelectorAll('h2')].some(
                (h2) => h2.innerText.replace(/\s+/g, ' ').trim() === heading,
              )
            )
              return true;
          return false;
        },
        normalizeSpace(plainOf(book.data.closing.heading)),
      );
      expect(inClosing, 'el botón no está en el bloque del cierre').toBe(true);
    });

    test('opens Amazon in a new tab with target="_blank" and rel="noopener"', async ({ page }) => {
      await openClosing(page, url, book);
      const link = amazonLinksOf(page).first();
      await expect(link).toHaveAttribute('target', '_blank');
      const rel = await link.getAttribute('rel');
      expect(relTokensOf(rel)).toContain('noopener');
    });

    test('names the Amazon button starting with its visible text and including the book title (WCAG 2.5.3)', async ({
      page,
    }) => {
      await openClosing(page, url, book);
      const link = amazonLinksOf(page).first();
      await expect(link).toHaveAccessibleName(
        new RegExp(`^${escapeRegExp(actionTexts().amazon)}\\b`),
      );
      await expect(link).toHaveAccessibleName(new RegExp(escapeRegExp(title)));
      await expect(link).not.toHaveAccessibleName(new RegExp(escapeRegExp(otherTitle)));
      // Un nombre distinto del texto visible: el título no se queda solo en el aria-label vacío.
      await expect(link).not.toHaveAccessibleName(actionTexts().amazon);
    });

    test('clicking «Ver en Amazon» opens a popup with the edition and leaves the book page as it was', async ({
      page,
    }) => {
      await openClosing(page, url, book);
      await stubExternalPages(page);
      const before = page.url();
      const link = amazonLinksOf(page).first();
      const [popup] = await Promise.all([page.waitForEvent('popup'), link.click()]);
      await popup.waitForLoadState('domcontentloaded');
      expect(popup.url()).toBe(edition?.url ?? '');
      // rel="noopener": la pestaña nueva no tiene acceso a la página del libro.
      expect(await popup.evaluate(() => window.opener === null)).toBe(true);
      expect(page.url()).toBe(before);
      await expect(h1Of(page)).toHaveText(title);
      await popup.close();
    });

    test('links the excerpt of the book in a new tab with rel="noopener"', async ({ page }) => {
      await openClosing(page, url, book);
      const links = excerptLinksOf(page);
      await expect(links).toHaveCount(1);
      const link = links.first();
      await expect(link).toBeVisible();
      await expect(link).toHaveAttribute('href', book.data.excerpt);
      await expect(link).toHaveAttribute('target', '_blank');
      expect(relTokensOf(await link.getAttribute('rel'))).toContain('noopener');
      expect(normalizeSpace(await link.innerText())).toBe(actionTexts().excerpt);
      await expect(page.locator(`a[href="${other.data.excerpt}"]`)).toHaveCount(0);

      await stubExternalPages(page);
      const before = page.url();
      const [popup] = await Promise.all([page.waitForEvent('popup'), link.click()]);
      await popup.waitForLoadState('domcontentloaded');
      expect(popup.url()).toBe(book.data.excerpt);
      expect(await popup.evaluate(() => window.opener === null)).toBe(true);
      expect(page.url()).toBe(before);
      await popup.close();
    });

    test(`links ${other.data.title} by its internal URL, with its title in italics, in the same tab`, async ({
      page,
    }) => {
      await openClosing(page, url, book);
      const links = otherBookLinksOf(page, book);
      await expect(links).toHaveCount(1);
      const link = links.first();
      await expect(link).toBeVisible();
      await expect(link).toHaveAttribute('href', bookPath(other));
      // Navegación interna: en la misma pestaña.
      expect(await link.getAttribute('target')).toBeNull();
      // «Seguir con» o «Empezar por» y el título del otro libro en <em>.
      expect(normalizeSpace(await link.innerText())).toBe(otherBookNameOf(book));
      await expect(link.locator('em')).toHaveCount(1);
      await expect(link.locator('em')).toHaveText(otherTitle);
      // El comienzo no va en cursiva.
      const prefix = otherBookPrefixOf(book, other);
      expect(normalizeSpace(await link.locator('em').innerText())).not.toContain(prefix);
      // Hacia el siguiente, «Seguir con»; hacia el anterior, «Empezar por» (como en el mockup).
      expect(prefix).toBe(
        book.id === 'susurros-de-terror' ? actionTexts().nextBook : actionTexts().previousBook,
      );
    });

    test(`navigates to ${bookPath(other)} from the closing, also without JavaScript`, async ({
      page,
    }) => {
      await openClosing(page, url, book);
      const link = otherBookLinksOf(page, book).first();
      const baseURL = test.info().project.use.baseURL ?? 'http://localhost:4321';
      const target = new URL(bookPath(other), baseURL).href;
      const [response] = await Promise.all([
        page.waitForResponse((candidate) => candidate.url() === target),
        link.click(),
      ]);
      expect(response.status()).toBe(200);
      await expect(page).toHaveURL(target);
      await expect(h1Of(page)).toHaveText(otherTitle);
      // Y en la página del otro libro, su propio cierre.
      await expect(closingHeadingOf(page, other)).toHaveCount(1);
    });

    test('at 390 px the three actions are at least 44 × 44 px and the Amazon button fills the card width', async ({
      page,
    }) => {
      await page.setViewportSize({ width: 390, height: 844 });
      await openClosing(page, url, book);
      await page.evaluate(() => document.fonts.ready.then(() => undefined));
      const layout = await requireClosingLayout(page, book, hrefsOf());
      const [amazon, excerpt, next] = layout.actions;
      for (const action of layout.actions) {
        expect(action.height, `${action.href}: alto`).toBeGreaterThanOrEqual(minTouchTarget);
        expect(action.width, `${action.href}: ancho`).toBeGreaterThanOrEqual(minTouchTarget);
      }
      // El botón ocupa todo el ancho del texto de la tarjeta (.book-actions .button del mockup).
      expect(Math.abs((amazon?.width ?? 0) - layout.copyContent.width)).toBeLessThanOrEqual(1);
      expect(Math.abs((amazon?.x ?? 0) - layout.copyContent.x)).toBeLessThanOrEqual(1);
      // Y va solo en su fila: los otros dos enlaces, debajo.
      for (const action of [excerpt, next])
        expect(action?.y ?? 0).toBeGreaterThanOrEqual((amazon?.y ?? 0) + (amazon?.height ?? 0) - 1);
      // Ninguna acción se sale de la tarjeta ni la página se desplaza en horizontal.
      for (const action of layout.actions)
        expect(action.x + action.width).toBeLessThanOrEqual(
          layout.block.x + layout.block.width + 0.5,
        );
      expect(layout.scrollWidth).toBeLessThanOrEqual(layout.clientWidth);
    });

    test('at 390 px the card is stacked: the image on top, 16/10, and the text below, both at full width', async ({
      page,
    }) => {
      await page.setViewportSize({ width: 390, height: 844 });
      await openClosing(page, url, book);
      const layout = await requireClosingLayout(page, book, hrefsOf());
      const inner = layout.block.width - 2;
      expect(Math.abs(layout.imageColumn.width - inner)).toBeLessThanOrEqual(1.5);
      expect(Math.abs(layout.copyColumn.width - inner)).toBeLessThanOrEqual(1.5);
      expect(layout.copyColumn.y).toBeGreaterThanOrEqual(
        layout.imageColumn.y + layout.imageColumn.height - 1.5,
      );
      // .closing-visual en móvil: aspect-ratio 16 / 10, con la imagen cubriéndola.
      expect(
        Math.abs(layout.figure.width / layout.figure.height - closingMobileAspect),
      ).toBeLessThanOrEqual(0.02);
      expect(Math.abs(layout.image.width - layout.figure.width)).toBeLessThanOrEqual(1.5);
      expect(Math.abs(layout.image.height - layout.figure.height)).toBeLessThanOrEqual(1.5);
    });

    test('at 1440 px image and text sit side by side (1.1fr / 1fr) and the Amazon button keeps its own width', async ({
      page,
    }) => {
      await page.setViewportSize({ width: 1440, height: 900 });
      await openClosing(page, url, book);
      await page.evaluate(() => document.fonts.ready.then(() => undefined));
      const layout = await requireClosingLayout(page, book, hrefsOf());
      // Tarjeta de 62rem como máximo, centrada.
      expect(layout.block.width).toBeLessThanOrEqual(closingMaxWidth + 0.5);
      expect(
        Math.abs(layout.block.width - Math.min(closingMaxWidth, layout.parent.width)),
      ).toBeLessThanOrEqual(1);
      const leftGap = layout.block.x - layout.parent.x;
      const rightGap =
        layout.parent.x + layout.parent.width - (layout.block.x + layout.block.width);
      expect(Math.abs(leftGap - rightGap)).toBeLessThanOrEqual(1);
      // La imagen a la izquierda y el texto a la derecha, en la misma fila.
      expect(layout.imageColumn.x + layout.imageColumn.width).toBeLessThanOrEqual(
        layout.copyColumn.x + 1,
      );
      expect(Math.abs(layout.imageColumn.y - layout.copyColumn.y)).toBeLessThanOrEqual(1.5);
      expect(
        Math.abs(layout.imageColumn.width / layout.copyColumn.width - 1.1),
      ).toBeLessThanOrEqual(0.03);
      // .closing-visual: 21rem de alto como mínimo, con la imagen cubriéndola.
      expect(layout.figure.height).toBeGreaterThanOrEqual(closingVisualMinHeight - 0.5);
      expect(Math.abs(layout.image.width - layout.figure.width)).toBeLessThanOrEqual(1.5);
      expect(Math.abs(layout.image.height - layout.figure.height)).toBeLessThanOrEqual(1.5);
      // width: fit-content del .button: no ocupa la columna.
      const [amazon] = layout.actions;
      expect(amazon?.width ?? 0).toBeGreaterThan(minTouchTarget);
      expect(amazon?.width ?? Infinity).toBeLessThan(layout.copyContent.width / 2);
      for (const action of layout.actions)
        expect(action.height, `${action.href}: alto`).toBeGreaterThanOrEqual(minTouchTarget);
    });

    test('styles the card, the Amazon button and the two text links like the mockup', async ({
      page,
    }) => {
      await openClosing(page, url, book);
      const structureBlock = closingHeadingOf(page, book).locator('xpath=ancestor::*[.//img][1]');
      const card = await stylesOf(structureBlock, [
        'background-color',
        'border-top-width',
        'border-top-style',
        'border-top-color',
        'border-left-color',
      ]);
      expectColor(card['background-color'] ?? '', closingColors.background, 'fondo de la tarjeta');
      expectPx(card['border-top-width'] ?? '', 1, 'borde de la tarjeta');
      expect(card['border-top-style']).toBe('solid');
      expectColor(card['border-top-color'] ?? '', closingColors.border, 'borde de la tarjeta');
      expectColor(card['border-left-color'] ?? '', closingColors.border, 'borde de la tarjeta');

      const button = await stylesOf(amazonLinksOf(page).first(), [
        'background-color',
        'color',
        'border-top-width',
        'border-top-style',
        'border-top-color',
        'font-size',
        'font-weight',
        'min-height',
        'justify-content',
        'align-items',
      ]);
      expectColor(
        button['background-color'] ?? '',
        closingColors.buttonBackground,
        'fondo del botón',
      );
      expectColor(button.color ?? '', closingColors.buttonText, 'texto del botón');
      expectPx(button['border-top-width'] ?? '', 1, 'borde del botón');
      expect(button['border-top-style']).toBe('solid');
      expectColor(button['border-top-color'] ?? '', closingColors.buttonBorder, 'borde del botón');
      expectPx(button['font-size'] ?? '', 14, 'tamaño del texto del botón');
      expect(button['font-weight']).toBe('600');
      expectPx(button['min-height'] ?? '', 48, 'min-height del botón');
      expect(button['justify-content']).toBe('center');
      expect(button['align-items']).toBe('center');
      const box = await amazonLinksOf(page).first().boundingBox();
      expect(box?.height ?? 0).toBeGreaterThanOrEqual(48 - 0.5);

      const links = [
        {
          locator: excerptLinksOf(page).first(),
          color: closingColors.sampleLink,
          label: 'fragmento',
        },
        { locator: otherBookLinksOf(page, book).first(), color: colors.rose, label: 'otro libro' },
      ];
      for (const { locator, color, label } of links) {
        const style = await stylesOf(locator, [
          'color',
          'font-size',
          'font-weight',
          'text-decoration-line',
          'min-height',
          'background-color',
        ]);
        expectColor(style.color ?? '', color, `${label}: color`);
        expectPx(style['font-size'] ?? '', 14, `${label}: tamaño`);
        expect(style['font-weight'], label).toBe('500');
        expect(style['text-decoration-line'], label).toContain('underline');
        expectPx(style['min-height'] ?? '', 44, `${label}: min-height`);
        // Un enlace de texto, no otro botón.
        expect(
          isColor(style['background-color'] ?? '', closingColors.buttonBackground),
          label,
        ).toBe(false);
      }
    });

    test('serves the image in a <picture> with AVIF and WebP sources in several widths and an <img> with alt, width and height', async ({
      page,
      request,
    }) => {
      await openClosing(page, url, book);
      const original = imageFileSize(closingImageFileOf(book));
      const markup = await pictureMarkupOf(closingImageOf(page, book));
      expect(markup.parent).toBe('PICTURE');
      expect(markup.sources.map(({ type }) => type)).toEqual(['image/avif', 'image/webp']);
      const widthSets: number[][] = [];
      for (const source of markup.sources) {
        expect(source.media).toBeNull();
        expect((source.sizes ?? '').trim().length, `${source.type} sin sizes`).toBeGreaterThan(0);
        const candidates = parseSrcset(source.srcset ?? '');
        const widths = candidates.map(({ descriptor }) => widthOf(descriptor));
        expect(widths.every(Number.isInteger), source.srcset ?? '').toBe(true);
        expect(new Set(widths).size).toBe(widths.length);
        expect(widths.length).toBeGreaterThanOrEqual(2);
        expect(Math.max(...widths)).toBeLessThanOrEqual(original.width);
        for (const { url: candidate } of candidates) expect(typeOfUrl(candidate)).toBe(source.type);
        widthSets.push([...widths].sort((a, b) => a - b));
      }
      expect(widthSets[0]).toEqual(widthSets[1]);
      expect(markup.img.alt).toBe(book.data.closing.alt);
      expect(markup.img.width).toMatch(/^\d+$/);
      expect(markup.img.height).toMatch(/^\d+$/);
      const width = Number(markup.img.width);
      const height = Number(markup.img.height);
      expect(width).toBeGreaterThan(0);
      expect(width).toBeLessThanOrEqual(original.width);
      expect(Math.abs(height - (width * original.height) / original.width)).toBeLessThanOrEqual(1);
      expect(typeOfUrl(markup.img.src ?? '')).toMatch(/^image\/(avif|webp)$/);
      // Cada URL responde con un AVIF o un WebP de verdad, del ancho que dice y sin superar el
      // original.
      const { candidates, urls } = pictureUrlsOf(markup);
      expect(urls.length).toBeGreaterThanOrEqual(4);
      const sizes = new Map<string, number>();
      for (const candidate of urls) {
        const response = await request.get(candidate);
        expect(response.status(), candidate).toBe(200);
        const size = imageSizeOf(await response.body());
        expect(size, `${candidate} no es un AVIF ni un WebP`).not.toBeNull();
        expect(`image/${size?.format}`).toBe(typeOfUrl(candidate));
        expect(size?.width ?? Infinity).toBeLessThanOrEqual(original.width);
        if (size) sizes.set(candidate, size.width);
      }
      for (const { url: candidate, descriptor } of candidates)
        expect(sizes.get(candidate), `${candidate} ${descriptor}`).toBe(widthOf(descriptor));
      // No es la imagen de la premisa ni la del otro libro.
      const premiseMarkup = await pictureMarkupOf(premiseImageOf(page, book));
      expect(urls).not.toContain(premiseMarkup.img.src);
    });

    test('has no eyebrow or other paragraph: only the heading, the text and the actions', async ({
      page,
    }) => {
      await openClosing(page, url, book);
      const structure = await requireClosingStructure(page, book);
      // .closing-copy del mockup: h4, un <p> y .book-actions; sin antetítulo ni cita.
      expect(structure.paragraphs).toEqual([closingText]);
    });

    test('lazy-loads the closing image and the browser loads a file of its srcset that fits the rendered width', async ({
      page,
    }) => {
      await openClosing(page, url, book);
      const image = closingImageOf(page, book);
      // Va al final de la página: loading="lazy", como en el mockup.
      await expect(image).toHaveAttribute('loading', 'lazy');
      await image.scrollIntoViewIfNeeded();
      await expect
        .poll(() =>
          image.evaluate(
            (img) => (img as HTMLImageElement).complete && (img as HTMLImageElement).naturalWidth,
          ),
        )
        .toBeGreaterThan(0);
      const loaded = await image.evaluate((img) => {
        const element = img as HTMLImageElement;
        return { currentSrc: element.currentSrc };
      });
      const markup = await pictureMarkupOf(image);
      const avif = markup.sources.find(({ type }) => type === 'image/avif');
      expect(avif, 'no hay fuente AVIF').toBeDefined();
      const avifUrls = parseSrcset(avif?.srcset ?? '').map(
        ({ url: candidate }) => new URL(candidate, page.url()).href,
      );
      // Chrome entiende AVIF: usa la primera fuente.
      expect(avifUrls).toContain(loaded.currentSrc);
      // sizes describe el ancho con que se pinta la imagen, que con object-fit: cover no es el de
      // la caja sino el que la cubre (incidencia de QA: en Susurros a 1440 px la caja mide
      // 518 × 456 y la imagen de 1280 × 793 se pinta a 736 px). Ni menos (se vería borrosa) ni
      // mucho más, salvo que el exceso lo corte el ancho del original (el navegador no puede
      // cargar un archivo más ancho que el mayor del srcset).
      const paint = await closingPaintOf(page, book);
      expect(paint.objectFit).toBe('cover');
      const resolved = await resolveSizes(page, avif?.sizes ?? '');
      // sizes="auto" hace que el navegador use el ancho de la caja, no el pintado: con cover se
      // quedaría corto igual que ahora.
      expect(resolved, `sizes «${paint.sizes}»: auto mide la caja, no lo pintado`).not.toBe('auto');
      const slot = resolved === 'auto' ? 0 : resolved;
      const detail = `sizes «${paint.sizes}» da ${slot} px; se pintan ${paint.painted.toFixed(1)} px en una caja de ${paint.box.width.toFixed(0)} × ${paint.box.height.toFixed(0)}`;
      expect(slot, detail).toBeGreaterThanOrEqual(paint.painted * 0.99);
      // Ni mucho más: el archivo que corresponde a este sizes no es más ancho que el que
      // correspondería a un sizes holgado. Si el exceso lo corta el ancho del original (Lamentos,
      // 600 px), da igual; un sizes fijo y enorme (p. ej. 80rem) descargaría 1280 px en un móvil.
      for (const dpr of [1, 2])
        expect(
          pickCandidate(paint.widths, slot, dpr),
          `${detail}; DPR ${dpr}: descarga de más`,
        ).toBeLessThanOrEqual(pickCandidate(paint.widths, generousSlotOf(paint.painted), dpr));
      // Todos los archivos salen de la imagen del cierre de este libro, no de la del otro.
      const own = path.parse(closingImageFileOf(book)).name;
      const others = path.parse(closingImageFileOf(other)).name;
      const { urls } = pictureUrlsOf(markup);
      for (const candidate of urls) {
        expect(candidate, `${candidate} no es ${own}`).toContain(own);
        expect(candidate).not.toContain(others);
      }
    });

    // Nitidez del cierre (incidencia de QA: a 1440 px Susurros cargaba el archivo de 540 px para
    // pintar 736). En contextos nuevos, sin caché, a varias anchuras y con DPR 1 y 2: el archivo
    // que carga el navegador llega al ancho pintado × DPR, o es el mayor del srcset si el original
    // no da para tanto; y no es más ancho que el que pediría un sizes holgado (no descarga de más).
    // Los proyectos de 390 px miden anchuras de móvil y los dos lados de 42rem (671 y 672: a 672
    // la tarjeta pasa a dos columnas y la caja es estrecha y alta, el peor caso, también para la
    // imagen cuadrada de Lamentos); los de 1440, tableta ancha, los dos lados de 70rem (1119 y
    // 1120, donde cambia el sizes actual) y escritorio. Sin JavaScript igual: la elección es del
    // navegador.
    test('loads a closing file at least as wide as the painted cover image, and not much wider, at several widths and at DPR 1 and 2', async ({
      browser,
    }) => {
      const use = test.info().project.use;
      const widths =
        (use.viewport?.width ?? 0) < 672
          ? [390, 660, 671, 672, 700, 820]
          : [1024, 1119, 1120, 1280, 1440, 1920];
      const failures: string[] = [];
      for (const width of widths)
        for (const deviceScaleFactor of [1, 2]) {
          const context = await browser.newContext({
            viewport: { width, height: 900 },
            deviceScaleFactor,
            baseURL: use.baseURL,
            javaScriptEnabled: use.javaScriptEnabled !== false,
          });
          try {
            const target = await context.newPage();
            await openClosing(target, url, book);
            const paint = await closingPaintOf(target, book);
            expect(paint.objectFit).toBe('cover');
            const needed = Math.min(paint.painted * deviceScaleFactor, paint.widest);
            const allowed = pickCandidate(
              paint.widths,
              generousSlotOf(paint.painted),
              deviceScaleFactor,
            );
            const where = `${width} px, DPR ${deviceScaleFactor}: carga ${paint.picked}w para pintar ${(paint.painted * deviceScaleFactor).toFixed(0)} px (caja ${paint.box.width.toFixed(0)} × ${paint.box.height.toFixed(0)}, sizes «${paint.sizes}»)`;
            if (paint.picked < needed * 0.98) failures.push(where);
            if (paint.picked > allowed)
              failures.push(`${where}: descarga de más, bastaba ${allowed}w`);
          } finally {
            await context.close();
          }
        }
      expect(failures).toEqual([]);
    });

    test('reaches the three actions with Tab in order (Amazon, excerpt, other book), each with a visible focus ring', async ({
      page,
    }) => {
      await openClosing(page, url, book);
      const amazon = amazonLinksOf(page).first();
      const excerpt = excerptLinksOf(page).first();
      const next = otherBookLinksOf(page, book).first();
      await excerpt.focus();
      await page.keyboard.press('Shift+Tab');
      await expect(amazon, 'Shift+Tab desde el fragmento no vuelve al botón').toBeFocused();
      await expectVisibleFocus(page, 'Ver en Amazon');
      await page.keyboard.press('Tab');
      await expect(excerpt, 'Tab desde el botón no va al fragmento').toBeFocused();
      await expectVisibleFocus(page, 'fragmento');
      await page.keyboard.press('Tab');
      await expect(next, 'Tab desde el fragmento no va al otro libro').toBeFocused();
      await expectVisibleFocus(page, 'otro libro');
    });

    test('styles the heading, the text and the italics like the mockup', async ({ page }) => {
      await openClosing(page, url, book);
      const width = page.viewportSize()?.width ?? 0;
      // .closing-copy h4: Instrument Serif 400 de clamp(2.1rem, 3.35vw, 3.1rem) en paper, sin
      // margen arriba (lo anula .closing-copy h4) y .9rem debajo.
      const heading = await stylesOf(closingHeadingOf(page, book), [
        'font-family',
        'font-weight',
        'font-size',
        'color',
        'margin-top',
        'margin-bottom',
      ]);
      expect(heading['font-family']).toMatch(/^"?Instrument Serif"?/);
      expect(heading['font-weight']).toBe('400');
      expectPx(
        heading['font-size'] ?? '',
        clampPx(33.6, 3.35, 49.6, width),
        'tamaño del titular',
        0.5,
      );
      expectColor(heading.color ?? '', colors.paper, 'color del titular');
      expectPx(heading['margin-top'] ?? '', 0, 'margen sobre el titular', 0.5);
      expectPx(heading['margin-bottom'] ?? '', 0.9 * 16, 'margen bajo el titular', 0.5);
      // .closing-copy p: muted y 30rem como máximo.
      const paragraph = mainOf(page).locator('p', { hasText: closingText });
      await expect(paragraph).toHaveCount(1);
      const text = await stylesOf(paragraph, ['color', 'max-width']);
      expectColor(text.color ?? '', colors.muted, 'color del texto');
      expectPx(text['max-width'] ?? '', 30 * 16, 'ancho máximo del texto', 0.5);
      // Las cursivas se ven en cursiva: la del título del otro libro y las del texto.
      const italics = [
        otherBookLinksOf(page, book).first().locator('em'),
        ...(await paragraph.locator('em').all()),
      ];
      for (const italic of italics)
        expect((await stylesOf(italic, ['font-style']))['font-style']).toBe('italic');
    });

    test('at 390 px keeps the mockup spacing: 2rem above the card and 1.5rem of padding around the text', async ({
      page,
    }) => {
      await page.setViewportSize({ width: 390, height: 844 });
      await openClosing(page, url, book);
      await page.evaluate(() => document.fonts.ready.then(() => undefined));
      const spacing = await requireClosingSpacing(page, book);
      // .book-closing { margin-top: 2rem } por debajo de 42rem.
      expect(spacing.gapAbove, 'separación sobre el cierre').toBeGreaterThanOrEqual(2 * 16 - 0.5);
      // .closing-copy { padding: clamp(1.5rem, 3.4vw, 3.25rem) }: 1.5rem a 390 px.
      expect(Math.abs(spacing.headingInset - clampPx(24, 3.4, 52, 390))).toBeLessThanOrEqual(1);
    });

    test('at 1440 px keeps the mockup spacing and centres the text vertically next to the image', async ({
      page,
    }) => {
      await page.setViewportSize({ width: 1440, height: 900 });
      await openClosing(page, url, book);
      await page.evaluate(() => document.fonts.ready.then(() => undefined));
      const spacing = await requireClosingSpacing(page, book);
      // .book-closing { margin-top: clamp(2.25rem, 5vw, 4.5rem) }: 4.5rem a 1440 px.
      expect(spacing.gapAbove, 'separación sobre el cierre').toBeGreaterThanOrEqual(
        clampPx(36, 5, 72, 1440) - 0.5,
      );
      // .closing-copy { padding: clamp(1.5rem, 3.4vw, 3.25rem) }: 3.4vw a 1440 px.
      expect(Math.abs(spacing.headingInset - clampPx(24, 3.4, 52, 1440))).toBeLessThanOrEqual(1);
      // .closing-copy { justify-content: center }: el texto, centrado en la altura de la tarjeta.
      expect(Math.abs(spacing.copyCenter - spacing.blockCenter)).toBeLessThanOrEqual(2);
    });
  });

  test.describe(`served HTML of the closing on ${url} (no JavaScript involved)`, () => {
    test('already contains, after the story list, the closing h2, its text, its picture and the three actions', async ({
      request,
    }) => {
      const response = await request.get(url);
      expect(response.status()).toBe(200);
      const html = await response.text();
      const main = html.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i)?.[1] ?? '';
      const listEnd = main.lastIndexOf('</ol>');
      expect(listEnd, 'no está la lista de relatos').toBeGreaterThan(0);
      const after = main.slice(listEnd);
      const h2s = [...after.matchAll(/<h2\b[^>]*>([\s\S]*?)<\/h2>/gi)].map((match) => ({
        text: normalizeSpace(textNodesOf(match[1] ?? '').join(' ')),
        index: match.index ?? 0,
      }));
      const heading = h2s.find(
        ({ text }) => text === normalizeSpace(plainOf(book.data.closing.heading)),
      );
      expect(heading, 'el titular del cierre no está detrás de la lista').toBeDefined();
      const closing = after.slice(heading?.index ?? 0);
      // Sin etiquetas (la cursiva parte el texto en varios nodos) y sin asteriscos.
      expect(
        normalizeSpace(
          decodeEntities(
            closing.replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, '').replace(/<[^>]+>/g, ''),
          ),
        ),
      ).toContain(closingText);
      expect(textNodesOf(closing).join(' ')).not.toContain('*');
      for (const italic of markedItalicsOf(book.data.closing.text))
        expect(closing).toMatch(new RegExp(`<em\\b[^>]*>\\s*${escapeRegExp(italic)}\\s*</em>`));
      // La imagen, antes del titular, con su alt.
      const beforeHeading = after.slice(0, heading?.index ?? 0);
      const images = tagsOf(beforeHeading, 'img').filter(
        (tag) => decodeEntities(attrOf(tag, 'alt') ?? '') === book.data.closing.alt,
      );
      expect(images).toHaveLength(1);
      expect(attrOf(images[0] ?? '', 'width')).toMatch(/^\d+$/);
      expect(attrOf(images[0] ?? '', 'height')).toMatch(/^\d+$/);
      expect(
        tagsOf(beforeHeading, 'source')
          .map((tag) => attrOf(tag, 'type'))
          .slice(-2),
      ).toEqual(['image/avif', 'image/webp']);

      const anchors = [
        ...closing.matchAll(/<a\b((?:[^>"']|"[^"]*"|'[^']*')*)>([\s\S]*?)<\/a>/gi),
      ].map((match) => ({ tag: `<a${match[1] ?? ''}>`, inner: match[2] ?? '' }));
      expect(anchors.map(({ tag }) => decodeEntities(attrOf(tag, 'href') ?? ''))).toEqual(
        hrefsOf(),
      );
      const [amazon, excerpt, next] = anchors;
      for (const [label, anchor] of [
        ['amazon', amazon],
        ['excerpt', excerpt],
      ] as const) {
        expect(attrOf(anchor?.tag ?? '', 'target'), label).toBe('_blank');
        expect(relTokensOf(attrOf(anchor?.tag ?? '', 'rel') ?? null), label).toContain('noopener');
        expect(anchor?.tag ?? '', label).not.toMatch(/\shidden\b/);
      }
      expect(normalizeSpace(textNodesOf(amazon?.inner ?? '').join(' '))).toBe(actionTexts().amazon);
      const amazonName = decodeEntities(attrOf(amazon?.tag ?? '', 'aria-label') ?? '');
      expect(amazonName.startsWith(actionTexts().amazon), amazonName).toBe(true);
      expect(amazonName).toContain(title);
      expect(normalizeSpace(textNodesOf(excerpt?.inner ?? '').join(' '))).toBe(
        actionTexts().excerpt,
      );
      expect(attrOf(next?.tag ?? '', 'target')).toBeUndefined();
      expect(next?.inner ?? '').toMatch(
        new RegExp(`<em\\b[^>]*>\\s*${escapeRegExp(otherTitle)}\\s*</em>`),
      );
      expect(normalizeSpace(textNodesOf(next?.inner ?? '').join(' '))).toBe(otherBookNameOf(book));
      // Nada detrás del cierre en main.
      const lastAnchorEnd = closing.lastIndexOf('</a>');
      expect(textNodesOf(closing.slice(lastAnchorEnd + 4))).toEqual([]);
      expect(closing.slice(lastAnchorEnd + 4)).not.toMatch(/<(a|button|img|picture|svg|h[1-6])\b/i);
    });

    test('never links the Amazon edition or the excerpt of the other book', async ({ request }) => {
      const html = await (await request.get(url)).text();
      expect(html).not.toContain(otherEdition?.asin ?? '—');
      expect(decodeEntities(html)).not.toContain(other.data.excerpt);
      expect(html).toContain(edition?.url ?? '—');
      expect(decodeEntities(html)).toContain(book.data.excerpt);
    });
  });
}

// La cursiva del cierre de Lamentos (content-model.md, «Cursiva y salto de línea»): los dos
// títulos en <em>, como el <i> del mockup, y sin los asteriscos del YAML.
test.describe('the closing text of «Lamentos de terror» on /lamentos-de-terror/', () => {
  test('shows both titles in <em> and no asterisks', async ({ page }) => {
    const lamentos = books.find(({ id }) => id === 'lamentos-de-terror');
    if (!lamentos) throw new Error('Falta Lamentos de terror');
    expect(lamentos.data.closing.text).toContain('*Lamentos de terror*');
    expect(lamentos.data.closing.text).toContain('*Susurros de terror*');
    await openClosing(page, bookPath(lamentos), lamentos);
    const structure = await requireClosingStructure(page, lamentos);
    expect(structure.textParagraph?.ems).toEqual(['Lamentos de terror', 'Susurros de terror']);
    expect(structure.blockText).toContain(
      'Lamentos de terror continúa la noche que empezó en Susurros de terror.',
    );
    expect(structure.blockText).not.toContain('*');
  });
});

// Código de AmazonButton y de la plantilla: el botón usa lib/links.ts y el texto de ui.json, sin
// URL, ASIN ni textos escritos; acepta la posición para el PR-07 sin pintar nada con ella todavía.
const readAmazonButton = () => {
  const file = path.join(root, amazonButtonComponent);
  expect(existsSync(file), `no existe ${amazonButtonComponent}`).toBe(true);
  return readFileSync(file, 'utf8');
};

test.describe(`${amazonButtonComponent}: the link of lib/links.ts with the text of ui.json`, () => {
  test('builds the URL with amazonLink from src/lib/links.ts and takes the book, the format and the position', () => {
    const source = readAmazonButton();
    expect(source).toMatch(
      /import\s*\{[^}]*\bamazonLink\b[^}]*\}\s*from\s*['"][./]*lib\/links(\.ts)?['"]/,
    );
    expect(source).toMatch(/\bamazonLink\s*\(/);
    // El formato que recibe el botón llega a amazonLink: sin él, un format="paperback" daría la
    // primera edición.
    expect(source).toMatch(/\bamazonLink\s*\([^()]*,[^()]*\bformat\b[^()]*\)/);
    const frontmatter = source.match(/^---([\s\S]*?)\n---/)?.[1] ?? '';
    expect(frontmatter).toMatch(/\bbook\s*:/);
    expect(frontmatter).toMatch(/\bformat\s*\?\s*:/);
    expect(frontmatter).toMatch(/\bposition\s*\?\s*:/);
    expect(source).toMatch(/\bui\.amazon\.label\b/);
  });

  test('opens in a new tab with rel noopener and writes no URL, ASIN, text or analytics attribute', () => {
    const source = readAmazonButton();
    const markup = componentMarkupOf(source);
    expect(markup).toMatch(/<a\b/);
    expect(source).toMatch(/\starget=(?:"_blank"|\{\s*['"]_blank['"]\s*\})/);
    expect(source).toMatch(
      /\srel=(?:"[^"]*\bnoopener\b[^"]*"|\{\s*['"][^'"]*\bnoopener\b[^'"]*['"]\s*\})/,
    );
    expect(source).not.toMatch(/amazon\.es/i);
    expect(source).not.toMatch(/\bB0[A-Z0-9]{8}\b/);
    expect(source).not.toContain(actionTexts().amazon);
    for (const book of books) expect(source).not.toContain(book.data.title);
    expect(markup).not.toMatch(/\sdata-(?!astro-)[a-z-]+=/);
    const texts = [...markup.matchAll(/>([^<>]*)</g)]
      .map((match) => (match[1] ?? '').replace(/\{\}/g, '').trim())
      .filter((text) => /\p{L}/u.test(text));
    expect(texts).toEqual([]);
  });

  test('is used by the book page inside MediaBlock closing, after the stories and the carousel', () => {
    readAmazonButton();
    const source = readTemplate();
    expect(source).toMatch(
      /import\s+AmazonButton\s+from\s+['"][./]*components\/AmazonButton(\.astro)?['"]/,
    );
    const markup = source.replace(/^---[\s\S]*?\n---/, '');
    const closingStart = markup.search(
      /<MediaBlock\b[^>]*?\bvariant=(?:"closing"|\{\s*['"]closing['"]\s*\})/,
    );
    expect(closingStart, 'no hay <MediaBlock variant="closing">').toBeGreaterThan(0);
    expect(closingStart).toBeGreaterThan(markup.search(/<StoryCarousel\b/));
    expect(closingStart).toBeGreaterThan(markup.lastIndexOf('</ol>'));
    const closingEnd = markup.indexOf('</MediaBlock>', closingStart);
    expect(closingEnd, 'el MediaBlock closing no tiene slot').toBeGreaterThan(closingStart);
    const slot = markup.slice(closingStart, closingEnd);
    expect(slot).toMatch(/<AmazonButton\b/);
    expect(slot).toMatch(/\bexcerpt\b/);
    // Los textos del fragmento y del otro libro salen de ui.json (bookActions).
    expect(source).toMatch(/\bbookActions\b/);
    expect(source).toMatch(/\bnextBook\b/);
    expect(source).toMatch(/\bpreviousBook\b/);
    // Los datos del cierre salen de la entrada del libro.
    expect(markup).toMatch(/closing\.(image|alt|heading|text)\b|\.\.\.\s*\w*closing/);
  });
});

// Los textos del cierre viven solo en ui.json: ningún archivo de src/ fuera de src/content/ los
// copia (la copia compilada comprueba además que salen de allí).
test.describe('closing action texts only in ui.json', () => {
  test('no file of src/ outside src/content/ contains the texts of the closing actions', () => {
    const texts = Object.values(actionTexts());
    const files = listFiles(path.join(root, 'src')).filter(
      (file) =>
        !file.startsWith(path.join(root, 'src/content') + path.sep) &&
        /\.(astro|ts|tsx|js|mjs|css)$/.test(file),
    );
    expect(files.length).toBeGreaterThan(0);
    const copies = files.flatMap((file) => {
      const source = readFileSync(file, 'utf8');
      return texts
        .filter((text) => source.includes(text))
        .map((text) => `${path.relative(root, file)}: ${text}`);
    });
    expect(copies).toEqual([]);
  });
});

// Compila una copia con otros textos del cierre en ui.json, otra edición y otro fragmento para
// Susurros y los number de los libros intercambiados, y la sirve con page.route: el botón sigue a
// la colección y a ui.json, y el comienzo del enlace al otro libro sale de number (Susurros pasa a
// ser el segundo: su cierre lleva a Lamentos con «Empezar por»).
test.describe('closing built from a copy with other texts, edition, excerpt and order', () => {
  test.describe.configure({ timeout: 240_000 });

  test('takes the URLs from the books collection, the texts from ui.json and the direction from number', async ({
    browser,
  }) => {
    test.skip(test.info().project.name !== 'mobile', 'compila una sola vez, en mobile');
    const susurros = books.find(({ id }) => id === 'susurros-de-terror');
    const lamentos = books.find(({ id }) => id === 'lamentos-de-terror');
    if (!susurros || !lamentos) throw new Error('Faltan los libros');
    const dir = copyProject();
    try {
      const original = readUi(dir);
      const texts = {
        amazon: 'Comprar & «prueba»',
        excerpt: 'Muestra & «prueba»',
        nextBook: 'Después & va',
        previousBook: 'Antes & va',
      };
      writeUiInCopy(dir, {
        ...original,
        amazon: { label: texts.amazon },
        bookActions: {
          excerpt: texts.excerpt,
          nextBook: texts.nextBook,
          previousBook: texts.previousBook,
        },
      });
      const asin = 'B0TESTAAAA';
      const editionUrl = `https://www.amazon.es/dp/${asin}`;
      const excerpt = 'https://muestras.example/susurros-de-terror/';
      const susurrosFile = path.join(booksDir(dir), `${susurros.id}.yaml`);
      let source = readFileSync(susurrosFile, 'utf8');
      expect(source.split('B0FVQFTXS6')).toHaveLength(3);
      expect(source).toContain(susurros.data.excerpt);
      source = source.replaceAll('B0FVQFTXS6', asin).replace(susurros.data.excerpt, excerpt);
      // Y un texto del cierre con cursiva, salto de línea, «&» y algo que parece HTML: pasa por la
      // función de cursiva, que pinta <em> y <br> y escapa lo demás.
      const closingLine = `  text: ${susurros.data.closing.text}`;
      expect(source.split(closingLine)).toHaveLength(2);
      source = source.replace(
        closingLine,
        '  text: "Una *pista* & <b>nada</b>\\nOtra línea del cierre"',
      );
      writeFileSync(susurrosFile, source);
      for (const book of books) {
        const file = path.join(booksDir(dir), `${book.id}.yaml`);
        const yaml = readFileSync(file, 'utf8');
        expect(yaml).toMatch(new RegExp(`^number: ${book.data.number}$`, 'm'));
        writeFileSync(
          file,
          yaml.replace(/^number: \d+$/m, `number: ${books.length + 1 - book.data.number}`),
        );
      }
      const swapped = readBooks(dir);
      expect(swapped.map(({ id }) => id)).toEqual(['lamentos-de-terror', 'susurros-de-terror']);
      const result = buildCopy(dir);
      expect(result.status, result.output).toBe(0);

      const baseURL = test.info().project.use.baseURL ?? 'http://localhost:4321';
      const context = await browser.newContext({ viewport: { width: 390, height: 844 }, baseURL });
      try {
        await context.route(`${baseURL}/**`, async (route) => {
          const { pathname } = new URL(route.request().url());
          let file = path.join(result.outDir, decodeURIComponent(pathname));
          if (pathname.endsWith('/')) file = path.join(file, 'index.html');
          if (!existsSync(file)) return route.fulfill({ status: 404, body: 'Not found' });
          return route.fulfill({ path: file });
        });
        const page = await context.newPage();
        page.setDefaultTimeout(10_000);

        // Susurros: la edición y el fragmento nuevos, los textos nuevos y, como ahora es el
        // segundo, «Antes & va Lamentos de terror».
        expect((await page.goto(bookPath(susurros)))?.status()).toBe(200);
        const amazon = mainOf(page).getByRole('link', {
          name: new RegExp(`^${escapeRegExp(texts.amazon)}`),
        });
        await expect(amazon).toHaveCount(1);
        await expect(amazon).toHaveAttribute('href', editionUrl);
        await expect(amazon).toHaveAccessibleName(new RegExp(escapeRegExp(susurros.data.title)));
        // El nombre accesible empieza por el texto visible nuevo, no por el de siempre.
        await expect(amazon).toHaveAccessibleName(new RegExp(`^${escapeRegExp(texts.amazon)}`));
        await expect(amazon).toHaveAttribute('target', '_blank');
        expect(normalizeSpace(await amazon.innerText())).toBe(texts.amazon);
        const sample = mainOf(page).getByRole('link', {
          name: new RegExp(`^${escapeRegExp(texts.excerpt)}`),
        });
        await expect(sample).toHaveCount(1);
        await expect(sample).toHaveAttribute('href', excerpt);
        await expect(sample).toHaveAttribute('target', '_blank');
        expect(relTokensOf(await sample.getAttribute('rel'))).toContain('noopener');
        // El texto del cierre: <em> para la cursiva, <br> para el salto y el resto como texto.
        const closingParagraph = await page.evaluate(() => {
          const paragraph = [...document.querySelectorAll('main p')].find((element) =>
            (element.textContent ?? '').includes('Otra línea del cierre'),
          );
          return paragraph
            ? {
                text: paragraph.textContent ?? '',
                ems: [...paragraph.querySelectorAll('em')].map((em) => em.textContent),
                breaks: paragraph.querySelectorAll('br').length,
                bold: paragraph.querySelectorAll('b').length,
              }
            : null;
        });
        expect(closingParagraph, 'no está el texto nuevo del cierre').not.toBeNull();
        expect(closingParagraph?.ems).toEqual(['pista']);
        expect(closingParagraph?.breaks).toBe(1);
        expect(closingParagraph?.bold).toBe(0);
        expect(closingParagraph?.text).toContain('& <b>nada</b>');
        expect(closingParagraph?.text).not.toContain('*');
        const toLamentos = mainOf(page).getByRole('link', {
          name: `${texts.previousBook} ${lamentos.data.title}`,
          exact: true,
        });
        await expect(toLamentos).toHaveCount(1);
        await expect(toLamentos).toHaveAttribute('href', bookPath(lamentos));
        const html = await page.content();
        expect(html).not.toContain('B0FVQFTXS6');
        for (const text of Object.values(actionTextsOf(original)))
          expect(normalizeSpace(await mainOf(page).innerText())).not.toContain(text);

        // Lamentos, ahora el primero: «Después & va Susurros de terror».
        expect((await page.goto(bookPath(lamentos)))?.status()).toBe(200);
        const toSusurros = mainOf(page).getByRole('link', {
          name: `${texts.nextBook} ${susurros.data.title}`,
          exact: true,
        });
        await expect(toSusurros).toHaveCount(1);
        await expect(toSusurros).toHaveAttribute('href', bookPath(susurros));
        await expect(
          mainOf(page).getByRole('link', { name: new RegExp(`^${escapeRegExp(texts.amazon)}`) }),
        ).toHaveAttribute('href', lamentos.data.editions[0]?.url ?? '');
      } finally {
        await context.close();
      }
    } finally {
      removeDir(dir);
    }
  });
});

// Ficha del libro (docs/specs/003-libro.md, tarea 11 del plan; frontend.md, «BookDetails»): una
// sección con titular h2 y una lista de definición entre los relatos (con sus flechas) y el
// cierre. Filas, en este orden, de género, relatos, páginas, idioma y fecha de publicación; la que
// no tiene dato no se pinta. Hoy los dos libros no tienen páginas ni fecha: solo se ven género,
// relatos e idioma. Etiquetas, titular y nombre del idioma («Español» para el código es) salen de
// ui.json (bookDetails). El mockup no tiene ficha: se compone con los márgenes del gutter y el
// titular en serif, como las secciones vecinas. Las copias con páginas, fecha y null las compila
// tests/unit/book-details.test.ts.

interface DetailsTexts {
  heading: string;
  labels: Ui['bookDetails']['labels'];
  languages: Record<string, string>;
}

// Textos de la ficha en ui.json. Si faltan, la prueba falla con un mensaje claro en lugar de un
// «Cannot read properties of undefined».
const detailsTextsOf = (source: Partial<Pick<Ui, 'bookDetails'>>): DetailsTexts => {
  const texts = source.bookDetails;
  const labels = texts?.labels;
  const missing = [
    typeof texts?.heading === 'string' ? null : 'bookDetails.heading',
    ...(['genre', 'stories', 'pages', 'language', 'publicationDate'] as const).map((key) =>
      typeof labels?.[key] === 'string' ? null : `bookDetails.labels.${key}`,
    ),
    texts?.languages && typeof texts.languages === 'object' ? null : 'bookDetails.languages',
  ].filter(Boolean);
  if (!texts || missing.length > 0)
    throw new Error(`ui.json no tiene los textos de la ficha; faltan: ${missing.join(', ')}`);
  return texts;
};
const detailsTexts = () => detailsTextsOf(ui);

// Filas que se esperan hoy: género, número de relatos e idioma por su nombre visible.
const expectedDetailsRows = (book: Book) => {
  const texts = detailsTexts();
  return [
    { term: texts.labels.genre, definition: book.data.details.genre },
    { term: texts.labels.stories, definition: String(book.data.details.stories) },
    {
      term: texts.labels.language,
      definition: texts.languages[book.data.details.language] ?? '—',
    },
  ];
};

const detailsHeadingOf = (page: Page) =>
  mainOf(page).getByRole('heading', { level: 2, name: detailsTexts().heading, exact: true });

// Abre la página y exige el titular de la ficha: sin él, las pruebas que miden esperarían hasta
// agotar el tiempo en lugar de fallar enseguida.
const openDetails = async (page: Page, url: string) => {
  await openBook(page, url);
  await expect(detailsHeadingOf(page), 'no está el titular h2 de la ficha').toHaveCount(1);
};

interface DetailsStructure {
  headingTag: string;
  headingCount: number;
  // Listas de definición de main y si la de la ficha va detrás de su titular.
  listsInMain: number;
  listAfterHeading: boolean;
  // Hijos directos de la lista: dt, dd o div que agrupa un dt y su dd.
  children: { tag: string; inner: string[] }[];
  // dt y dd de la lista, en el orden del documento.
  sequence: [string, string][];
  pairs: { term: string; definition: string }[];
  // dt sin dd detrás o dd sin dt delante.
  orphans: number;
  afterList: boolean;
  afterPager: boolean;
  pagerButtons: number;
  beforeClosing: boolean;
  insideStoryList: boolean;
  insideClosing: boolean;
  // Niveles de los titulares de main en el orden del documento.
  headingLevels: number[];
  detailsHeadingIndex: number;
  // Texto visible de la sección (el antecesor más cercano del titular que contiene la lista).
  sectionText: string;
}

const detailsStructureOf = (page: Page, book: Book): Promise<DetailsStructure | null> =>
  page.evaluate(
    ({ heading, closingHeading, carousel }) => {
      const normalize = (value: string) => value.replace(/\s+/g, ' ').trim();
      const main = document.querySelector('main');
      if (!main) return null;
      const headings = [...main.querySelectorAll('h1, h2, h3, h4, h5, h6')] as HTMLElement[];
      const matching = headings.filter((element) => normalize(element.innerText) === heading);
      const title = matching[0];
      if (!title) return null;
      const follows = (first: Node, second: Node) =>
        !!(first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING) &&
        !first.contains(second) &&
        !second.contains(first);
      const lists = [...main.querySelectorAll('dl')];
      const list = lists.find((element) => follows(title, element)) ?? null;
      if (!list) return null;
      let section: HTMLElement | null = title.parentElement;
      while (section && !section.contains(list)) section = section.parentElement;
      if (!section) return null;
      const closing = headings.find(
        (element) => element.tagName === 'H2' && normalize(element.innerText) === closingHeading,
      );
      const storyList = main.querySelector('ol');
      const pagerButtons = [...main.querySelectorAll('button')].filter((button) =>
        carousel.includes(button.getAttribute('aria-label') ?? ''),
      );
      const items = [...list.querySelectorAll('dt, dd')] as HTMLElement[];
      const sequence = items.map(
        (item) =>
          [item.tagName.toLowerCase(), normalize(item.textContent ?? '')] as [string, string],
      );
      const pairs: { term: string; definition: string }[] = [];
      let orphans = 0;
      items.forEach((item, index) => {
        const next = items[index + 1];
        const previous = items[index - 1];
        if (item.tagName === 'DT') {
          if (next?.tagName === 'DD')
            pairs.push({
              term: normalize(item.textContent ?? ''),
              definition: normalize(next.textContent ?? ''),
            });
          else orphans += 1;
        } else if (previous?.tagName !== 'DT') orphans += 1;
      });
      const isInside = (element: Element, container: Element | null | undefined) =>
        !!container && container.contains(element);
      let closingBlock: HTMLElement | null = closing?.parentElement ?? null;
      while (closingBlock && closingBlock !== main && !closingBlock.querySelector('img'))
        closingBlock = closingBlock.parentElement;
      return {
        headingTag: title.tagName.toLowerCase(),
        headingCount: matching.length,
        listsInMain: lists.length,
        listAfterHeading: follows(title, list),
        children: [...list.children].map((child) => ({
          tag: child.tagName.toLowerCase(),
          inner: [...child.children].map((inner) => inner.tagName.toLowerCase()),
        })),
        sequence,
        pairs,
        orphans,
        afterList: !!storyList && follows(storyList, section),
        afterPager:
          pagerButtons.length > 0 && pagerButtons.every((button) => follows(button, section)),
        pagerButtons: pagerButtons.length,
        beforeClosing: !!closing && follows(section, closing),
        insideStoryList: !!section.closest('ol, ul, li'),
        insideClosing: !!closingBlock && closingBlock !== main && isInside(section, closingBlock),
        headingLevels: headings.map((element) => Number(element.tagName.slice(1))),
        detailsHeadingIndex: headings.indexOf(title),
        sectionText: normalize(section.innerText),
      };
    },
    {
      heading: detailsTexts().heading,
      closingHeading: normalizeSpace(plainOf(book.data.closing.heading)),
      carousel: [ui.carousel.previous, ui.carousel.next],
    },
  );

const requireDetailsStructure = async (page: Page, book: Book) => {
  const structure = await detailsStructureOf(page, book);
  expect(
    structure,
    'no hay una ficha: un titular h2 con el texto de ui.json seguido de una lista de definición',
  ).not.toBeNull();
  if (!structure) throw new Error('sin ficha');
  return structure;
};

// Cajas de la sección de la ficha, de su titular y de cada dt y dd, en la ventana actual.
const detailsBoxesOf = (page: Page) =>
  page.evaluate((heading) => {
    const normalize = (value: string) => value.replace(/\s+/g, ' ').trim();
    const title = [...document.querySelectorAll('main h2')].find(
      (element) => normalize((element as HTMLElement).innerText) === heading,
    );
    if (!title) return null;
    let section: Element | null = title.parentElement;
    while (section && !section.querySelector('dl')) section = section.parentElement;
    const list = section?.querySelector('dl');
    if (!section || !list) return null;
    const box = (element: Element) => {
      const rect = element.getBoundingClientRect();
      return {
        left: rect.left,
        right: rect.right,
        top: rect.top,
        bottom: rect.bottom,
        width: rect.width,
        height: rect.height,
      };
    };
    // Una fila oculta solo a la vista (sr-only: 1 px, clip) o recortada con puntos suspensivos
    // tendría caja, pero no se leería.
    const itemBox = (element: Element) => {
      const style = getComputedStyle(element);
      return {
        ...box(element),
        tag: element.tagName.toLowerCase(),
        fontSize: parseFloat(style.fontSize),
        clipped:
          (style.clip !== 'auto' && style.clip !== '') ||
          style.clipPath !== 'none' ||
          Number(style.opacity) === 0 ||
          style.visibility !== 'visible' ||
          (style.overflow !== 'visible' &&
            (element as HTMLElement).scrollWidth > (element as HTMLElement).clientWidth + 1),
      };
    };
    return {
      section: box(section),
      heading: box(title),
      list: { ...box(list), scrollWidth: list.scrollWidth, clientWidth: list.clientWidth },
      items: [...list.querySelectorAll('dt, dd')].map(itemBox),
      page: {
        scrollWidth: document.documentElement.scrollWidth,
        clientWidth: document.documentElement.clientWidth,
      },
    };
  }, detailsTexts().heading);

test.describe('book details texts and data used by these tests', () => {
  test('ui.json has the heading, the five row labels and the name of the language of the books', () => {
    const texts = detailsTexts();
    expect(Object.keys(texts.labels).sort()).toEqual([
      'genre',
      'language',
      'pages',
      'publicationDate',
      'stories',
    ]);
    for (const book of books)
      expect(texts.languages[book.data.details.language], book.id).toEqual(expect.any(String));
    // Seis textos distintos: ninguna fila se confunde con otra ni con el titular.
    const all = [texts.heading, ...Object.values(texts.labels)];
    expect(new Set(all).size).toBe(6);
  });

  test('the two books have genre, stories and language, and lack pages and publication date', () => {
    expect(books.map(({ data }) => data.details.genre)).toEqual([
      'Relatos de terror',
      'Relatos de terror',
    ]);
    expect(books.map(({ data }) => data.details.stories)).toEqual([10, 7]);
    expect(books.map(({ data }) => data.details.language)).toEqual(['es', 'es']);
    for (const book of books) {
      expect(book.data.details.pages ?? null, book.id).toBeNull();
      expect(book.data.details.publicationDate ?? null, book.id).toBeNull();
    }
  });
});

for (const book of books) {
  const url = bookPath(book);

  test.describe(`book details on ${url}`, () => {
    test('goes after the stories and the carousel pager and before the closing, outside both', async ({
      page,
    }) => {
      await openDetails(page, url);
      const structure = await requireDetailsStructure(page, book);
      expect(structure.insideStoryList, 'la ficha está dentro de la lista de relatos').toBe(false);
      expect(structure.afterList, 'la ficha no va detrás de la lista de relatos').toBe(true);
      expect(structure.pagerButtons, 'no están las flechas del carrusel').toBe(2);
      expect(structure.afterPager, 'la ficha no va detrás de las flechas del carrusel').toBe(true);
      expect(structure.beforeClosing, 'la ficha no va delante del cierre').toBe(true);
      expect(structure.insideClosing, 'la ficha está dentro del bloque del cierre').toBe(false);
      // Una sola ficha en la página.
      expect(structure.headingCount).toBe(1);
      expect(structure.listsInMain).toBe(1);
    });

    test(`shows the genre, ${book.data.details.stories} stories and the language, without rows for pages or publication date`, async ({
      page,
    }) => {
      await openDetails(page, url);
      const structure = await requireDetailsStructure(page, book);
      const texts = detailsTexts();
      expect(structure.pairs).toEqual(expectedDetailsRows(book));
      expect(structure.sequence).toEqual(
        expectedDetailsRows(book).flatMap(({ term, definition }) => [
          ['dt', term],
          ['dd', definition],
        ]),
      );
      // Ni las etiquetas de los datos que faltan ni restos de ellos.
      const mainText = normalizeSpace(await mainOf(page).innerText());
      expect(mainText).not.toContain(texts.labels.pages);
      expect(mainText).not.toContain(texts.labels.publicationDate);
      expect(structure.sectionText).not.toMatch(/\b(null|undefined|NaN|Invalid Date)\b/);
      // El idioma por su nombre, no por el código.
      expect(structure.pairs.map(({ definition }) => definition)).not.toContain(
        book.data.details.language,
      );
      // La sección no tiene más texto que el titular y las filas.
      expect(structure.sectionText).toBe(
        normalizeSpace(
          [
            texts.heading,
            ...expectedDetailsRows(book).flatMap(({ term, definition }) => [term, definition]),
          ].join(' '),
        ),
      );
      // Cada término y cada valor se ven, con y sin JavaScript.
      const list = mainOf(page).locator('dl');
      await expect(list.getByRole('term')).toHaveCount(3);
      await expect(list.getByRole('definition')).toHaveCount(3);
      for (const { term, definition } of expectedDetailsRows(book)) {
        await expect(list.getByRole('term').filter({ hasText: term })).toBeVisible();
        await expect(
          list
            .getByRole('definition')
            .filter({ hasText: new RegExp(`^\\s*${escapeRegExp(definition)}\\s*$`) }),
        ).toBeVisible();
      }
    });

    test('associates each label with its value (dt and dd) and keeps the heading levels without skips', async ({
      page,
    }) => {
      await openDetails(page, url);
      const structure = await requireDetailsStructure(page, book);
      expect(structure.headingTag).toBe('h2');
      expect(structure.listAfterHeading).toBe(true);
      expect(structure.orphans, 'hay un dt sin su dd o un dd sin su dt').toBe(0);
      // Hijos válidos de <dl>: dt y dd, o un div por fila con su dt y su dd.
      for (const child of structure.children) {
        if (child.tag === 'div') expect(child.inner).toEqual(['dt', 'dd']);
        else expect(['dt', 'dd']).toContain(child.tag);
      }
      // Sin saltos: un solo h1 al principio y cada titular a lo sumo un nivel por debajo del
      // anterior. El titular de la ficha, h2 como el último relato y el cierre.
      const levels = structure.headingLevels;
      expect(levels[0]).toBe(1);
      expect(levels.filter((level) => level === 1)).toHaveLength(1);
      levels.forEach((level, index) => {
        if (index > 0)
          expect(level, `salto de nivel en el titular ${index + 1}`).toBeLessThanOrEqual(
            (levels[index - 1] ?? 1) + 1,
          );
      });
      expect(levels[structure.detailsHeadingIndex]).toBe(2);
      expect(
        levels[structure.detailsHeadingIndex + 1],
        'el titular siguiente no es el h2 del cierre',
      ).toBe(2);
    });

    test('has its heading in the serif font of the theme, like the neighbouring sections', async ({
      page,
    }) => {
      await openDetails(page, url);
      const heading = detailsHeadingOf(page);
      await expect(heading).toBeVisible();
      const family = await heading.evaluate((element) => getComputedStyle(element).fontFamily);
      expect(family).toMatch(/^"?Instrument Serif"?/);
    });

    test('stays inside the gutters at the width of the project', async ({ page }) => {
      await openDetails(page, url);
      const width = page.viewportSize()?.width ?? 0;
      const boxes = await detailsBoxesOf(page);
      expect(boxes, 'no se pudo medir la ficha').not.toBeNull();
      if (!boxes) return;
      const gutter = gutterOf(width);
      for (const [label, box] of [
        ['sección', boxes.section],
        ['titular', boxes.heading],
        ['lista', boxes.list],
        ...boxes.items.map((item, index) => [`fila ${index + 1}`, item] as const),
      ] as const) {
        expect(box.left, `${label}: se sale por la izquierda`).toBeGreaterThanOrEqual(gutter - 1);
        expect(box.right, `${label}: se sale por la derecha`).toBeLessThanOrEqual(
          width - gutter + 1,
        );
      }
      expect(boxes.page.scrollWidth).toBeLessThanOrEqual(boxes.page.clientWidth);
    });

    test('does not cause horizontal scroll at 390 px, nor clip its rows', async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 844 });
      await openDetails(page, url);
      await detailsHeadingOf(page).scrollIntoViewIfNeeded();
      const boxes = await detailsBoxesOf(page);
      expect(boxes, 'no se pudo medir la ficha').not.toBeNull();
      if (!boxes) return;
      expect(boxes.page.scrollWidth, 'la página se desplaza en horizontal').toBeLessThanOrEqual(
        boxes.page.clientWidth,
      );
      expect(boxes.list.scrollWidth, 'la lista recorta su contenido').toBeLessThanOrEqual(
        boxes.list.clientWidth,
      );
      for (const item of [boxes.section, boxes.heading, boxes.list, ...boxes.items]) {
        expect(item.left).toBeGreaterThanOrEqual(0);
        expect(item.right).toBeLessThanOrEqual(390);
        expect(item.width).toBeGreaterThan(0);
        expect(item.height).toBeGreaterThan(0);
      }
      // Cada etiqueta y cada valor se leen enteros: con un cuerpo de letra legible, una línea de
      // alto como mínimo y sin recortes.
      boxes.items.forEach((item, index) => {
        const label = `${item.tag} ${Math.floor(index / 2) + 1}`;
        expect(item.fontSize, `${label}: letra demasiado pequeña`).toBeGreaterThanOrEqual(12);
        expect(item.height, `${label}: más bajo que una línea`).toBeGreaterThanOrEqual(
          item.fontSize * 0.8,
        );
        // Un sr-only mide 1 px; una cifra suelta («7»), algo más de media letra.
        expect(item.width, `${label}: sin ancho para su texto`).toBeGreaterThan(2);
        expect(item.clipped, `${label}: oculto o recortado`).toBe(false);
      });
    });

    test('lays out each value beside or below its own label, in the order of the rows', async ({
      page,
    }) => {
      await openDetails(page, url);
      await detailsHeadingOf(page).scrollIntoViewIfNeeded();
      const boxes = await detailsBoxesOf(page);
      expect(boxes, 'no se pudo medir la ficha').not.toBeNull();
      if (!boxes) return;
      const terms = boxes.items.filter(({ tag }) => tag === 'dt');
      const definitions = boxes.items.filter(({ tag }) => tag === 'dd');
      expect(terms).toHaveLength(3);
      expect(definitions).toHaveLength(3);
      const center = (box: { left: number; right: number; top: number; bottom: number }) => ({
        x: (box.left + box.right) / 2,
        y: (box.top + box.bottom) / 2,
      });
      const distance = (a: (typeof terms)[number], b: (typeof terms)[number]) =>
        Math.hypot(center(a).x - center(b).x, center(a).y - center(b).y);
      definitions.forEach((definition, index) => {
        const term = terms[index];
        if (!term) throw new Error(`sin dt ${index + 1}`);
        // A la derecha de su etiqueta, en la misma línea, o debajo de ella; nunca delante.
        const beside = definition.left >= term.right - 1 && definition.top < term.bottom;
        const below = definition.top >= term.bottom - 1;
        expect(beside || below, `valor ${index + 1}: no va al lado ni debajo de su etiqueta`).toBe(
          true,
        );
        // Ninguna otra etiqueta le queda más cerca que la suya.
        const own = distance(term, definition);
        terms.forEach((other, otherIndex) => {
          if (otherIndex !== index)
            expect(
              own,
              `valor ${index + 1}: la etiqueta ${otherIndex + 1} le queda más cerca que la suya`,
            ).toBeLessThan(distance(other, definition));
        });
      });
      // Las filas se leen en su orden: cada etiqueta, debajo de la anterior o a su derecha.
      terms.forEach((term, index) => {
        const previous = terms[index - 1];
        if (!previous) return;
        const after =
          term.top >= previous.bottom - 1 ||
          (Math.abs(term.top - previous.top) < 2 && term.left > previous.right);
        expect(after, `la etiqueta ${index + 1} no va detrás de la ${index}`).toBe(true);
      });
    });

    test('has no axe violations in the definition list', async ({ page, browser }) => {
      await withAxePage(page, browser, url, async (target, status) => {
        expect(status).toBe(200);
        await expect(target.locator('main dl')).toHaveCount(1);
        const results = await new AxeBuilder({ page: target }).include('main dl').analyze();
        expect(
          results.violations.flatMap(({ id, nodes }) =>
            nodes.map((node) => `${id}: ${node.target.join(' ')}`),
          ),
        ).toEqual([]);
        // Se analizó de verdad una lista de definición con sus filas.
        const passed = results.passes.map(({ id }) => id);
        expect(passed).toContain('definition-list');
        expect(passed).toContain('dlitem');
      });
    });
  });

  test.describe(`served HTML of the book details on ${url} (no JavaScript involved)`, () => {
    test('has the heading and every row in the HTML of the page', async ({ request }) => {
      const response = await request.get(url);
      expect(response.status()).toBe(200);
      const html = await response.text();
      const main = html.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i)?.[1] ?? '';
      const texts = detailsTexts();
      const lists = [...main.matchAll(/<dl\b[^>]*>([\s\S]*?)<\/dl>/gi)].map((match) => match[1]);
      expect(lists).toHaveLength(1);
      const items = [...(lists[0] ?? '').matchAll(/<(dt|dd)\b[^>]*>([\s\S]*?)<\/\1>/gi)].map(
        (match) => [
          match[1].toLowerCase(),
          normalizeSpace(decodeEntities(match[2].replace(/<[^>]+>/g, ' '))),
        ],
      );
      expect(items).toEqual(
        expectedDetailsRows(book).flatMap(({ term, definition }) => [
          ['dt', term],
          ['dd', definition],
        ]),
      );
      // El titular va en el HTML, como h2, delante de la lista.
      const heading = [...main.matchAll(/<h2\b[^>]*>([\s\S]*?)<\/h2>/gi)].find(
        (match) =>
          normalizeSpace(decodeEntities(match[1].replace(/<[^>]+>/g, ' '))) === texts.heading,
      );
      expect(heading, 'el titular de la ficha no está en el HTML').toBeDefined();
      expect(heading?.index ?? Infinity).toBeLessThan(main.search(/<dl\b/i));
      // Ni la lista ni sus filas llevan hidden: se leen sin JavaScript.
      expect(lists[0]).not.toMatch(/\shidden(\s|=|>)/);
    });
  });
}

// Preguntas del libro (docs/specs/003-libro.md, tarea 12 del plan; frontend.md, «Faq»): los dos
// libros tienen hoy faq: [] y la sección no se pinta: ni el titular de ui.json (faq.heading) ni un
// contenedor vacío ni titulares h3 de preguntas. El orden con preguntas (ficha, preguntas, cierre)
// se prueba con una copia compilada en tests/unit/faq.test.ts.
const faqHeading = (): string => {
  const heading = (readUi() as Partial<Ui>).faq?.heading;
  if (typeof heading !== 'string') throw new Error('ui.json no tiene faq.heading');
  return heading;
};

test.describe('faq heading used by these tests', () => {
  test('ui.json has the faq heading, different from the details and closing headings', () => {
    const heading = faqHeading();
    expect(heading.trim()).toBe(heading);
    expect(heading).not.toBe('');
    expect(heading).not.toBe(detailsTexts().heading);
    for (const book of books) expect(heading, book.id).not.toBe(plainOf(book.data.closing.heading));
  });

  test('the two books have no questions', () => {
    for (const book of books) expect(book.data.faq, book.id).toEqual([]);
  });
});

for (const book of books) {
  const url = bookPath(book);

  test.describe(`faq on ${url}`, () => {
    test('does not show the faq section: no heading, no question titles', async ({ page }) => {
      const heading = faqHeading();
      await openDetails(page, url);
      await expect(mainOf(page).getByRole('heading', { name: heading, exact: true })).toHaveCount(
        0,
      );
      await expect(mainOf(page).getByRole('heading', { level: 3 })).toHaveCount(0);
      expect(await mainOf(page).innerText()).not.toContain(heading);
    });

    test('has no faq container, no empty section and the closing right after the details', async ({
      page,
    }) => {
      await openDetails(page, url);
      const result = await page.evaluate(() => {
        const main = document.querySelector('main');
        if (!main) return null;
        const faqNamed = [...main.querySelectorAll('[id],[class]')].filter((el) =>
          /faq/i.test(`${el.id} ${el.getAttribute('class') ?? ''}`),
        ).length;
        const emptySections = [...main.querySelectorAll('section')].filter(
          (el) => (el.textContent ?? '').trim() === '',
        ).length;
        const h2 = [...main.querySelectorAll('h2')].map((el) => (el.textContent ?? '').trim());
        return { faqNamed, emptySections, h2 };
      });
      expect(result, 'la página no tiene main').not.toBeNull();
      expect(result?.faqNamed).toBe(0);
      expect(result?.emptySections).toBe(0);
      const details = detailsTexts().heading;
      const index = result?.h2.indexOf(details) ?? -1;
      expect(index, 'no está el titular de la ficha').toBeGreaterThan(-1);
      // Tras la ficha va el cierre y es el último h2: ninguno de preguntas entre medias.
      expect(result?.h2.slice(index + 1)).toEqual([plainOf(book.data.closing.heading)]);
    });

    test('has no accessibility violations without the faq section', async ({ page }) => {
      // axe necesita JavaScript en la página.
      test.skip(!isJsProject(), 'axe necesita JavaScript');
      const heading = faqHeading();
      await openDetails(page, url);
      await expect(mainOf(page).getByRole('heading', { name: heading, exact: true })).toHaveCount(
        0,
      );
      const { violations } = await new AxeBuilder({ page }).analyze();
      expect(violations.map(({ id }) => id)).toEqual([]);
    });
  });

  test.describe(`served HTML of the faq on ${url} (no JavaScript involved)`, () => {
    test('has neither the faq heading nor any h3 nor a faq container in the HTML', async ({
      request,
    }) => {
      const response = await request.get(url);
      expect(response.status()).toBe(200);
      const html = await response.text();
      const main = html.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i)?.[1] ?? '';
      expect(main).not.toBe('');
      const text = normalizeSpace(decodeEntities(main.replace(/<[^>]+>/g, ' ')));
      expect(text).not.toContain(faqHeading());
      expect(main).not.toMatch(/<h3\b/i);
      expect(main).not.toMatch(/(?:id|class|aria-labelledby)="[^"]*faq[^"]*"/i);
      for (const match of main.matchAll(/<section\b[^>]*>([\s\S]*?)<\/section>/gi))
        expect(match[1].replace(/<[^>]+>/g, '').trim(), 'sección vacía').not.toBe('');
    });
  });
}

// Página terminada (docs/specs/003-libro.md, tarea 13 del plan): pruebas transversales de las dos
// páginas de libro con todas sus secciones. Orden completo en el DOM y en pantalla (frontend.md,
// «Orden»), áreas táctiles de 44 × 44 px a 390 px (web.md, «Accesibilidad»), axe también con el
// carrusel usado, un solo h1 y titulares sin saltos, lectura completa sin JavaScript, imágenes en
// AVIF y WebP en varios anchos, JavaScript propio de 10 KB comprimidos como máximo (web.md) y sin
// errores de consola al usar el carrusel. El orden con preguntas se compila en site.spec.ts.

const finalStoriesOf = (book: Book) => storiesOfBook(book, stories);
const finalPlain = (text: string) => normalizeSpace(plainOf(text));

interface FinalSection {
  count: number;
  index: number;
  top: number;
  bottom: number;
}

interface FinalSections {
  h1: FinalSection;
  switcher: FinalSection;
  premise: FinalSection;
  stories: FinalSection;
  pager: FinalSection;
  details: FinalSection;
  closing: FinalSection;
  faqHeadings: number;
  h2: string[];
  deeperHeadings: string[];
  storyIds: string[];
  lastHeading: string | null;
  lastLinkHref: string | null;
  lastImageAlt: string | null;
}

// Cada sección de la página con su posición en el orden del documento (índice entre todos los
// elementos de main) y su caja en coordenadas de la página. La premisa y el cierre se reconocen
// por su titular h2; la ficha, por la sección que contiene su titular; los relatos, por la lista
// que contiene el <li> del primero; las flechas, por el botón «siguiente».
const finalSectionsOf = (page: Page, book: Book): Promise<FinalSections | null> =>
  page.evaluate(
    ({ switcherLabel, premise, details, faq, closing, firstStory, next }) => {
      const main = document.querySelector('main');
      if (!main) return null;
      const norm = (text: string | null) => (text ?? '').replace(/\s+/g, ' ').trim();
      const all = [...main.querySelectorAll('*')];
      const h2Named = (text: string) =>
        [...main.querySelectorAll('h2')].filter((heading) => norm(heading.textContent) === text);
      const describe = (elements: Element[]) => {
        if (elements.length !== 1)
          return { count: elements.length, index: -1, top: Number.NaN, bottom: Number.NaN };
        const element = elements[0] as Element;
        const box = element.getBoundingClientRect();
        return {
          count: 1,
          index: all.indexOf(element),
          top: box.top + window.scrollY,
          bottom: box.bottom + window.scrollY,
        };
      };
      const list = main.querySelector(`li[id="${firstStory}"]`)?.closest('ol, ul') ?? null;
      const detailsHeadings = h2Named(details);
      const detailsSection =
        detailsHeadings.length === 1
          ? (detailsHeadings[0]?.closest('section') ?? detailsHeadings[0]?.parentElement ?? null)
          : null;
      const nextButton = [...main.querySelectorAll('button')].filter(
        (button) => button.getAttribute('aria-label') === next,
      );
      const headings = [...main.querySelectorAll('h1, h2, h3, h4, h5, h6')];
      const links = [...main.querySelectorAll('a[href]')];
      const images = [...main.querySelectorAll('img')];
      return {
        h1: describe([...main.querySelectorAll('h1')]),
        switcher: describe(
          [...main.querySelectorAll('nav')].filter(
            (nav) => nav.getAttribute('aria-label') === switcherLabel,
          ),
        ),
        premise: describe(h2Named(premise)),
        stories: describe(list ? [list] : []),
        pager: describe(nextButton),
        details: describe(detailsSection ? [detailsSection] : []),
        closing: describe(h2Named(closing)),
        faqHeadings: h2Named(faq).length,
        h2: [...main.querySelectorAll('h2')].map((heading) => norm(heading.textContent)),
        deeperHeadings: [...main.querySelectorAll('h3, h4, h5, h6')].map(
          (heading) => `${heading.tagName}: ${norm(heading.textContent)}`,
        ),
        storyIds: list ? [...list.children].map((item) => item.id) : [],
        lastHeading: norm(headings.at(-1)?.textContent ?? null) || null,
        lastLinkHref: links.at(-1)?.getAttribute('href') ?? null,
        lastImageAlt: images.at(-1)?.getAttribute('alt') ?? null,
      };
    },
    {
      switcherLabel: ui.bookSwitcher.label,
      premise: finalPlain(book.data.premise.heading),
      details: detailsTexts().heading,
      faq: faqHeading(),
      closing: finalPlain(book.data.closing.heading),
      firstStory: finalStoriesOf(book)[0]?.id ?? '',
      next: ui.carousel.next,
    },
  );

interface FinalTarget {
  tag: string;
  href: string | null;
  name: string;
  region: 'header' | 'main' | 'footer' | 'outside';
  width: number;
  height: number;
}

// Todos los enlaces y botones que ocupan sitio en la página (no display: none ni visibility
// hidden), con su caja. Los <a> sin href del pie cuentan: son enlaces para quien los ve. También
// cualquier otro control que se pulse (summary de un desplegable, campos, pestañas): si una
// implementación los usa, se miden igual.
const finalTargetSelector =
  'a, button, summary, input:not([type="hidden"]), select, textarea, [role="button"], [role="link"], [role="tab"], [role="menuitem"], [role="checkbox"], [role="switch"]';
const finalTargetsOf = (page: Page): Promise<FinalTarget[]> =>
  page.evaluate(
    (selector) =>
      [...document.querySelectorAll(selector)]
        .filter(
          (element) =>
            element.getClientRects().length > 0 &&
            getComputedStyle(element).visibility === 'visible',
        )
        .map((element) => {
          const box = element.getBoundingClientRect();
          const region = element.closest('header')
            ? 'header'
            : element.closest('main')
              ? 'main'
              : element.closest('footer')
                ? 'footer'
                : 'outside';
          return {
            tag: element.tagName.toLowerCase(),
            href: element.getAttribute('href'),
            name: (element.getAttribute('aria-label') ?? element.textContent ?? '')
              .replace(/\s+/g, ' ')
              .trim(),
            region,
            width: box.width,
            height: box.height,
          } as const;
        }),
    finalTargetSelector,
  );

// Niveles de todos los titulares del documento, en orden: h1…h6 y role="heading" con aria-level.
const finalHeadingsOf = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll('h1, h2, h3, h4, h5, h6, [role="heading"]')].map((element) => ({
      level: element.hasAttribute('aria-level')
        ? Number(element.getAttribute('aria-level'))
        : Number(element.tagName.slice(1)),
      text: (element.textContent ?? '').replace(/\s+/g, ' ').trim(),
    })),
  );

const expectNoHeadingJumps = (levels: number[], label: string) => {
  expect(levels[0], `${label}: el primer titular no es el h1`).toBe(1);
  expect(
    levels.filter((level) => level === 1),
    `${label}: más de un h1`,
  ).toEqual([1]);
  const jumps = levels
    .map((level, index) => ({ level, previous: levels[index - 1] ?? 0, index }))
    .filter(({ level, previous }) => level > previous + 1)
    .map(({ level, previous, index }) => `#${index}: h${previous} → h${level}`);
  expect(jumps, `${label}: saltos de nivel`).toEqual([]);
};

// Texto de un fragmento de HTML como lo lee una persona: sin scripts ni comentarios, las
// etiquetas de línea (em, span, a…) quitadas sin espacio y el resto, br incluido, como espacio.
const finalTextOfHtml = (html: string) =>
  normalizeSpace(
    decodeEntities(
      html
        .replace(/<!--[\s\S]*?-->/g, '')
        .replace(/<(script|style|template|noscript)\b[\s\S]*?<\/\1>/gi, '')
        .replace(/<\/?(?:em|i|strong|b|span|a|small|abbr|cite|q)\b[^>]*>/gi, '')
        .replace(/<[^>]+>/g, ' '),
    ),
  );

// Todos los textos que la página tiene que dar a leer, sacados de las colecciones y de ui.json.
const finalExpectedTextsOf = (book: Book): string[] => {
  const { premise, closing } = book.data;
  return [
    finalPlain(book.data.title),
    finalPlain(book.data.summary),
    ...books.flatMap((each) => [finalPlain(each.data.title), storyCountOf(each)]),
    finalPlain(premise.eyebrow),
    finalPlain(premise.heading),
    finalPlain(premise.text),
    finalPlain(premise.quote),
    ...finalStoriesOf(book).flatMap((story) => [
      storyNumberOf(story),
      finalPlain(story.data.title),
      finalPlain(story.data.synopsis),
    ]),
    detailsTexts().heading,
    ...expectedDetailsRows(book).flatMap(({ term, definition }) => [term, definition]),
    finalPlain(closing.heading),
    finalPlain(closing.text),
    actionTexts().amazon,
    actionTexts().excerpt,
    otherBookNameOf(book),
  ];
};

// Enlaces que la página tiene que llevar en su HTML: el selector, Amazon, el fragmento y el otro
// libro.
const finalExpectedHrefsOf = (book: Book): string[] => [
  ...books.map(bookPath),
  book.data.editions[0]?.url ?? '(sin edición)',
  book.data.excerpt,
  bookPath(otherBookOf(book)),
];

// Imágenes de la página por su alt, con el original del que salen.
const finalImagesOf = (book: Book) => [
  { alt: book.data.premise.alt, file: premiseImageFileOf(book) },
  ...finalStoriesOf(book).map((story) => ({
    alt: story.data.alt,
    file: storyImageFileOf(story),
  })),
  { alt: book.data.closing.alt, file: closingImageFileOf(book) },
];

const isMobileProject = () => test.info().project.use.viewport?.width === 390;

test.describe('finished book pages: data used by these tests', () => {
  test('each book has its stories, and every image of the page has a distinct alt', () => {
    expect(books.map((book) => finalStoriesOf(book).length)).toEqual([10, 7]);
    for (const book of books) {
      const alts = finalImagesOf(book).map(({ alt }) => alt);
      expect(new Set(alts).size, book.id).toBe(alts.length);
      expect(
        alts.every((alt) => alt.trim() !== ''),
        book.id,
      ).toBe(true);
      // Las preguntas están vacías: la página no tiene sección de preguntas.
      expect(book.data.faq, book.id).toEqual([]);
    }
  });
});

for (const book of books) {
  const url = bookPath(book);
  const bookStories = finalStoriesOf(book);

  test.describe(`finished book page ${url}`, () => {
    test('has, in DOM order, h1, switcher, premise, the story list, the pager, details and closing; no faq', async ({
      page,
    }) => {
      await openBook(page, url);
      const sections = await finalSectionsOf(page, book);
      expect(sections, 'la página no tiene main').not.toBeNull();
      if (!sections) return;
      const order = [
        'h1',
        'switcher',
        'premise',
        'stories',
        'pager',
        'details',
        'closing',
      ] as const;
      for (const key of order) expect(sections[key].count, `${key}: elementos`).toBe(1);
      const indexes = order.map((key) => sections[key].index);
      expect(indexes).toEqual([...indexes].sort((a, b) => a - b));
      expect(new Set(indexes).size).toBe(order.length);
      // Sin preguntas: ni el titular de la sección ni titulares h3 de preguntas.
      expect(sections.faqHeadings).toBe(0);
      expect(sections.deeperHeadings).toEqual([]);
    });

    test(`has exactly these h2, in order: premise, the ${bookStories.length} stories, details and closing`, async ({
      page,
    }) => {
      await openBook(page, url);
      const sections = await finalSectionsOf(page, book);
      expect(sections?.h2).toEqual([
        finalPlain(book.data.premise.heading),
        ...bookStories.map((story) => finalPlain(story.data.title)),
        detailsTexts().heading,
        finalPlain(book.data.closing.heading),
      ]);
    });

    test(`lists its ${bookStories.length} stories, in order, as the items of the story list`, async ({
      page,
    }) => {
      await openBook(page, url);
      const sections = await finalSectionsOf(page, book);
      expect(sections?.storyIds).toEqual(bookStories.map(({ id }) => id));
      // Ningún relato del otro libro.
      for (const other of books.filter(({ id }) => id !== book.id))
        for (const story of finalStoriesOf(other))
          await expect(page.locator(`[id="${story.id}"]`)).toHaveCount(0);
    });

    test('ends main with the closing: last heading, last link (the other book) and last image', async ({
      page,
    }) => {
      await openBook(page, url);
      const sections = await finalSectionsOf(page, book);
      expect(sections?.lastHeading).toBe(finalPlain(book.data.closing.heading));
      expect(sections?.lastLinkHref).toBe(bookPath(otherBookOf(book)));
      expect(sections?.lastImageAlt).toBe(book.data.closing.alt);
    });

    test('shows the sections on screen in the same order, one below the other', async ({
      page,
    }) => {
      await openBook(page, url);
      await page.evaluate(() => document.fonts.ready.then(() => undefined));
      const sections = await finalSectionsOf(page, book);
      expect(sections, 'la página no tiene main').not.toBeNull();
      if (!sections) return;
      const order = ['h1', 'switcher', 'premise', 'stories', 'details', 'closing'] as const;
      const overlaps = order.slice(1).flatMap((key, index) => {
        const previous = order[index] as (typeof order)[number];
        const above = sections[previous];
        const below = sections[key];
        return below.top + 1 >= above.bottom && Number.isFinite(below.top)
          ? []
          : [`${key} (${below.top}) no va debajo de ${previous} (${above.bottom})`];
      });
      expect(overlaps).toEqual([]);
    });

    test('has a single h1 and no jumps in the heading levels of the whole document', async ({
      page,
    }) => {
      await openBook(page, url);
      const headings = await finalHeadingsOf(page);
      expectNoHeadingJumps(
        headings.map(({ level }) => level),
        url,
      );
      // Ningún titular vacío y el h1 es el del libro.
      expect(headings.filter(({ text }) => text === '')).toEqual([]);
      expect(headings[0]?.text).toBe(finalPlain(book.data.title));
      // Solo h1 y h2 sin preguntas: no hay h3 ni más profundos.
      expect(new Set(headings.map(({ level }) => level))).toEqual(new Set([1, 2]));
    });

    test('every link and button that takes up space measures at least 44 × 44 px at 390 px', async ({
      page,
    }) => {
      test.skip(!isMobileProject(), 'las áreas táctiles se miden a 390 px');
      await openBook(page, url);
      await page.evaluate(() => document.fonts.ready.then(() => undefined));
      if (isJsProject()) await expect(pagerButtonOf(page, 'next')).toBeVisible();
      const targets = await finalTargetsOf(page);
      const small = targets
        .filter(
          ({ width, height }) => width < minTouchTarget - 0.01 || height < minTouchTarget - 0.01,
        )
        .map(
          ({ region, tag, name, href, width, height }) =>
            `${region} <${tag}> «${name}» ${href ?? '(sin href)'}: ${width.toFixed(2)} × ${height.toFixed(2)}`,
        );
      expect(small).toEqual([]);
      // Se midieron todos: enlace de salto, marca y navegación de la cabecera, selector, flechas
      // (solo con JavaScript), las tres acciones del cierre, marca y textos legales del pie.
      const count = (region: FinalTarget['region']) =>
        targets.filter((target) => target.region === region).length;
      expect(count('outside'), 'enlace de salto').toBe(1);
      expect(count('header')).toBe(1 + ui.nav.items.length);
      expect(count('main')).toBe(books.length + (isJsProject() ? 2 : 0) + 3);
      expect(count('footer')).toBe(1 + ui.footer.legalLinks.length);
    });

    test('no other element covers the centre of any link or button at 390 px', async ({ page }) => {
      test.skip(!isMobileProject(), 'las áreas táctiles se miden a 390 px');
      await openBook(page, url);
      await page.evaluate(() => document.fonts.ready.then(() => undefined));
      const covered = await page.evaluate((selector) => {
        const skip = document.querySelector('a[href^="#"]');
        const targets = [...document.querySelectorAll(selector)].filter(
          (element) =>
            element !== skip &&
            element.getClientRects().length > 0 &&
            getComputedStyle(element).visibility === 'visible',
        );
        return targets.flatMap((element) => {
          element.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
          const box = element.getBoundingClientRect();
          const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
          return hit && (hit === element || element.contains(hit))
            ? []
            : [`${element.outerHTML.slice(0, 90)} → ${hit?.outerHTML.slice(0, 60) ?? 'nada'}`];
        });
      }, finalTargetSelector);
      expect(covered).toEqual([]);
    });

    test('the skip link, once focused, is inside the viewport and measures at least 44 × 44 px', async ({
      page,
    }) => {
      test.skip(!isMobileProject(), 'las áreas táctiles se miden a 390 px');
      await openBook(page, url);
      await page.keyboard.press('Tab');
      const skip = page.getByRole('link', { name: ui.skipLink, exact: true });
      await expect(skip).toBeFocused();
      await expect
        .poll(async () => {
          const box = await skip.boundingBox();
          return box ? box.y >= 0 && box.x >= 0 && box.x + box.width <= 390 : false;
        })
        .toBe(true);
      const box = await skip.boundingBox();
      expect(box?.width ?? 0).toBeGreaterThanOrEqual(minTouchTarget - 0.01);
      expect(box?.height ?? 0).toBeGreaterThanOrEqual(minTouchTarget - 0.01);
    });

    test('has no serious or critical axe violations after using the carousel to its last card', async ({
      page,
    }) => {
      test.skip(
        !isJsProject() || !isMobileProject(),
        'el carrusel con flechas es de 390 px con JavaScript',
      );
      await openBook(page, url);
      const next = pagerButtonOf(page, 'next');
      await expect(next).toBeVisible();
      for (let index = 1; index < bookStories.length; index += 1) {
        await expect(next).toBeEnabled();
        await next.click();
        await expect(pagerCounterOf(page)).toHaveText(
          new RegExp(`^\\s*${twoDigits(index + 1)}\\s*/\\s*${twoDigits(bookStories.length)}\\s*$`),
        );
      }
      await expect(next).toBeDisabled();
      const results = await new AxeBuilder({ page }).analyze();
      const serious = results.violations
        .filter(({ impact }) => impact === 'serious' || impact === 'critical')
        .flatMap(({ id, nodes }) => nodes.map((node) => `${id}: ${node.target.join(' ')}`));
      expect(serious).toEqual([]);
    });

    test('shows every text of the page in main, with or without JavaScript', async ({ page }) => {
      await openBook(page, url);
      // innerText y no textContent: solo cuenta lo que se pinta. Un texto que está en el HTML pero
      // oculto (display: none, visibility: hidden, hidden) hasta que lo muestre un script no vale.
      // innerText aplica text-transform (antetítulos en mayúsculas): se compara sin mayúsculas.
      const text = await mainOf(page).evaluate((main) =>
        (main as HTMLElement).innerText.replace(/\s+/g, ' ').trim(),
      );
      const lower = (value: string) => value.toLocaleLowerCase('es');
      const missing = finalExpectedTextsOf(book).filter(
        (expected) => !lower(text).includes(lower(expected)),
      );
      expect(missing).toEqual([]);
      // Ningún texto queda con marcas sin convertir.
      expect(text).not.toMatch(/\*[^*\s][^*]*\*/);
      // Y cada texto pintado es opaco: ningún contenedor del texto de un relato, de la ficha o del
      // cierre está transparente esperando a un script.
      const transparent = await mainOf(page).evaluate((main) => {
        const walker = document.createTreeWalker(main, NodeFilter.SHOW_TEXT);
        const found: string[] = [];
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
          const value = (node.textContent ?? '').trim();
          if (!/\p{L}/u.test(value)) continue;
          let opacity = 1;
          for (let element = node.parentElement; element; element = element.parentElement) {
            if (element.closest('[hidden]')) {
              opacity = -1;
              break;
            }
            opacity *= Number(getComputedStyle(element).opacity);
          }
          if (opacity >= 0 && opacity < 0.99) found.push(`${value.slice(0, 40)} (${opacity})`);
        }
        return found;
      });
      expect(transparent).toEqual([]);
    });

    test('loads, uses the carousel and resizes without console errors or page errors', async ({
      page,
    }) => {
      test.skip(!isJsProject(), 'sin JavaScript no hay consola de scripts que vigilar');
      const errors: string[] = [];
      page.on('console', (message) => {
        if (message.type() === 'error') errors.push(`console: ${message.text()}`);
      });
      page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
      // Tampoco peticiones fallidas: un módulo, una fuente o una imagen diferida que no llega.
      // Una carga que el navegador cancela al cambiar de tamaño (ERR_ABORTED) no es un fallo.
      page.on('requestfailed', (request) => {
        const reason = request.failure()?.errorText ?? '';
        if (!reason.includes('ERR_ABORTED'))
          errors.push(`requestfailed: ${request.url()} ${reason}`);
      });
      page.on('response', (response) => {
        if (response.status() >= 400) errors.push(`${response.status()}: ${response.url()}`);
      });
      await openBook(page, url);
      await page.waitForLoadState('networkidle');
      const width = page.viewportSize()?.width ?? 0;
      if (isMobileProject()) {
        const next = pagerButtonOf(page, 'next');
        const previous = pagerButtonOf(page, 'previous');
        await expect(next).toBeVisible();
        await next.click();
        await next.click();
        await previous.click();
        const list = mainOf(page).locator(`li[id="${bookStories[0]?.id}"]`).locator('xpath=..');
        await list.evaluate((element) => element.scrollTo({ left: element.scrollWidth }));
        await expect(next).toBeDisabled();
        await list.focus();
        await page.keyboard.press('ArrowLeft');
        await page.keyboard.press('Home');
      }
      await page.setViewportSize({ width: width === 390 ? 1440 : 390, height: 900 });
      await page.setViewportSize({ width, height: 900 });
      await page.mouse.wheel(0, 2000);
      await page.waitForTimeout(300);
      expect(errors).toEqual([]);
    });
  });

  test.describe(`finished book page ${url}: served HTML (no JavaScript involved)`, () => {
    test('contains every text of the page in main', async ({ request }) => {
      const response = await request.get(url);
      expect(response.status()).toBe(200);
      const html = await response.text();
      const main = html.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i)?.[1] ?? '';
      expect(main).not.toBe('');
      const text = finalTextOfHtml(main);
      const missing = finalExpectedTextsOf(book).filter((expected) => !text.includes(expected));
      expect(missing).toEqual([]);
      expect(text).not.toMatch(/\*[^*\s][^*]*\*/);
    });

    test('contains every link of the page and the anchor of every story in main', async ({
      request,
    }) => {
      const html = await (await request.get(url)).text();
      const main = html.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i)?.[1] ?? '';
      const hrefs = tagsOf(main, 'a').map((tag) => decodeEntities(attrOf(tag, 'href') ?? ''));
      // Exactamente estos enlaces, en este orden: selector, Amazon, fragmento y el otro libro.
      expect(hrefs).toEqual(finalExpectedHrefsOf(book));
      const ids = tagsOf(main, 'li')
        .map((tag) => attrOf(tag, 'id'))
        .filter(Boolean);
      expect(ids).toEqual(bookStories.map(({ id }) => id));
      // Y las imágenes con su alt: premisa, relatos y cierre.
      const alts = tagsOf(main, 'img').map((tag) => decodeEntities(attrOf(tag, 'alt') ?? ''));
      expect(alts).toEqual(finalImagesOf(book).map(({ alt }) => alt));
    });

    test('has a single h1 and no jumps in the heading levels', async ({ request }) => {
      const html = await (await request.get(url)).text();
      const levels = [...html.matchAll(/<h([1-6])\b/gi)].map((match) => Number(match[1]));
      expectNoHeadingJumps(levels, url);
      expect(levels).toEqual([1, ...Array<number>(bookStories.length + 3).fill(2)]);
      expect(html).not.toMatch(/\srole\s*=\s*"heading"/i);
    });

    test('carries at most 10 KB of its own JavaScript, compressed, and no script of other origins', async ({
      request,
    }) => {
      const html = await (await request.get(url)).text();
      const allScripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)];
      // Los bloques de datos (JSON-LD, PR-06) no se ejecutan: no cuentan para el presupuesto. Todo
      // lo que se ejecuta es un módulo: ni scripts clásicos que bloqueen ni otros tipos.
      const isData = (tag: string) =>
        /^application\/(ld\+)?json$/i.test(attrOf(tag, 'type')?.trim() ?? '');
      const scripts = allScripts.filter(([tag]) => !isData(tag));
      const inline = scripts.filter(([, attributes]) => !/\ssrc\s*=/.test(attributes ?? ''));
      const external = scripts
        .map(([tag]) => attrOf(tag, 'src'))
        .filter((src): src is string => src !== undefined);
      // Ningún script de fuera: todos los externos son rutas del propio sitio.
      expect(external.filter((src) => /^(https?:)?\/\//.test(src))).toEqual([]);
      const bodies = [
        ...inline.map(([, , body]) => body ?? ''),
        ...(await Promise.all(external.map(async (src) => (await request.get(src)).text()))),
      ];
      // Hay JavaScript propio (cabecera y carrusel): no se midió una página sin scripts.
      expect(bodies.join('').trim()).not.toBe('');
      const compressed = gzipSync(Buffer.from(bodies.join('\n'))).length;
      expect(compressed).toBeLessThanOrEqual(10 * 1024);
      for (const [tag] of scripts) expect(attrOf(tag, 'type'), tag).toBe('module');
      // Los módulos externos se miden tal como llegan: ninguno responde con error.
      for (const src of external) expect((await request.get(src)).status(), src).toBe(200);
    });
  });

  test.describe(`finished book page ${url}: images`, () => {
    test(`every <img> of the page (${bookStories.length + 2}) is in a <picture> with AVIF and WebP sources of several widths, alt, width and height`, async ({
      page,
    }) => {
      await openBook(page, url);
      const images = await page.evaluate(() =>
        [...document.querySelectorAll('img')].map((img) => {
          const picture = img.parentElement?.tagName === 'PICTURE' ? img.parentElement : null;
          return {
            alt: img.getAttribute('alt'),
            width: img.getAttribute('width'),
            height: img.getAttribute('height'),
            src: img.getAttribute('src'),
            srcset: img.getAttribute('srcset'),
            sources: picture
              ? [...picture.querySelectorAll('source')].map((source) => ({
                  type: source.getAttribute('type'),
                  srcset: source.getAttribute('srcset') ?? '',
                }))
              : null,
          };
        }),
      );
      const expected = finalImagesOf(book);
      expect(images.map(({ alt }) => alt)).toEqual(expected.map(({ alt }) => alt));
      for (const [index, image] of images.entries()) {
        const label = `${image.alt}`;
        const original = imageFileSize(expected[index]?.file ?? '');
        expect(image.sources, `${label}: no está en un <picture>`).not.toBeNull();
        const types = (image.sources ?? []).map(({ type }) => type);
        expect(types, label).toContain('image/avif');
        expect(types, label).toContain('image/webp');
        expect(
          types.every((type) => type === 'image/avif' || type === 'image/webp'),
          label,
        ).toBe(true);
        for (const source of image.sources ?? []) {
          const widths = parseSrcset(source.srcset).map(({ descriptor }) => widthOf(descriptor));
          expect(widths.length, `${label} ${source.type}: un solo ancho`).toBeGreaterThan(1);
          expect(widths.every(Number.isFinite), `${label} ${source.type}: ${widths}`).toBe(true);
          expect(new Set(widths).size, `${label} ${source.type}: anchos repetidos`).toBe(
            widths.length,
          );
          expect(Math.max(...widths), `${label} ${source.type}`).toBeLessThanOrEqual(
            original.width,
          );
        }
        // width y height enteros, con la proporción del original; el <img> de reserva en WebP.
        const width = Number(image.width);
        const height = Number(image.height);
        expect(Number.isInteger(width) && width > 0, `${label}: width ${image.width}`).toBe(true);
        expect(Number.isInteger(height) && height > 0, `${label}: height ${image.height}`).toBe(
          true,
        );
        expect(width / height).toBeCloseTo(original.width / original.height, 2);
        expect(image.src ?? '', label).toMatch(/\.webp(\?|$)/);
        for (const { url: candidate } of parseSrcset(image.srcset ?? ''))
          expect(candidate, label).toMatch(/\.webp(\?|$)/);
      }
    });

    test('serves every candidate of every source in its declared format and width, never wider than the original', async ({
      page,
      request,
    }) => {
      test.skip(
        test.info().project.name !== 'desktop',
        'los archivos son los mismos en todos los proyectos',
      );
      await openBook(page, url);
      const sources = await page.evaluate(() =>
        [...document.querySelectorAll('picture')].flatMap((picture) =>
          [...picture.querySelectorAll('source')].map((source) => ({
            alt: picture.querySelector('img')?.getAttribute('alt') ?? '',
            type: source.getAttribute('type') ?? '',
            srcset: source.getAttribute('srcset') ?? '',
          })),
        ),
      );
      const originals = new Map(finalImagesOf(book).map(({ alt, file }) => [alt, file]));
      expect(sources.length).toBe(2 * originals.size);
      const wrong: string[] = [];
      for (const { alt, type, srcset } of sources) {
        const original = imageFileSize(originals.get(alt) ?? '');
        for (const { url: candidate, descriptor } of parseSrcset(srcset)) {
          const response = await request.get(candidate);
          const size = imageSizeOf(Buffer.from(await response.body()));
          const expectedFormat = type === 'image/avif' ? 'avif' : 'webp';
          if (
            response.status() !== 200 ||
            response.headers()['content-type'] !== type ||
            size?.format !== expectedFormat ||
            size.width !== widthOf(descriptor) ||
            size.width > original.width
          )
            wrong.push(
              `${alt} ${candidate}: ${response.status()} ${response.headers()['content-type']} ${size?.format} ${size?.width} (${descriptor})`,
            );
        }
      }
      expect(wrong).toEqual([]);
    });

    test('requests no PNG, JPEG or GIF image and paints no CSS background image in main', async ({
      page,
    }) => {
      const types: string[] = [];
      page.on('response', (response) => {
        if (response.request().resourceType() === 'image')
          types.push(`${response.headers()['content-type']} ${new URL(response.url()).pathname}`);
      });
      await page.goto(url, { waitUntil: 'networkidle' });
      // Al final de la página, para que se pidan también las imágenes diferidas (loading="lazy").
      // Sin promesas en la página: sin JavaScript sus temporizadores no corren.
      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
      await page.waitForTimeout(300);
      await page.waitForLoadState('networkidle');
      expect(types.filter((type) => /image\/(png|jpe?g|gif)/.test(type))).toEqual([]);
      // Se pidió alguna imagen de contenido, en AVIF o WebP.
      expect(types.some((type) => /^image\/(avif|webp) /.test(type))).toBe(true);
      const backgrounds = await mainOf(page).evaluate((main) =>
        [main, ...main.querySelectorAll('*')]
          .map((element) => getComputedStyle(element).backgroundImage)
          .filter((value) => /url\(/.test(value)),
      );
      expect(backgrounds).toEqual([]);
    });
  });
}

// Página terminada con preguntas (tarea 13 del plan, con la copia de la tarea 12): hoy ningún
// libro tiene preguntas, así que la sección nunca se pinta en un navegador con los datos reales.
// Se compila una copia en la que el primer libro tiene dos y se sirve su dist/ a 390 y 1440 px,
// con y sin JavaScript. En pantalla, las preguntas van entre la ficha y el cierre, una sección
// debajo de otra; los titulares siguen sin saltos (h2 de la sección y h3 por pregunta); las
// respuestas se leen, con su cursiva; a 390 px todo control mide al menos 44 × 44 px y no hay
// desplazamiento lateral; y axe no encuentra violaciones serias ni críticas.
const finalFaqItems = [
  {
    question: '¿Pregunta de prueba uno sobre el libro?',
    answer: 'Respuesta de prueba uno con *cursiva de respuesta*\ny una segunda línea',
  },
  {
    question: '¿Pregunta de prueba dos?',
    answer: 'Respuesta de prueba dos, sin marcas.',
  },
];

interface FinalFaqLayout {
  order: { key: string; index: number; top: number; bottom: number; count: number }[];
  headings: string[];
  faqText: string;
  emCount: number;
  scrollWidth: number;
  clientWidth: number;
}

const finalFaqLayoutOf = (page: Page, book: Book) =>
  page.evaluate(
    ({ switcherLabel, premise, details, faq, closing, firstStory }): FinalFaqLayout | null => {
      const main = document.querySelector('main');
      if (!main) return null;
      const norm = (text: string | null) => (text ?? '').replace(/\s+/g, ' ').trim();
      const all = [...main.querySelectorAll('*')];
      const h2Named = (text: string) =>
        [...main.querySelectorAll('h2')].filter((heading) => norm(heading.textContent) === text);
      const sectionOf = (text: string) =>
        h2Named(text).map((heading) => heading.closest('section') ?? heading.parentElement);
      const describe = (key: string, found: (Element | null)[]) => {
        const elements = found.filter((element): element is Element => element !== null);
        const element = elements[0];
        if (elements.length !== 1 || !element)
          return { key, count: elements.length, index: -1, top: Number.NaN, bottom: Number.NaN };
        const box = element.getBoundingClientRect();
        return {
          key,
          count: 1,
          index: all.indexOf(element),
          top: box.top + window.scrollY,
          bottom: box.bottom + window.scrollY,
        };
      };
      const faqSection = sectionOf(faq)[0] ?? null;
      return {
        order: [
          describe('h1', [...main.querySelectorAll('h1')]),
          describe(
            'switcher',
            [...main.querySelectorAll('nav')].filter(
              (nav) => nav.getAttribute('aria-label') === switcherLabel,
            ),
          ),
          describe('premise', h2Named(premise)),
          describe('stories', [
            main.querySelector(`li[id="${firstStory}"]`)?.closest('ol, ul') ?? null,
          ]),
          describe('details', sectionOf(details)),
          describe('faq', [faqSection]),
          describe('closing', h2Named(closing)),
        ],
        headings: [...document.querySelectorAll('h1, h2, h3, h4, h5, h6, [role="heading"]')].map(
          (heading) => `${heading.tagName.toLowerCase()} ${norm(heading.textContent)}`,
        ),
        faqText: faqSection ? norm((faqSection as HTMLElement).innerText) : '',
        emCount: faqSection ? faqSection.querySelectorAll('em').length : 0,
        scrollWidth: document.documentElement.scrollWidth,
        clientWidth: document.documentElement.clientWidth,
      };
    },
    {
      switcherLabel: ui.bookSwitcher.label,
      premise: finalPlain(book.data.premise.heading),
      details: detailsTexts().heading,
      faq: faqHeading(),
      closing: finalPlain(book.data.closing.heading),
      firstStory: finalStoriesOf(book)[0]?.id ?? '',
    },
  );

test.describe('finished book page built from a copy where the first book has questions', () => {
  test.describe.configure({ timeout: 300_000 });

  test('shows the faq between details and closing at 390 and 1440 px, with and without JavaScript, accessible and with 44 px targets', async ({
    browser,
  }) => {
    test.skip(test.info().project.name !== 'mobile', 'compila una sola vez, en mobile');
    const [withFaq, withoutFaq] = books;
    if (!withFaq || !withoutFaq) throw new Error('Faltan los libros');
    const dir = copyProject();
    try {
      const file = path.join(booksDir(dir), `${withFaq.id}.yaml`);
      const source = readFileSync(file, 'utf8');
      expect(source).toMatch(/^faq: \[\]$/m);
      const yaml = [
        'faq:',
        ...finalFaqItems.flatMap(({ question, answer }) => [
          `  - question: ${JSON.stringify(question)}`,
          `    answer: ${JSON.stringify(answer)}`,
        ]),
      ].join('\n');
      writeFileSync(file, source.replace(/^faq: \[\]$/m, yaml));
      const result = buildCopy(dir);
      expect(result.status, result.output).toBe(0);

      const baseURL = test.info().project.use.baseURL ?? 'http://localhost:4321';
      const variants = [
        { width: 390, height: 844, javaScriptEnabled: true },
        { width: 390, height: 844, javaScriptEnabled: false },
        { width: 1440, height: 900, javaScriptEnabled: true },
        { width: 1440, height: 900, javaScriptEnabled: false },
      ];
      for (const { width, height, javaScriptEnabled } of variants) {
        const label = `${width} px ${javaScriptEnabled ? 'con' : 'sin'} JavaScript`;
        const context = await browser.newContext({
          viewport: { width, height },
          baseURL,
          javaScriptEnabled,
        });
        try {
          await context.route(`${baseURL}/**`, async (route) => {
            const { pathname } = new URL(route.request().url());
            let served = path.join(result.outDir, decodeURIComponent(pathname));
            if (pathname.endsWith('/')) served = path.join(served, 'index.html');
            if (!existsSync(served)) return route.fulfill({ status: 404, body: 'Not found' });
            return route.fulfill({ path: served });
          });
          const page = await context.newPage();
          page.setDefaultTimeout(15_000);

          // El libro con preguntas.
          expect((await page.goto(bookPath(withFaq)))?.status(), label).toBe(200);
          await page.evaluate(() => document.fonts.ready.then(() => undefined));
          const layout = await finalFaqLayoutOf(page, withFaq);
          expect(layout, `${label}: la página no tiene main`).not.toBeNull();
          if (!layout) continue;
          for (const { key, count } of layout.order) expect(count, `${label}: ${key}`).toBe(1);
          const indexes = layout.order.map(({ index }) => index);
          expect(indexes, `${label}: orden en el DOM`).toEqual([...indexes].sort((a, b) => a - b));
          // En pantalla, cada sección debajo de la anterior.
          const overlaps = layout.order.slice(1).flatMap((below, index) => {
            const above = layout.order[index];
            return above && Number.isFinite(below.top) && below.top + 1 >= above.bottom
              ? []
              : [`${below.key} (${below.top}) no va debajo de ${above?.key} (${above?.bottom})`];
          });
          expect(overlaps, label).toEqual([]);
          // Titulares de todo el documento: h1, premisa, relatos, ficha, preguntas con sus h3 y
          // cierre; sin saltos de nivel.
          expect(layout.headings, label).toEqual([
            `h1 ${finalPlain(withFaq.data.title)}`,
            `h2 ${finalPlain(withFaq.data.premise.heading)}`,
            ...finalStoriesOf(withFaq).map((story) => `h2 ${finalPlain(story.data.title)}`),
            `h2 ${detailsTexts().heading}`,
            `h2 ${faqHeading()}`,
            ...finalFaqItems.map(({ question }) => `h3 ${question}`),
            `h2 ${finalPlain(withFaq.data.closing.heading)}`,
          ]);
          // Las respuestas se leen enteras, con la cursiva en <em> y sin asteriscos.
          for (const { question, answer } of finalFaqItems) {
            expect(layout.faqText, label).toContain(question);
            for (const part of answer
              .split(/\*|\n/)
              .map((each) => each.trim())
              .filter(Boolean))
              expect(layout.faqText, label).toContain(part);
          }
          expect(layout.faqText, label).not.toContain('*');
          expect(layout.emCount, `${label}: cursiva de la respuesta`).toBe(1);
          // Sin desplazamiento lateral.
          expect(layout.scrollWidth, label).toBeLessThanOrEqual(layout.clientWidth);
          // A 390 px, todo control que ocupa sitio mide al menos 44 × 44 px.
          if (width === 390) {
            const small = (await finalTargetsOf(page))
              .filter(
                ({ width: w, height: h }) => w < minTouchTarget - 0.01 || h < minTouchTarget - 0.01,
              )
              .map(
                ({ region, tag, name, width: w, height: h }) =>
                  `${region} <${tag}> «${name}» ${w} × ${h}`,
              );
            expect(small, label).toEqual([]);
          }
          // axe necesita JavaScript en la página: solo en los contextos con él.
          if (javaScriptEnabled) {
            const results = await new AxeBuilder({ page }).analyze();
            const serious = results.violations
              .filter(({ impact }) => impact === 'serious' || impact === 'critical')
              .flatMap(({ id, nodes }) => nodes.map((node) => `${id}: ${node.target.join(' ')}`));
            expect(serious, label).toEqual([]);
          }

          // El otro libro, sin preguntas: ni su sección ni sus h3.
          expect((await page.goto(bookPath(withoutFaq)))?.status(), label).toBe(200);
          await expect(
            mainOf(page).getByRole('heading', { name: faqHeading(), exact: true }),
          ).toHaveCount(0);
          await expect(mainOf(page).getByRole('heading', { level: 3 })).toHaveCount(0);
        } finally {
          await context.close();
        }
      }
    } finally {
      removeDir(dir);
    }
  });
});
