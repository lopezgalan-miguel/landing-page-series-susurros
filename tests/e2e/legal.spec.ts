import { expect, type Locator, test } from '@playwright/test';
import { books, expectSoundPage, foreignRequests, legal, series, ui } from './support';

const { notice, privacy } = legal;
const { owner } = series;
const ownerFields = ['name', 'taxId', 'address', 'email'] as const;

// La etiqueta `legal.updated` y la fecha no van pegadas. En el texto del HTML compilado (lo que
// leen axe, los lectores de pantalla y los buscadores) las separa un espacio, como en `Brand`: un
// margen o un gap de CSS no basta, porque el texto seguiría siendo «Última actualización1 de…».
// Y en pantalla, medido sobre los glifos (no sobre las cajas, que incluyen el relleno), hay un hueco
// visible si están en la misma línea; si la fecha parte línea, va debajo.
async function expectUpdateLine(time: Locator, longDate: string) {
  const line = await time.evaluate((el) => el.parentElement?.textContent ?? '');
  expect(line.replace(/\s+/g, ' ').trim()).toBe(`${ui.legal.updated} ${longDate}`);
  const [label, date] = await time.evaluate((el, text) => {
    const walker = document.createTreeWalker(el.parentElement ?? el, NodeFilter.SHOW_TEXT);
    const range = document.createRange();
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const at = node.textContent?.indexOf(text) ?? -1;
      if (at < 0) continue;
      range.setStart(node, at);
      range.setEnd(node, at + text.length);
      break;
    }
    const dateRange = document.createRange();
    dateRange.selectNodeContents(el);
    return [range.getClientRects(), dateRange.getClientRects()].map((rects) =>
      [...rects].filter((rect) => rect.width > 0).map((rect) => rect.toJSON() as DOMRect),
    );
  }, ui.legal.updated);
  const end = label?.at(-1);
  const start = date?.[0];
  expect(end && start, 'no se pintan la etiqueta y la fecha').toBeTruthy();
  if (!end || !start) return;
  if (Math.abs(end.top - start.top) < (end.bottom - end.top) / 2)
    expect(
      start.left - end.right,
      'la etiqueta y la fecha se pintan pegadas',
    ).toBeGreaterThanOrEqual(3);
  else expect(start.top).toBeGreaterThanOrEqual(end.bottom - 1);
}

test.describe('legal notice', () => {
  test('identifies the owner with the series data, above the Markdown body @no-js', async ({
    page,
  }) => {
    const foreign = foreignRequests(page);
    const response = await page.goto(notice.path);
    expect(response?.status()).toBe(200);

    // Los textos de interfaz del bloque salen de ui.json (clave `legal`).
    const labels = ui.legal?.ownerLabels ?? {};
    expect(ui.legal?.ownerHeading, 'falta legal.ownerHeading en ui.json').toMatch(/\S/);
    expect(ui.legal?.updated, 'falta legal.updated en ui.json').toMatch(/\S/);
    for (const field of ownerFields)
      expect(labels[field], `falta legal.ownerLabels.${field} en ui.json`).toMatch(/\S/);

    // Título y h1: el `title` de la entrada; la descripción es suya, no la de otra página.
    await expect(page).toHaveTitle(notice.title);
    const main = page.getByRole('main');
    const h1 = main.getByRole('heading', { level: 1 });
    await expect(h1).toHaveText(notice.title);
    const description =
      (await page.locator('meta[name="description"]').getAttribute('content')) ?? '';
    expect(description.length).toBeLessThanOrEqual(155);
    expect([
      notice.title,
      series.seo.description,
      series.author.phrase,
      ui.notFound.description,
      ...books.map((book) => book.summary),
    ]).not.toContain(description);

    // Fecha de actualización: <time datetime> con la fecha larga en castellano (UTC), precedida
    // de legal.updated en el mismo elemento.
    const time = main.locator('time[datetime]');
    await expect(time).toHaveCount(1);
    // La fecha es la `updated` de la entrada (no la de compilación) y es una fecha válida.
    const datetime = (await time.getAttribute('datetime')) ?? '';
    expect(datetime.slice(0, 10)).toBe(notice.updated);
    expect(Number.isNaN(Date.parse(datetime)), `datetime «${datetime}» no es una fecha`).toBe(
      false,
    );
    const longDate = new Date(datetime).toLocaleDateString('es-ES', {
      dateStyle: 'long',
      timeZone: 'UTC',
    });
    await expect(time).toHaveText(longDate);
    await expectUpdateLine(time, longDate);

    // Bloque del titular: h2 de ui.json y una <dl> con las cuatro etiquetas y los cuatro datos
    // de series.owner, en orden.
    const ownerHeading = main.getByRole('heading', {
      level: 2,
      name: ui.legal.ownerHeading,
      exact: true,
    });
    await expect(ownerHeading).toHaveCount(1);
    const dl = main.locator('dl');
    await expect(dl).toHaveCount(1);
    await expect(dl.locator('dt')).toHaveText(ownerFields.map((field) => labels[field]));
    await expect(dl.locator('dd')).toHaveText(ownerFields.map((field) => owner[field]));
    // Cada etiqueta va junto a su dato (dt, dd, dt, dd…), no todas las etiquetas y luego los datos.
    const pairs = await dl.locator('dt, dd').evaluateAll((els) => els.map((el) => el.tagName));
    expect(pairs).toEqual(ownerFields.flatMap(() => ['DT', 'DD']));
    // El dato tiene una sola fuente: ningún marcador se repite en el cuerpo Markdown.
    for (const field of ownerFields)
      await expect(main.getByText(owner[field], { exact: true })).toHaveCount(1);
    await expect(main.getByText(/Pendiente:/)).toHaveCount(ownerFields.length);

    // Titulares: h1, el del titular y los apartados del cuerpo desde h2, sin saltos de nivel.
    const levels = await main
      .getByRole('heading')
      .evaluateAll((els) => els.map((el) => Number(el.tagName.slice(1))));
    expect(levels[0]).toBe(1);
    expect(levels.slice(1).every((level, i) => level >= 2 && level - (levels[i] ?? 1) <= 1)).toBe(
      true,
    );
    await expect(main.getByRole('heading').nth(1)).toHaveText(ui.legal.ownerHeading);
    // Objeto, propiedad intelectual, enlaces a terceros, responsabilidad y legislación.
    expect(levels.filter((level) => level === 2).length).toBeGreaterThanOrEqual(5);

    // Cuerpo Markdown compilado a HTML: sin marcas sueltas, sin el dominio y con «este sitio web».
    const text = (await main.textContent()) ?? '';
    expect(text).not.toMatch(/(^|\s)#{2,}\s|\*\*/);
    expect(text).toContain('este sitio web');
    expect(text).toContain('Amazon');
    // El dominio es el de `site` (astro.config), el mismo del canonical.
    const canonical = await page.locator('link[rel="canonical"]').getAttribute('href');
    expect(text).not.toContain(new URL(canonical ?? '').host);

    // Orden: h1, fecha, bloque del titular y, después, el cuerpo.
    const order = await main.evaluate((el) =>
      [...el.querySelectorAll('h1, time, h2, dl')].map((node) => node.tagName),
    );
    expect(order.slice(0, 4)).toEqual(['H1', 'TIME', 'H2', 'DL']);

    // Bajo la cabecera fija, dentro de los márgenes y en la columna de 62rem; a 390 px los
    // marcadores largos parten línea sin salirse.
    const width = page.viewportSize()?.width ?? 0;
    const bar = await page.getByRole('banner').boundingBox();
    const title = await h1.boundingBox();
    expect(
      (title?.y ?? 0) >= (bar?.y ?? 0) + (bar?.height ?? 0) - 1,
      'la cabecera tapa el h1',
    ).toBe(true);
    expect(title?.width ?? Infinity).toBeLessThanOrEqual(62 * 16);
    for (const element of [h1, time, ownerHeading, ...(await dl.locator('dd').all())]) {
      const box = await element.boundingBox();
      expect(box, 'un elemento del aviso legal no se pinta').not.toBeNull();
      // El texto parte línea dentro de su caja: no se sale de ella aunque la caja quepa.
      const spill = await element.evaluate((el) => el.scrollWidth - el.clientWidth);
      expect(spill, 'un texto del aviso legal no parte línea').toBeLessThanOrEqual(0);
      expect(
        (box?.x ?? 0) >= 16 && (box?.x ?? 0) + (box?.width ?? 0) <= width - 16,
        'un elemento del aviso legal toca el borde de la ventana',
      ).toBe(true);
    }

    await expectSoundPage(page, notice.path);
    expect(foreign).toEqual([]);
  });
});

test.describe('privacy', () => {
  test('says nothing is measured, no tool, no stored data and no cookies @no-js', async ({
    page,
  }) => {
    const foreign = foreignRequests(page);
    const response = await page.goto(privacy.path);
    expect(response?.status()).toBe(200);

    // Título y h1 propios, distintos del aviso legal.
    expect(privacy.title).not.toBe(notice.title);
    await expect(page).toHaveTitle(privacy.title);
    const main = page.getByRole('main');
    await expect(main.getByRole('heading', { level: 1 })).toHaveText(privacy.title);
    const description =
      (await page.locator('meta[name="description"]').getAttribute('content')) ?? '';
    expect(description.length).toBeGreaterThan(0);
    expect(description.length).toBeLessThanOrEqual(155);
    expect(description).not.toBe(series.seo.description);

    // Fecha de actualización visible: la `updated` de la entrada, con su etiqueta de ui.json.
    const time = main.locator('time[datetime]');
    await expect(time).toHaveCount(1);
    await expect(time).toBeVisible();
    const datetime = (await time.getAttribute('datetime')) ?? '';
    expect(datetime.slice(0, 10)).toBe(privacy.updated);
    const longDate = new Date(datetime).toLocaleDateString('es-ES', {
      dateStyle: 'long',
      timeZone: 'UTC',
    });
    await expect(time).toHaveText(longDate);
    await expectUpdateLine(time, longDate);

    // Sin slot: ni bloque del titular ni lista de definición con sus datos.
    await expect(main.locator('dl')).toHaveCount(0);
    await expect(main.getByText(/Pendiente:/)).toHaveCount(0);

    // Apartados desde h2, sin saltos de nivel; uno de ellos trata de las cookies.
    const levels = await main
      .getByRole('heading')
      .evaluateAll((els) => els.map((el) => Number(el.tagName.slice(1))));
    expect(levels[0]).toBe(1);
    expect(levels.slice(1).every((level, i) => level >= 2 && level - (levels[i] ?? 1) <= 1)).toBe(
      true,
    );
    expect(levels.filter((level) => level === 2).length).toBeGreaterThanOrEqual(4);
    await expect(main.getByRole('heading', { level: 2, name: /cookies/i })).not.toHaveCount(0);

    // Texto visible, compilado (sin marcas Markdown sueltas) y por frases, para comprobar que
    // cada respuesta va en negativo y no solo que aparezca la palabra.
    const raw = await main.innerText();
    const text = raw.replace(/\s+/g, ' ');
    expect(text).not.toMatch(/(^|\s)#{2,}\s|\*\*|\]\(/);
    const sentences = raw.split(/(?<=[.:;])\s+|\n+/);
    const denies = (topic: RegExp) =>
      sentences.some(
        (s) =>
          topic.test(s) &&
          /(^|[^\p{L}])(no|ni|sin|tampoco|nunca|nada|ning[uú]n[ao]?)([^\p{L}]|$)/iu.test(s),
      );

    // Qué se mide (nada), con qué herramienta (ninguna), cuánto tiempo (no se conserva nada) y
    // cookies (ni propias ni de terceros).
    expect(text).toMatch(/no se (mide|recoge)/i);
    expect(text).toMatch(/ninguna herramienta de analítica/i);
    expect(text).toMatch(/no se (conserva|guarda)/i);
    expect(denies(/cookies de terceros/i), 'ninguna frase niega las cookies de terceros').toBe(
      true,
    );
    expect(
      denies(/cookies.*propias|propias.*cookies/i),
      'ninguna frase niega las cookies propias',
    ).toBe(true);
    // Amazon y la web del autor son sitios ajenos; el alojamiento puede guardar registros
    // técnicos; la página se actualizará antes de medir nada.
    expect(text).toContain('Amazon');
    expect(text).toMatch(/alojamiento/i);
    expect(text).toMatch(/se actualizará/i);
    expect(text).toMatch(/este sitio web/i);
    // No promete lo que no hay: ninguna herramienta concreta ni el dominio.
    expect(text).not.toMatch(/umami|google analytics|matomo|plausible/i);
    const canonical = await page.locator('link[rel="canonical"]').getAttribute('href');
    expect(text).not.toContain(new URL(canonical ?? '').host);

    // Remite al aviso legal con un enlace interno, sin repetir los datos del titular.
    await expect(main.locator(`a[href="${notice.path}"]`)).not.toHaveCount(0);
    for (const field of ownerFields) expect(text).not.toContain(owner[field]);
    // Enlace a la web del autor, sitio ajeno.
    await expect(main.locator(`a[href="${series.author.profiles[0]?.url}"]`)).not.toHaveCount(0);

    await expectSoundPage(page, privacy.path);
    expect(foreign).toEqual([]);

    // La descripción es suya: no la copia del aviso legal.
    await page.goto(notice.path);
    await expect(page.locator('meta[name="description"]')).not.toHaveAttribute(
      'content',
      description,
    );
  });
});

// Rutas y títulos escritos aquí, no leídos de ui.json: si el pie apunta a otra parte, falla.
const footerLinks = [
  { label: 'Aviso legal', path: notice.path, h1: notice.title },
  { label: 'Privacidad', path: privacy.path, h1: privacy.title },
];

test.describe('footer', () => {
  test('links to both legal pages from every kind of page @no-js', async ({ page }) => {
    // «Cualquier página»: portada, los dos libros, el autor, las propias legales y la 404.
    const pages = [
      '/',
      ...books.map((book) => `/${book.slug}/`),
      '/mic-llorente/',
      notice.path,
      privacy.path,
      '/no-existe/',
    ];
    for (const path of pages) {
      await page.goto(path);
      const footer = page.getByRole('contentinfo');
      // Son enlaces de verdad (rol link, que exige href), visibles, en orden y con el destino
      // exacto: con barra final y sin dominio.
      const links = footer.getByRole('link', { name: /^(Aviso legal|Privacidad)$/ });
      await expect(links, `pie de ${path}`).toHaveText(footerLinks.map((link) => link.label));
      for (const link of footerLinks) {
        const anchor = footer.getByRole('link', { name: link.label, exact: true });
        await expect(anchor, `pie de ${path}`).toHaveAttribute('href', link.path);
        await expect(anchor, `pie de ${path}`).toBeVisible();
      }
      // Ningún <a> del pie queda sin destino.
      await expect(footer.locator('a:not([href])'), `pie de ${path}`).toHaveCount(0);
    }
  });

  test('each footer link opens its own page, not the 404 @no-js', async ({ page }) => {
    for (const link of footerLinks) {
      await page.goto('/');
      await page
        .getByRole('contentinfo')
        .getByRole('link', { name: link.label, exact: true })
        .click();
      // En la misma pestaña y en la ruta exacta, con su h1 y su title, no los de la 404.
      await expect(page).toHaveURL(link.path);
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(link.h1);
      await expect(page.getByRole('heading', { level: 1 })).not.toHaveText(ui.notFound.heading);
      await expect(page).toHaveTitle(link.h1);
    }
  });

  test('keeps the tap target and a visible keyboard focus', async ({ page }, testInfo) => {
    await page.goto('/');
    const footer = page.getByRole('contentinfo');
    // Con el teclado, desde la marca del pie, el tabulador recorre los dos enlaces en orden: un
    // tabindex="-1" o un orden distinto fallan aquí.
    await footer.getByRole('link', { name: ui.brand.label }).focus();
    for (const link of footerLinks) {
      await page.keyboard.press('Tab');
      const anchor = footer.getByRole('link', { name: link.label, exact: true });
      await expect(anchor).toBeFocused();
      // El foco se ve: contorno distinto de «none» y de 0 px.
      const outline = await anchor.evaluate((el) => {
        const style = getComputedStyle(el);
        return `${style.outlineStyle}|${style.outlineWidth}`;
      });
      expect(outline, `foco de «${link.label}»`).not.toMatch(/^(none|hidden)\||\|0px$/);
      // A 390 px el área táctil mide al menos 44 px de alto.
      if (testInfo.project.name === 'mobile')
        expect((await anchor.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
    }
  });
});
