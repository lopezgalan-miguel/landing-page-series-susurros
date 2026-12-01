import { expect, test } from '@playwright/test';
import { books, expectSoundPage, foreignRequests, legal, series, ui } from './support';

const { notice } = legal;
const { owner } = series;
const ownerFields = ['name', 'taxId', 'address', 'email'] as const;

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
    const dateLine = (await time.evaluate((el) => el.parentElement?.textContent ?? ''))
      .replace(/\s+/g, ' ')
      .trim();
    expect(dateLine.startsWith(ui.legal.updated), `«${dateLine}» no empieza por la etiqueta`).toBe(
      true,
    );
    expect(dateLine.endsWith(longDate)).toBe(true);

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
