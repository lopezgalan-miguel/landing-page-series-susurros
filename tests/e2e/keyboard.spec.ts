import { expect, test, type Locator, type Page } from '@playwright/test';
import { books, ui } from './support';

// Teclado, foco visible y movimiento reducido (especificación 008). Pocas pruebas (ADR-018).

const [book] = books;
const total = String(book.stories).padStart(2, '0');

// Pulsa Tab y marca el elemento con el foco. Devuelve null cuando el foco sale de la página o
// vuelve a uno ya marcado (fin del recorrido); si no, su descripción y si su contorno se pinta.
async function tab(page: Page) {
  await page.keyboard.press('Tab');
  return page.evaluate(() => {
    const active = document.activeElement;
    if (!(active instanceof HTMLElement) || active === document.body) return null;
    if (active.dataset.reached) return null;
    active.dataset.reached = 'yes';
    const style = getComputedStyle(active);
    return {
      name: `${active.tagName} ${active.getAttribute('href') ?? active.getAttribute('aria-label')}`,
      outline: style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) > 0,
    };
  });
}

test('Tab reaches every link and button, always with a visible focus ring', async ({ page }) => {
  for (const path of ['/', `/${book.slug}/`]) {
    await page.goto(path);
    for (let i = 0; i < 200; i++) {
      const stop = await tab(page);
      if (!stop) break;
      expect(stop.outline, `${path} ${stop.name}`).toBe(true);
    }
    // Ningún enlace ni botón activo y visible se queda sin recibir el foco.
    const missed = await page
      .locator('a[href]:visible, button:not([disabled]):visible')
      .evaluateAll((els) =>
        els.filter((el) => !(el as HTMLElement).dataset.reached).map((el) => el.outerHTML),
      );
    expect(missed, path).toEqual([]);
  }
});

test.describe('story carousel with the keyboard', () => {
  test.beforeEach(() => {
    test.skip(test.info().project.name !== 'mobile', 'El carrusel solo existe por debajo de 42rem');
  });

  test('the arrows respond to Enter, the counter is a status region and focus survives the end', async ({
    page,
  }) => {
    await page.goto(`/${book.slug}/`);
    const counter = page.getByRole('status');
    const next = page.getByRole('button', { name: ui.carousel.next });
    await expect(counter).toHaveText(`01 / ${total}`);

    await next.focus();
    for (let story = 2; story <= book.stories; story++) {
      await page.keyboard.press('Enter');
      await expect(counter).toHaveText(`${String(story).padStart(2, '0')} / ${total}`);
    }
    // En el último relato la flecha se desactiva y el foco no cae al <body>: sigue en el carrusel.
    await expect(next).toBeDisabled();
    await expect
      .poll(() => page.evaluate(() => document.activeElement?.closest('main') !== null))
      .toBe(true);
    await expect(next).not.toBeFocused();
  });
});

test('with reduced motion nothing animates or scrolls smoothly', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(`/${book.slug}/`);
  const moving = await page.evaluate(
    () =>
      [...document.querySelectorAll('*')].filter((el) => {
        const style = getComputedStyle(el);
        const timed = (value: string) => value.split(',').some((part) => parseFloat(part) !== 0);
        return (
          style.scrollBehavior === 'smooth' ||
          timed(style.transitionDuration) ||
          timed(style.animationDuration)
        );
      }).length,
  );
  expect(moving).toBe(0);
});

// La línea de tiempo de vista más cercana: la del propio elemento o la de un antecesor.
const viewTimeline = (locator: Locator) =>
  locator.evaluate((el) => {
    for (let node: Element | null = el; node; node = node.parentElement) {
      const timeline = getComputedStyle(node).animationTimeline;
      if (timeline.includes('view')) return timeline;
    }
    return '';
  });

test('blocks appear on scroll, the first screen does not', async ({ page }) => {
  await page.goto('/');
  expect(await viewTimeline(page.getByRole('heading', { level: 1 }))).toBe('');
  expect(await viewTimeline(page.getByRole('heading', { level: 3 }).first())).toContain('view');

  await page.goto(`/${book.slug}/`);
  expect(await viewTimeline(page.getByRole('heading', { level: 1 }))).toBe('');
  // Por debajo de 42rem (672 px) los relatos van en el carrusel y no aparecen al hacer scroll.
  const desktop = (page.viewportSize()?.width ?? 0) >= 672;
  expect(await viewTimeline(page.locator('ol > li h2').first())).toBe(desktop ? 'view()' : '');
  expect(
    await viewTimeline(page.getByRole('heading', { level: 2, name: ui.bookDetails.heading })),
  ).toContain('view');
});

test('printing shows every block, also those not scrolled into view yet', async ({ page }) => {
  await page.emulateMedia({ media: 'print' });
  await page.goto(`/${book.slug}/`);
  // Ningún bloque lleva la aparición al imprimir: si la llevara, saldría con opacidad 0.
  const animated = await page.evaluate(
    () =>
      [...document.querySelectorAll('*')].filter(
        (el) => getComputedStyle(el).animationName === 'reveal',
      ).length,
  );
  expect(animated).toBe(0);
});
