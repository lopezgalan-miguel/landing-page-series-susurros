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
  premiseImageFileOf,
  readBooks,
  type Book,
} from './support/books';
import { imageFileSize, imageSizeOf, parseSrcset, widthOf } from './support/images';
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
} from './support/project';
import {
  colors,
  expectColor,
  expectPx,
  hasBottomLine,
  isColor,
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
