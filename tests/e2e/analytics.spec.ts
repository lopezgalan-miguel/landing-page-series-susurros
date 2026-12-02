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
// se sirve desde el host de `site`: las pruebas sirven dist/ bajo ese host (y bajo otros)
// interceptando las peticiones (serveSite) y nunca salen a la red.

const scriptsEnabled = () => test.info().project.use.javaScriptEnabled !== false;

// Lo que el navegador sabe de la página abierta: con esto se compara el cuerpo de la visita.
const pageInfo = (page: Page) =>
  page.evaluate(() => ({
    hostname: location.hostname,
    language: navigator.language,
    referrer: document.referrer,
    screen: `${screen.width}x${screen.height}`,
    title: document.title,
  }));

// Sin cookies ni almacenamiento en el navegador, propios o de terceros. Sin JavaScript solo se
// pueden leer las cookies del contexto (que es donde quedaría una que mandara el servidor).
async function expectNothingStored(page: Page) {
  expect(await page.context().cookies()).toEqual([]);
  if (!scriptsEnabled()) return;
  expect(
    await page.evaluate(() => ({
      cookie: document.cookie,
      local: localStorage.length,
      session: sessionStorage.length,
    })),
  ).toEqual({ cookie: '', local: 0, session: 0 });
}

// Las dos tarjetas de la portada, con su enlace «Ver en Amazon» a amazon.es.
async function expectHomeBooks(page: Page) {
  const section = page.locator('section', {
    has: page.getByRole('heading', { level: 2, name: ui.home.booksHeading }),
  });
  await expect(section.getByRole('heading', { level: 3 })).toHaveText(books.map((b) => b.title));
  for (const book of books) {
    await expect(
      section.getByRole('link', { name: `${ui.amazon.label} ${book.title}` }),
    ).toHaveAttribute('href', /^https:\/\/www\.amazon\.es\//);
  }
}

// Pulsa todos los «Ver en Amazon» y «Leer un fragmento» de la página abierta. Se abren en pestaña
// nueva, que se cierra en cuanto aparece.
async function clickButtons(page: Page) {
  const buttons = [
    ...(await page.getByRole('link', { name: new RegExp(`^${ui.amazon.label} `) }).all()),
    ...(await page.getByRole('link', { name: ui.bookActions.excerpt }).all()),
  ];
  expect(buttons.length, page.url()).toBeGreaterThan(0);
  for (const button of buttons) {
    const [popup] = await Promise.all([page.context().waitForEvent('page'), button.click()]);
    await popup.close();
  }
}

test.describe('analytics under the host of site', () => {
  test('every page sends exactly one visit and stores no cookie', async ({ page }) => {
    const traffic = await serveSite(page);

    for (const path of sitePages) {
      // La portada llega desde un asistente de IA y con parámetros de campaña: la visita guarda
      // de dónde viene (referrer) y la dirección con su consulta (los utm_*).
      const landing = path === '/';
      const address = landing ? `${path}?utm_source=chatgpt.com` : path;
      traffic.sent.length = 0;
      await page.goto(
        `${siteOrigin}${address}`,
        landing ? { referer: 'https://chatgpt.com/' } : {},
      );
      await expect(page.locator('h1')).toHaveCount(1);
      await expect.poll(() => traffic.sent.length, { message: path }).toBe(1);
      // Una sola visita por carga, aunque la página termine de cargar después.
      await page.waitForLoadState('networkidle');
      expect(traffic.sent, path).toHaveLength(1);

      const [visit] = traffic.sent;
      expect(visit.method, path).toBe('POST');
      expect(visit.contentType, path).toMatch(/^application\/json\b/);

      // Formato de POST /api/send de Umami: la visita no lleva `name` ni `data`.
      const { url, ...payload } = (visit.body as { payload: Record<string, unknown> }).payload;
      expect(visit.body, path).toStrictEqual({ type: 'event', payload: expect.any(Object) });
      expect(payload, path).toStrictEqual({
        website: analyticsSettings.websiteId,
        ...(await pageInfo(page)),
      });
      if (landing) expect(payload.referrer, path).toBe('https://chatgpt.com/');
      // La URL de la página abierta, con su consulta: la ruta o la dirección completa, siempre
      // la de site.
      expect(typeof url, path).toBe('string');
      expect(new URL(url as string, siteOrigin).href, path).toBe(`${siteOrigin}${address}`);

      await expectNothingStored(page);
    }

    // Solo el sitio y el punto de envío: ningún recurso de otro dominio.
    expect(traffic.foreign).toEqual([]);
  });

  // «No carga» es la página sin JavaScript; «bloqueado», el punto de envío cortado.
  test('with the endpoint blocked or without JavaScript the page works the same @no-js', async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    const traffic = await serveSite(page, { blockEndpoint: true });

    await page.goto(`${siteOrigin}/`);
    // Con JavaScript, el script lo intentó y el envío se cortó; sin él, no sale nada.
    if (scriptsEnabled()) await expect.poll(() => traffic.sent.length).toBe(1);
    await page.waitForLoadState('networkidle');
    expect(traffic.sent).toHaveLength(scriptsEnabled() ? 1 : 0);

    await expectHomeBooks(page);
    // Un envío fallido no deja errores sin capturar en la página.
    expect(errors).toEqual([]);
    // Ni un recurso de otro dominio en su lugar (un píxel, el script de Umami…).
    expect(traffic.foreign).toEqual([]);
    await expectNothingStored(page);
  });
});

test.describe('analytics outside production', () => {
  test('localhost and other hosts send nothing, also when clicking the buttons', async ({
    page,
  }) => {
    const site = new URL(siteOrigin);
    // Hosts que no son el de site: un subdominio (contiene el host de site) y el mismo nombre con
    // otro puerto (location.hostname coincide, location.host no).
    const otherPort = new URL(siteOrigin);
    otherPort.port = '8443';
    const otherHosts = [`${site.protocol}//preview.${site.host}`, otherPort.origin];
    const served = [siteOrigin, ...otherHosts];
    const traffic = await serveSite(page, { under: served });

    // Control: con este mismo arnés, bajo el host de site la visita sí sale. Si no, que no
    // salga nada en los demás no probaría nada.
    await page.goto(`${siteOrigin}/`);
    await expect.poll(() => traffic.sent.length).toBe(1);
    await page.waitForLoadState('networkidle');
    traffic.sent.length = 0;

    // Lo que pida la propia página a un origen que no sirve el sitio (las pestañas de Amazon y
    // del fragmento son otras páginas y no cuentan).
    const local = new URL(test.info().project.use.baseURL ?? '').origin;
    const foreign: string[] = [];
    page.on('request', (request) => {
      const { origin } = new URL(request.url());
      if (origin !== local && !served.includes(origin)) foreign.push(request.url());
    });

    // En localhost (pnpm preview), todas las páginas y todos los botones.
    for (const path of sitePages) {
      await page.goto(path);
      await page.waitForLoadState('networkidle');
    }
    for (const path of ['/', ...books.map((book) => `/${book.slug}/`)]) {
      await page.goto(path);
      await clickButtons(page);
      await page.waitForLoadState('networkidle');
    }

    // En otros hosts, la portada y sus botones.
    for (const origin of otherHosts) {
      await page.goto(`${origin}/`);
      await expect(page.locator('h1')).toHaveCount(1);
      await page.waitForLoadState('networkidle');
      await clickButtons(page);
      await page.waitForLoadState('networkidle');
    }

    expect(traffic.sent).toEqual([]);
    expect(foreign).toEqual([]);
  });
});

// Lo que cada libro enlaza, leído de su YAML para no copiarlo: el id de la entrada (el nombre del
// archivo, que es también su ruta), el formato de la primera edición (la del botón sin formato) y
// la dirección del fragmento.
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

// Solo los eventos (llevan `name`); la visita no.
const eventsOf = (sent: AnalyticsRequest[]) =>
  sent.filter((request) => {
    const payload = (request.body as { payload?: { name?: unknown } } | null)?.payload;
    return payload?.name !== undefined;
  });

const amazonButton = (scope: Page | Locator, book: Linked) =>
  scope.getByRole('link', { name: `${ui.amazon.label} ${book.title}`, exact: true });

const excerptLink = (page: Page, book: Linked) =>
  page
    .getByRole('link', { name: ui.bookActions.excerpt, exact: true })
    .and(page.locator(`[href="${book.excerpt}"]`));

const booksSection = (page: Page) =>
  page.locator('section', {
    has: page.getByRole('heading', { level: 2, name: ui.home.booksHeading }),
  });

// Comprueba un evento con el formato de POST /api/send de Umami: los datos de la página en que se
// pulsó, el nombre y exactamente los datos del evento, ni uno más.
async function expectEvent(
  request: AnalyticsRequest,
  page: Page,
  path: string,
  name: string,
  data: Record<string, string>,
) {
  expect(request.method, path).toBe('POST');
  expect(request.contentType, path).toMatch(/^application\/json\b/);
  expect(request.body, path).toStrictEqual({ type: 'event', payload: expect.any(Object) });
  const { url, ...payload } = (request.body as { payload: Record<string, unknown> }).payload;
  expect(payload, path).toStrictEqual({
    website: analyticsSettings.websiteId,
    ...(await pageInfo(page)),
    name,
    data,
  });
  expect(typeof url, path).toBe('string');
  expect(new URL(url as string, siteOrigin).href, path).toBe(`${siteOrigin}${path}`);
}

// Pulsa un enlace que abre pestaña nueva y devuelve la dirección de esa pestaña, ya cerrada.
async function clickToPopup(page: Page, link: Locator) {
  const [popup] = await Promise.all([page.context().waitForEvent('page'), link.click()]);
  await popup.waitForLoadState('domcontentloaded');
  const address = popup.url();
  await popup.close();
  return address;
}

// Abre la página bajo el host de site y espera a su visita, para que lo siguiente sean eventos.
async function openUnderSite(page: Page, traffic: { sent: AnalyticsRequest[] }, path: string) {
  traffic.sent.length = 0;
  await page.goto(`${siteOrigin}${path}`);
  await expect(page.locator('h1')).toHaveCount(1);
  await expect.poll(() => traffic.sent.length, { message: `visita de ${path}` }).toBe(1);
  await page.waitForLoadState('networkidle');
}

// Registra en la página cada clic que llega a window después de todos los manejadores (fase de
// burbuja): su tipo y, si llegó cancelado, « cancelled». El script nunca puede llamar a
// preventDefault, y tampoco detener el clic (stopPropagation) para que no se note: entonces no
// llegaría y faltaría en el registro.
async function recordClicks(page: Page) {
  await page.evaluate(() => {
    const log: string[] = [];
    (window as unknown as { clicks: string[] }).clicks = log;
    for (const type of ['click', 'auxclick']) {
      window.addEventListener(type, (event) => {
        log.push(event.defaultPrevented ? `${type} cancelled` : type);
      });
    }
  });
}

// Los clics registrados desde la última llamada.
const takeClicks = (page: Page) =>
  page.evaluate(() => (window as unknown as { clicks: string[] }).clicks.splice(0));

// Errores sin capturar de la página: un clic en cualquier enlace no puede romper el script.
function pageErrors(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  return errors;
}

test.describe('analytics events under the host of site', () => {
  test('«Ver en Amazon» sends amazon_click with book, format and position, and opens Amazon', async ({
    page,
  }) => {
    const errors = pageErrors(page);
    const traffic = await serveSite(page);

    // Tarjetas de la portada (posición card) y cierre de cada página de libro (closing).
    const places = [
      ...linked.map((book) => ({ path: '/', book, position: 'card' })),
      ...linked.map((book) => ({ path: `/${book.slug}/`, book, position: 'closing' })),
    ];
    for (const { path, book, position } of places) {
      await openUnderSite(page, traffic, path);
      await recordClicks(page);
      const scope = path === '/' ? booksSection(page) : page;
      const button = amazonButton(scope, book);
      await expect(button, `${path} ${book.slug}`).toHaveCount(1);
      const href = (await button.getAttribute('href')) ?? '';
      expect(href, `${path} ${book.slug}`).toMatch(/^https:\/\/www\.amazon\.es\//);

      traffic.sent.length = 0;
      // La pestaña nueva abre la ficha que enlaza el botón: el envío no cambia el destino.
      expect(await clickToPopup(page, button), `${path} ${book.slug}`).toBe(href);
      await expect.poll(() => eventsOf(traffic.sent).length, { message: path }).toBe(1);
      await page.waitForLoadState('networkidle');
      // Un solo evento por clic y ninguna visita nueva: la página no se ha movido.
      expect(traffic.sent, `${path} ${book.slug}`).toHaveLength(1);
      await expectEvent(traffic.sent[0], page, path, 'amazon_click', {
        book: book.slug,
        format: book.format,
        position,
      });
      expect(await takeClicks(page), `${path} ${book.slug}`).toEqual(['click']);
    }
    expect(errors).toEqual([]);
  });

  test('«Leer un fragmento» sends excerpt_click with the book only', async ({ page }) => {
    const errors = pageErrors(page);
    const traffic = await serveSite(page);

    for (const path of ['/', ...linked.map((book) => `/${book.slug}/`)]) {
      // En la portada, el fragmento de cada tarjeta; en la página de libro, el suyo.
      const inPage = path === '/' ? linked : linked.filter((book) => path === `/${book.slug}/`);
      for (const book of inPage) {
        await openUnderSite(page, traffic, path);
        await recordClicks(page);
        const link = excerptLink(page, book);
        await expect(link, `${path} ${book.slug}`).toHaveCount(1);

        traffic.sent.length = 0;
        expect(await clickToPopup(page, link), `${path} ${book.slug}`).toBe(book.excerpt);
        await expect.poll(() => eventsOf(traffic.sent).length, { message: path }).toBe(1);
        await page.waitForLoadState('networkidle');
        expect(traffic.sent, `${path} ${book.slug}`).toHaveLength(1);
        // Solo el libro: ni formato ni posición.
        await expectEvent(traffic.sent[0], page, path, 'excerpt_click', { book: book.slug });
        expect(await takeClicks(page), `${path} ${book.slug}`).toEqual(['click']);
      }
    }
    expect(errors).toEqual([]);
  });

  test('keyboard, middle and modified clicks send the event too; right click and other links, none', async ({
    page,
  }) => {
    const errors = pageErrors(page);
    const traffic = await serveSite(page);
    const [book] = linked;
    await openUnderSite(page, traffic, '/');
    await recordClicks(page);
    const button = amazonButton(booksSection(page), book);
    const href = (await button.getAttribute('href')) ?? '';
    const amazonEvent = { book: book.slug, format: book.format, position: 'card' };
    const closeOtherPages = async () => {
      for (const other of page.context().pages()) if (other !== page) await other.close();
    };

    // Con el teclado: Intro sobre el botón enfocado.
    traffic.sent.length = 0;
    await button.focus();
    const [popup] = await Promise.all([
      page.context().waitForEvent('page'),
      page.keyboard.press('Enter'),
    ]);
    await popup.waitForLoadState('domcontentloaded');
    expect(popup.url()).toBe(href);
    await popup.close();
    await expect.poll(() => eventsOf(traffic.sent).length).toBe(1);
    await page.waitForLoadState('networkidle');
    expect(traffic.sent).toHaveLength(1);
    await expectEvent(traffic.sent[0], page, '/', 'amazon_click', amazonEvent);
    expect(await takeClicks(page), 'Intro').toEqual(['click']);

    // Con el botón central (auxclick) y con Ctrl o Cmd (abrir en otra pestaña), en el botón de
    // Amazon y en el fragmento: un evento por pulsación.
    const presses: { how: string; options: Parameters<Locator['click']>[0]; clicks: string[] }[] = [
      { how: 'middle', options: { button: 'middle' }, clicks: ['auxclick'] },
      { how: 'modifier', options: { modifiers: ['ControlOrMeta'] }, clicks: ['click'] },
    ];
    for (const { how, options, clicks } of presses) {
      for (const [link, name, data] of [
        [button, 'amazon_click', amazonEvent],
        [excerptLink(page, book), 'excerpt_click', { book: book.slug }],
      ] as const) {
        traffic.sent.length = 0;
        await link.click(options);
        await expect
          .poll(() => eventsOf(traffic.sent).length, { message: `${how} ${name}` })
          .toBe(1);
        await page.waitForLoadState('networkidle');
        expect(traffic.sent, `${how} ${name}`).toHaveLength(1);
        await expectEvent(traffic.sent[0], page, '/', name, data);
        expect(await takeClicks(page), `${how} ${name}`).toEqual(clicks);
        await closeOtherPages();
      }
    }

    // El botón derecho abre el menú contextual, no el enlace: también dispara auxclick (se
    // comprueba que llegó), pero no es pulsar el botón y no envía nada.
    traffic.sent.length = 0;
    await button.click({ button: 'right' });
    expect(await takeClicks(page), 'right').toEqual(['auxclick']);
    await page.waitForLoadState('networkidle');
    expect(traffic.sent, 'right').toEqual([]);
    await closeOtherPages();

    // Un enlace sin data-analytics-event no envía nada: «Descubrir los libros» baja a la sección
    // sin salir de la página.
    traffic.sent.length = 0;
    await page.getByRole('link', { name: ui.home.discover, exact: true }).click();
    await expect(page).toHaveURL(/#/);
    await page.waitForLoadState('networkidle');
    expect(traffic.sent).toEqual([]);
    expect(errors).toEqual([]);
  });

  // El evento lleva lo que dice el enlace pulsado, no lo que se deduce de la página ni un valor
  // fijo: hoy las dos ediciones son kindle, la portada solo tiene tarjetas y cada página de libro
  // solo su cierre, así que un script que mandara format 'kindle' fijo o la posición según la
  // ruta pasaría las demás pruebas. Se cambian los datos del botón y el evento tiene que
  // seguirlos. Pulsar dentro del enlace (sobre un elemento hijo) cuenta como pulsarlo.
  test('the event carries the data of the pressed link, also when pressing inside it', async ({
    page,
  }) => {
    const errors = pageErrors(page);
    const traffic = await serveSite(page);
    const [first, second] = linked;
    await openUnderSite(page, traffic, '/');
    await recordClicks(page);

    const button = amazonButton(booksSection(page), first);
    await button.evaluate((element: HTMLElement, book) => {
      element.dataset.analyticsBook = book;
      element.dataset.analyticsFormat = 'paperback';
      element.dataset.analyticsPosition = 'closing';
    }, second.slug);
    traffic.sent.length = 0;
    await clickToPopup(page, button);
    await expect.poll(() => eventsOf(traffic.sent).length, { message: 'amazon' }).toBe(1);
    await page.waitForLoadState('networkidle');
    expect(traffic.sent).toHaveLength(1);
    await expectEvent(traffic.sent[0], page, '/', 'amazon_click', {
      book: second.slug,
      format: 'paperback',
      position: 'closing',
    });

    // El texto del fragmento, dentro de un <span>: el clic sale del hijo y sube hasta el enlace.
    const link = excerptLink(page, second);
    await link.evaluate((element) => {
      const inner = document.createElement('span');
      inner.append(...element.childNodes);
      element.append(inner);
    });
    traffic.sent.length = 0;
    expect(await clickToPopup(page, link.locator('span'))).toBe(second.excerpt);
    await expect.poll(() => eventsOf(traffic.sent).length, { message: 'excerpt' }).toBe(1);
    await page.waitForLoadState('networkidle');
    expect(traffic.sent).toHaveLength(1);
    await expectEvent(traffic.sent[0], page, '/', 'excerpt_click', { book: second.slug });

    expect(await takeClicks(page)).toEqual(['click', 'click']);
    expect(errors).toEqual([]);
  });

  // «No carga» es la página sin JavaScript; «bloqueado», el punto de envío cortado.
  test('with the endpoint blocked or without JavaScript the buttons still open their target @no-js', async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    const traffic = await serveSite(page, { blockEndpoint: true });
    await page.goto(`${siteOrigin}/`);
    await expect(page.locator('h1')).toHaveCount(1);
    await page.waitForLoadState('networkidle');

    for (const book of linked) {
      traffic.sent.length = 0;
      const button = amazonButton(booksSection(page), book);
      const href = (await button.getAttribute('href')) ?? '';
      expect(href, book.slug).toMatch(/^https:\/\/www\.amazon\.es\//);
      expect(await clickToPopup(page, button), book.slug).toBe(href);
      await page.waitForLoadState('networkidle');
      // Con JavaScript, el script intentó enviar el evento y el envío se cortó; sin él, nada.
      const attempted = eventsOf(traffic.sent);
      expect(attempted, book.slug).toHaveLength(scriptsEnabled() ? 1 : 0);
      if (scriptsEnabled()) {
        await expectEvent(attempted[0], page, '/', 'amazon_click', {
          book: book.slug,
          format: book.format,
          position: 'card',
        });
      }

      // El fragmento también abre su destino.
      traffic.sent.length = 0;
      expect(await clickToPopup(page, excerptLink(page, book)), book.slug).toBe(book.excerpt);
      await page.waitForLoadState('networkidle');
      expect(eventsOf(traffic.sent), book.slug).toHaveLength(scriptsEnabled() ? 1 : 0);
    }
    // La página no se ha movido ni da errores sin capturar.
    expect(new URL(page.url()).pathname).toBe('/');
    expect(errors).toEqual([]);
  });
});

test.describe('own JavaScript', () => {
  // Presupuesto de web.md, «Rendimiento y accesibilidad»: el JavaScript propio de cada página
  // (los scripts en línea que no son JSON-LD y los .js del mismo origen), comprimido con gzip.
  test('every page ships less than 10 KB of own JavaScript, gzipped', async ({ page }) => {
    const budget = 10 * 1024;
    const local = new URL(test.info().project.use.baseURL ?? '').origin;

    for (const path of sitePages) {
      const files: Promise<Buffer>[] = [];
      const listener = (response: import('@playwright/test').Response) => {
        const url = new URL(response.url());
        const isScript =
          response.request().resourceType() === 'script' || /\.m?js$/.test(url.pathname);
        if (url.origin === local && isScript) files.push(response.body());
      };
      page.on('response', listener);
      await page.goto(path);
      await page.waitForLoadState('networkidle');
      page.off('response', listener);

      const inline = await page
        .locator('script:not([src])')
        .evaluateAll((scripts) =>
          scripts
            .filter((script) => script.getAttribute('type') !== 'application/ld+json')
            .map((script) => script.textContent ?? ''),
        );
      const sources = [...inline.map((code) => Buffer.from(code)), ...(await Promise.all(files))];
      const gzipped = sources.reduce((total, code) => total + gzipSync(code).length, 0);

      // Hay JavaScript propio (al menos el de la analítica) y cabe en el presupuesto.
      expect(sources.length, path).toBeGreaterThan(0);
      expect(gzipped, path).toBeLessThan(budget);
    }
  });
});
