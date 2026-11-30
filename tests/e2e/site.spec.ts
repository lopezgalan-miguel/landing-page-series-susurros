import { expect, test } from '@playwright/test';
import { expectSoundPage, foreignRequests, series, ui } from './support';

test.describe('home page', () => {
  test('renders with header, navigation and footer @no-js', async ({ page }) => {
    const foreign = foreignRequests(page);
    const response = await page.goto('/');
    expect(response?.status()).toBe(200);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(series.tagline);
    const nav = page.getByRole('navigation', { name: ui.nav.label });
    await expect(nav.getByRole('link', { name: ui.nav.items[0].label })).toHaveAttribute(
      'aria-current',
      'page',
    );
    // En la portada solo «Inicio» es la página actual.
    await expect(nav.locator('[aria-current]')).toHaveCount(1);
    for (const { label } of ui.footer.legalLinks)
      await expect(page.getByRole('contentinfo').getByText(label)).toBeVisible();
    await expectSoundPage(page, '/');
    expect(foreign).toEqual([]);
  });
});

// Entradas esperadas de la navegación, en orden: no se leen de ui.json para que la prueba falle
// si falta alguna.
const navEntries = [
  { label: 'Inicio', path: '/' },
  { label: 'Susurros', path: '/susurros-de-terror/' },
  { label: 'Lamentos', path: '/lamentos-de-terror/' },
  { label: 'Autor', path: '/mic-llorente/' },
];

test.describe('404 page', () => {
  test('shows the site 404 with a link to the home page @no-js', async ({ page }) => {
    const response = await page.goto('/no-existe/');
    expect(response?.status()).toBe(404);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(ui.notFound.heading);
    // En la 404 hay cuatro entradas y ninguna es la página actual.
    const nav = page.getByRole('navigation', { name: ui.nav.label });
    await expect(nav.getByRole('link')).toHaveText(navEntries.map((entry) => entry.label));
    await expect(nav.locator('[aria-current]')).toHaveCount(0);
    await page.getByRole('link', { name: ui.notFound.homeLink }).click();
    await expect(page).toHaveURL('/');
  });
});

test.describe('main navigation', () => {
  test('reaches every page in one click and marks only the current one @no-js', async ({
    page,
  }) => {
    await page.goto('/');
    const links = page.getByRole('navigation', { name: ui.nav.label }).getByRole('link');
    await expect(links).toHaveText(navEntries.map((entry) => entry.label));
    // Rutas exactas, con barra final: una sin barra también llegaría tras la redirección.
    for (const [index, { path }] of navEntries.entries())
      await expect(links.nth(index)).toHaveAttribute('href', path);
    for (const { label, path } of navEntries) {
      await page.goto('/');
      const nav = page.getByRole('navigation', { name: ui.nav.label });
      await nav.getByRole('link', { name: label, exact: true }).click();
      await expect(page).toHaveURL(path);
      // Llega a la página real, no a la 404 servida en esa ruta.
      await expect(page.getByRole('heading', { level: 1 })).not.toHaveText(ui.notFound.heading);
      await expect(nav.getByRole('link')).toHaveCount(navEntries.length);
      await expect(nav.locator('[aria-current]')).toHaveCount(1);
      await expect(nav.getByRole('link', { name: label, exact: true })).toHaveAttribute(
        'aria-current',
        'page',
      );
    }
  });

  test('fits four tappable links and hides the brand name on mobile', async ({ page }) => {
    test.skip(test.info().project.name !== 'mobile', 'solo a 390 px');
    await page.goto('/');
    const links = page.getByRole('navigation', { name: ui.nav.label }).getByRole('link');
    await expect(links).toHaveCount(4);
    const header = await page.getByRole('banner').boundingBox();
    const boxes = [];
    for (const link of await links.all()) {
      const box = await link.boundingBox();
      if (!box) throw new Error('enlace de la navegación sin caja');
      expect(box.height).toBeGreaterThanOrEqual(44);
      expect(box.width).toBeGreaterThanOrEqual(44);
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(390);
      // Dentro de la cabecera: si la lista salta a una segunda fila, se sale por abajo.
      expect(box.y + box.height).toBeLessThanOrEqual((header?.y ?? 0) + (header?.height ?? 0));
      boxes.push(box);
    }
    // Una sola fila y sin solapes: cada área de 44 px es solo de su enlace.
    for (let i = 1; i < boxes.length; i++) {
      expect(Math.abs(boxes[i].y - boxes[0].y)).toBeLessThanOrEqual(1);
      expect(boxes[i].x).toBeGreaterThanOrEqual(boxes[i - 1].x + boxes[i - 1].width);
    }
    // La marca tampoco pisa la primera entrada.
    const brandBox = await page
      .getByRole('banner')
      .getByRole('link', { name: ui.brand.label })
      .boundingBox();
    expect((brandBox?.x ?? 0) + (brandBox?.width ?? 0)).toBeLessThanOrEqual(boxes[0].x);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);

    // El nombre sigue en el árbol (sr-only, no display:none) y el nombre accesible no cambia.
    for (const region of ['banner', 'contentinfo'] as const) {
      const brand = page.getByRole(region).getByRole('link', { name: ui.brand.label });
      await expect(brand).toHaveCount(1);
      const name = brand.locator('span', { hasText: ui.brand.name });
      await expect(name).toHaveCount(1);
      const style = await name.evaluate((el) => {
        const computed = getComputedStyle(el);
        return { display: computed.display, visibility: computed.visibility };
      });
      // display:none o visibility:hidden lo sacarían del árbol de accesibilidad.
      expect(style).toEqual(expect.objectContaining({ visibility: 'visible' }));
      expect(style.display).not.toBe('none');
      const box = await name.boundingBox();
      expect(box?.width).toBeLessThanOrEqual(1);
      expect(box?.height).toBeLessThanOrEqual(1);
      await expect(brand.getByText(ui.brand.initials, { exact: true })).toBeVisible();
    }
  });

  test('shows the brand name next to the initials on desktop', async ({ page }) => {
    test.skip(test.info().project.name !== 'desktop', 'solo en escritorio');
    await page.goto('/');
    // En la cabecera y en el pie: el sr-only solo vale por debajo de 42rem.
    for (const region of ['banner', 'contentinfo'] as const) {
      const brand = page.getByRole(region).getByRole('link', { name: ui.brand.label });
      await expect(brand.getByText(ui.brand.name, { exact: true })).toBeVisible();
      const box = await brand.getByText(ui.brand.name, { exact: true }).boundingBox();
      expect(box?.width).toBeGreaterThan(40);
    }
  });
});
