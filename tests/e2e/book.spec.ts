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
