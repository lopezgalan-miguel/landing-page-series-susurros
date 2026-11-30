import { expect, test, type Page } from '@playwright/test';
import { expectSoundPage, foreignRequests, series, ui } from './support';

// Por debajo de 42rem (672 px) el hero sirve la imagen de móvil.
const mobileBreakpoint = 42 * 16;

// El hero es el bloque de <main> que contiene el único h1.
const heroOf = (page: Page) =>
  page.locator('main > *', { has: page.getByRole('heading', { level: 1 }) });

test.describe('series home page', () => {
  test('opens with the tagline as the only h1 over the hero image @no-js', async ({ page }) => {
    expect(ui.home.scroll, 'falta home.scroll en ui.json').toEqual(expect.any(String));
    expect(ui.home.discover, 'falta home.discover en ui.json').toEqual(expect.any(String));
    const foreign = foreignRequests(page);
    const response = await page.goto('/');
    expect(response?.status()).toBe(200);

    await expect(page).toHaveTitle(series.seo.title);
    await expect(page.locator('meta[name="description"]')).toHaveAttribute(
      'content',
      series.seo.description,
    );

    const hero = heroOf(page);
    await expect(hero).toHaveCount(1);
    const h1 = hero.getByRole('heading', { level: 1 });
    await expect(h1).toHaveText(series.tagline);
    // El lema y el texto pasan por RichText: la cursiva es <em> y no queda ningún asterisco.
    await expect(h1.locator('em')).toHaveCount(1);
    await expect(hero).not.toContainText('*');
    await expect(hero.getByText(series.eyebrow, { exact: true })).toBeVisible();
    await expect(hero).toContainText(series.heroText, { useInnerText: true });

    // El hero es la primera pantalla: el lema, el botón y el aviso se ven sin desplazarse.
    await expect(h1).toBeInViewport();
    await expect(hero.getByRole('link', { name: ui.home.discover, exact: true })).toBeInViewport();
    await expect(hero.getByText(ui.home.scroll)).toBeInViewport();

    // Imagen decorativa a toda pantalla; la de móvil por debajo de 42rem y la apaisada encima.
    const image = hero.locator('img');
    await expect(image).toHaveCount(1);
    await expect(image).toHaveAttribute('alt', '');
    const width = page.viewportSize()?.width ?? 0;
    const expected =
      width < mobileBreakpoint
        ? /\/_astro\/corridor-mobile\.[^/]+\.(avif|webp)$/
        : /\/_astro\/hero\.[^/]+\.(avif|webp)$/;
    await expect
      .poll(() => image.evaluate((img: HTMLImageElement) => img.currentSrc))
      .toMatch(expected);

    // De fondo y con el texto encima: cubre el ancho y el alto de la ventana y, en el centro
    // del lema, lo que se ve es el lema, no la imagen ni otra capa.
    const screen = await page.evaluate(() => ({
      width: document.documentElement.clientWidth,
      height: window.innerHeight,
    }));
    const box = await image.boundingBox();
    expect(box?.width ?? 0).toBeGreaterThanOrEqual(screen.width - 1);
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(screen.height - 1);
    const taglineOnTop = await h1.evaluate((el) => {
      const rect = el.getBoundingClientRect();
      const hit = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2);
      return el.contains(hit);
    });
    expect(taglineOnTop, 'la imagen u otra capa tapa el lema').toBe(true);

    await expectSoundPage(page, '/');
    expect(foreign).toEqual([]);
  });

  test('the discover button takes the visitor to the books section @no-js', async ({ page }) => {
    expect(ui.home.discover, 'falta home.discover en ui.json').toEqual(expect.any(String));
    expect(ui.home.booksHeading, 'falta home.booksHeading en ui.json').toEqual(expect.any(String));
    // Sin desplazamiento suave el salto es inmediato y la posición final se mide sin esperas.
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/');

    const discover = heroOf(page).getByRole('link', { name: ui.home.discover, exact: true });
    const href = await discover.getAttribute('href');
    expect(href).toMatch(/^#[\w-]+$/);

    // El ancla es la sección de los libros, con su h2, y está por debajo del hero.
    const section = page.locator(href ?? '#');
    const heading = section.getByRole('heading', { level: 2, name: ui.home.booksHeading });
    await expect(heading).toHaveCount(1);
    await expect(heading).not.toBeInViewport();

    await discover.click();
    await expect(page).toHaveURL(`/${href}`);
    await expect(heading).toBeInViewport();

    // La cabecera es fija: al llegar, el titular queda entero en pantalla y por debajo de ella.
    const header = page.getByRole('banner');
    await expect
      .poll(async () => {
        const [title, bar] = await Promise.all([heading.boundingBox(), header.boundingBox()]);
        if (!title || !bar) return false;
        const height = await page.evaluate(() => window.innerHeight);
        return title.y >= bar.y + bar.height - 1 && title.y + title.height <= height;
      }, 'la cabecera fija tapa el titular «Los libros»')
      .toBe(true);
  });
});
