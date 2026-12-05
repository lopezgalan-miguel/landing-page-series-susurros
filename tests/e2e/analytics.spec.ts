import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { expect, test, type Locator, type Page } from '@playwright/test';
import {
  analyticsSettings,
  books,
  serveSite,
  siteOrigin,
  sitePages,
  ui,
  type AnalyticsRequest,
} from './support';

// Analítica sin cookies (web.md, «Medición»; especificación 007). Solo se envía cuando la página
// se sirve desde el host de `site`: las pruebas sirven dist/ bajo ese host interceptando las
// peticiones (serveSite) y nunca salen a la red.

// Lo que cada libro enlaza, leído de su YAML: el formato de la primera edición (la del botón) y la
// dirección del fragmento.
const linked = books.map((book) => {
  const yaml = readFileSync(
    new URL(`../../src/content/books/${book.slug}.yaml`, import.meta.url),
    'utf8',
  );
  return {
    ...book,
    format: /^editions:\s*\n\s*-\s*format:\s*(\S+)/m.exec(yaml)?.[1] ?? '',
    excerpt: /^excerpt:\s*(\S+)/m.exec(yaml)?.[1] ?? '',
  };
});

type Linked = (typeof linked)[number];

const payloadOf = (request: AnalyticsRequest) =>
  (request.body as { payload: Record<string, unknown> }).payload;

// Solo los eventos (llevan `name`); la visita no.
const eventsOf = (sent: AnalyticsRequest[]) =>
  sent.filter((request) => payloadOf(request).name !== undefined);

const booksSection = (page: Page) =>
  page.locator('section', {
    has: page.getByRole('heading', { level: 2, name: ui.home.booksHeading }),
  });

const amazonButton = (scope: Page | Locator, book: Linked) =>
  scope.getByRole('link', { name: `${ui.amazon.label} ${book.title}`, exact: true });

const excerptLink = (page: Page, book: Linked) =>
  page
    .getByRole('link', { name: ui.bookActions.excerpt, exact: true })
    .and(page.locator(`[href="${book.excerpt}"]`));

// Pulsa un enlace que abre pestaña nueva y devuelve la dirección de esa pestaña, ya cerrada.
async function clickToPopup(page: Page, link: Locator) {
  const [popup] = await Promise.all([page.context().waitForEvent('page'), link.click()]);
  await popup.waitForLoadState('domcontentloaded');
  const address = popup.url();
  await popup.close();
  return address;
}

// Abre la página bajo el host de site, espera su visita y vacía el registro.
async function openUnderSite(page: Page, traffic: { sent: AnalyticsRequest[] }, path: string) {
  await page.goto(`${siteOrigin}${path}`);
  await expect.poll(() => traffic.sent.length, { message: `visita de ${path}` }).toBe(1);
  traffic.sent.length = 0;
}

// Pulsa el enlace y comprueba que abre su destino y envía un solo evento con estos datos.
async function expectEvent(
  page: Page,
  traffic: { sent: AnalyticsRequest[] },
  link: Locator,
  name: string,
  data: Record<string, string>,
) {
  const href = (await link.getAttribute('href')) ?? '';
  expect(await clickToPopup(page, link)).toBe(href);
  await expect.poll(() => eventsOf(traffic.sent).length, { message: name }).toBe(1);
  expect(payloadOf(traffic.sent[0])).toMatchObject({
    website: analyticsSettings.websiteId,
    name,
    data,
  });
  traffic.sent.length = 0;
}

test.describe('analytics under the host of site', () => {
  test('every page sends exactly one visit and stores no cookie', async ({ page }) => {
    const traffic = await serveSite(page);

    for (const path of sitePages) {
      traffic.sent.length = 0;
      await page.goto(`${siteOrigin}${path}`);
      await expect.poll(() => traffic.sent.length, { message: path }).toBe(1);
      await page.waitForLoadState('networkidle');
      expect(traffic.sent, path).toHaveLength(1);
      expect(payloadOf(traffic.sent[0]), path).toMatchObject({
        website: analyticsSettings.websiteId,
        url: path,
      });
      expect(payloadOf(traffic.sent[0]).name, path).toBeUndefined();
      expect(await page.context().cookies(), path).toEqual([]);
    }
    expect(traffic.foreign).toEqual([]);
  });

  test('«Ver en Amazon» sends amazon_click with book, format and position', async ({ page }) => {
    const traffic = await serveSite(page);

    await openUnderSite(page, traffic, '/');
    for (const book of linked) {
      await expectEvent(page, traffic, amazonButton(booksSection(page), book), 'amazon_click', {
        book: book.slug,
        format: book.format,
        position: 'card',
      });
    }
    for (const book of linked) {
      await openUnderSite(page, traffic, `/${book.slug}/`);
      await expectEvent(page, traffic, amazonButton(page, book), 'amazon_click', {
        book: book.slug,
        format: book.format,
        position: 'closing',
      });
    }
  });

  test('«Leer un fragmento» sends excerpt_click with the book', async ({ page }) => {
    const traffic = await serveSite(page);
    const [book] = linked;

    await openUnderSite(page, traffic, `/${book.slug}/`);
    await expectEvent(page, traffic, excerptLink(page, book), 'excerpt_click', {
      book: book.slug,
    });
  });

  // «No carga» es la página sin JavaScript; «bloqueado», el punto de envío cortado.
  test('with the endpoint blocked or without JavaScript the buttons still open their target @no-js', async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await serveSite(page, { blockEndpoint: true });
    await page.goto(`${siteOrigin}/`);

    for (const book of linked) {
      const button = amazonButton(booksSection(page), book);
      const href = (await button.getAttribute('href')) ?? '';
      expect(href, book.slug).toMatch(/^https:\/\/www\.amazon\.es\//);
      expect(await clickToPopup(page, button), book.slug).toBe(href);
      expect(await clickToPopup(page, excerptLink(page, book)), book.slug).toBe(book.excerpt);
    }
    expect(new URL(page.url()).pathname).toBe('/');
    expect(errors).toEqual([]);
  });
});

test('outside production (localhost) nothing is sent, also when clicking the buttons', async ({
  page,
}) => {
  const traffic = await serveSite(page);

  for (const path of ['/', ...linked.map((book) => `/${book.slug}/`)]) {
    await page.goto(path);
    for (const link of await page
      .getByRole('link', { name: new RegExp(`^${ui.amazon.label} |^${ui.bookActions.excerpt}$`) })
      .all()) {
      await clickToPopup(page, link);
    }
    await page.waitForLoadState('networkidle');
  }
  expect(traffic.sent).toEqual([]);
});

// Presupuesto de web.md: el JavaScript propio de cada página, comprimido con gzip.
test('every page ships at most 10 KB of own JavaScript, gzipped', async ({ page }) => {
  const budget = 10 * 1024;
  const local = new URL(test.info().project.use.baseURL ?? '').origin;

  for (const path of sitePages) {
    const files: Promise<Buffer>[] = [];
    const listener = (response: import('@playwright/test').Response) => {
      const url = new URL(response.url());
      if (url.origin === local && response.request().resourceType() === 'script')
        files.push(response.body());
    };
    page.on('response', listener);
    await page.goto(path);
    await page.waitForLoadState('networkidle');
    page.off('response', listener);

    const inline = await page
      .locator('script:not([src]):not([type="application/ld+json"])')
      .evaluateAll((scripts) => scripts.map((script) => script.textContent ?? ''));
    const sources = [...inline.map((code) => Buffer.from(code)), ...(await Promise.all(files))];
    const gzipped = sources.reduce((total, code) => total + gzipSync(code).length, 0);
    expect(gzipped, path).toBeLessThanOrEqual(budget);
  }
});
