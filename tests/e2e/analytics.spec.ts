import { expect, test, type Page } from '@playwright/test';
import { analyticsSettings, books, serveSite, siteOrigin, sitePages, ui } from './support';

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
