import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Browser, type Locator, type Page } from '@playwright/test';
import {
  booksDir,
  bookPath,
  normalizeSpace,
  pageDescriptionOf,
  pageTitleOf,
  plainOf,
  readBooks,
  type Book,
} from './support/books';
import {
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
  textNodesOf,
  titlesOf,
} from './support/project';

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
