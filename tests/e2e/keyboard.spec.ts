import { expect, test, type Page } from '@playwright/test';
import { books, ui } from './support';

// Lo que tiene que recibir el foco con Tab: enlaces, botones activos y lo que lleva tabindex="0"
// a propósito (la lista de relatos, que se desplaza con las flechas del teclado).
const interactive = 'a[href], button:not([disabled]), [tabindex="0"]';

// Una parada de tabulación: qué elemento tiene el foco y cómo se pinta.
interface Stop {
  readonly key: string;
  readonly isSkipLink: boolean;
  // Coincide con `interactive` y se ve en el momento de recibir el foco.
  readonly expected: boolean;
  readonly outlineStyle: string;
  readonly outlineWidth: number;
  // El color del contorno no es transparente.
  readonly outlineOpaque: boolean;
  // Se ve: algún trozo está dentro de la ventana (tras el desplazamiento al enfocarlo) y, en el
  // centro de ese trozo, lo que hay es el propio elemento, no algo que lo tape ni un recorte.
  readonly inView: boolean;
}

// Marca cada elemento con una clave legible (etiqueta, nombre y número) para poder comparar
// conjuntos entre llamadas a evaluate.
async function installHelpers(page: Page) {
  await page.evaluate((selector) => {
    let next = 0;
    const w = window as unknown as Record<string, unknown>;
    w.__keyOf = (el: Element) => {
      if (!(el instanceof HTMLElement)) return '';
      if (!el.dataset.keyboardKey) {
        const name = (el.getAttribute('aria-label') ?? el.textContent ?? '')
          .trim()
          .replace(/\s+/g, ' ')
          .slice(0, 40);
        const href = el.getAttribute('href');
        el.dataset.keyboardKey = `${el.tagName.toLowerCase()} "${name}"${href ? ` ${href}` : ''} #${next++}`;
      }
      return el.dataset.keyboardKey;
    };
    w.__isShown = (el: Element) => {
      const rect = el.getBoundingClientRect();
      return (
        el.checkVisibility({ visibilityProperty: true, opacityProperty: true }) &&
        rect.width > 1 &&
        rect.height > 1
      );
    };
    w.__expectedKeys = () => {
      const keyOf = w.__keyOf as (el: Element) => string;
      const isShown = w.__isShown as (el: Element) => boolean;
      return [...document.querySelectorAll(selector)].filter(isShown).map(keyOf);
    };
  }, interactive);
}

const expectedKeys = (page: Page) =>
  page.evaluate(() =>
    ((window as unknown as Record<string, unknown>).__expectedKeys as () => string[])(),
  );

// Pulsa Tab y describe el elemento con el foco; null cuando el foco sale de la página.
async function tab(page: Page): Promise<Stop | null> {
  await page.keyboard.press('Tab');
  return page.evaluate(
    async ({ selector, skipText }) => {
      const w = window as unknown as Record<string, unknown>;
      const keyOf = w.__keyOf as (el: Element) => string;
      const isShown = w.__isShown as (el: Element) => boolean;
      const active = document.activeElement;
      if (!active || active === document.body || active === document.documentElement) return null;

      // El navegador desplaza la página (y la lista) hasta el foco, a veces con animación: se
      // espera hasta un segundo a que entre en la ventana. Si en el centro de lo que asoma hay otra
      // cosa (la cabecera fija, una capa encima, un recorte como el de sr-only), no se ve.
      const inViewNow = () => {
        const rect = active.getBoundingClientRect();
        const left = Math.max(0, rect.left);
        const right = Math.min(window.innerWidth, rect.right);
        const top = Math.max(0, rect.top);
        const bottom = Math.min(window.innerHeight, rect.bottom);
        if (right <= left || bottom <= top) return false;
        const hit = document.elementFromPoint((left + right) / 2, (top + bottom) / 2);
        return !!hit && active.contains(hit);
      };
      const start = performance.now();
      while (!inViewNow() && performance.now() - start < 1000) {
        await new Promise((resolve) => requestAnimationFrame(resolve));
      }

      const style = getComputedStyle(active);
      const main = document.querySelector('main');
      return {
        key: keyOf(active),
        isSkipLink:
          !!main?.id &&
          active.getAttribute('href') === `#${main.id}` &&
          active.textContent?.trim() === skipText,
        expected: active.matches(selector) && isShown(active),
        outlineStyle: style.outlineStyle,
        outlineWidth: parseFloat(style.outlineWidth) || 0,
        // rgba(…, 0), oklch(… / 0) o transparent: contorno que no se pinta.
        outlineOpaque: !/(^transparent$)|[,/]\s*0(\.0*)?\s*\)$/.test(style.outlineColor.trim()),
        inView: inViewNow(),
      };
    },
    { selector: interactive, skipText: ui.skipLink },
  );
}

test.describe('keyboard navigation', () => {
  test('reaches every link and button with Tab, always with a visible focus ring', async ({
    page,
  }) => {
    for (const path of ['/', `/${books[0].slug}/`]) {
      await test.step(path, async () => {
        await page.goto(path);
        await page.waitForLoadState('load');
        await installHelpers(page);
        const before = await expectedKeys(page);

        const stops: Stop[] = [];
        for (let i = 0; i < 300; i++) {
          const stop = await tab(page);
          // Fin del recorrido: el foco sale de la página o vuelve a una parada ya vista.
          if (!stop || stops.some((seen) => seen.key === stop.key)) break;
          stops.push(stop);
        }

        // Lo que se puede activar al empezar y al terminar: el recorrido desplaza el carrusel,
        // así que una flecha puede activarse o desactivarse por el camino.
        const after = new Set(await expectedKeys(page));
        const reachable = before.filter((key) => after.has(key));
        expect(reachable.length, 'enlaces y botones de la página').toBeGreaterThan(5);

        const focused = new Set(stops.map((stop) => stop.key));
        // El primero, el enlace de salto al contenido.
        expect(stops[0]?.isSkipLink, `primera parada: ${stops[0]?.key}`).toBe(true);
        // Todos los enlaces y botones activos y visibles reciben el foco…
        expect(reachable.filter((key) => !focused.has(key))).toEqual([]);
        // …y nada más: ni elementos ocultos, ni desactivados, ni sin enlace.
        expect(stops.filter((stop) => !stop.expected).map((stop) => stop.key)).toEqual([]);
        // En cada parada el foco se ve: contorno pintado y elemento dentro de la ventana.
        expect(
          stops
            .filter(
              (stop) =>
                stop.outlineStyle === 'none' || stop.outlineWidth <= 0 || !stop.outlineOpaque,
            )
            .map((stop) => `${stop.key}: ${stop.outlineStyle} ${stop.outlineWidth}px`),
        ).toEqual([]);
        expect(stops.filter((stop) => !stop.inView).map((stop) => stop.key)).toEqual([]);
      });
    }
  });
});

test.describe('story carousel with the keyboard', () => {
  const [book] = books;
  const total = String(book.stories).padStart(2, '0');

  test.beforeEach(async ({ page }, { project }) => {
    test.skip(project.name !== 'mobile', 'El carrusel solo existe por debajo de 42rem');
    await page.goto(`/${book.slug}/`);
  });

  test('Enter and Space on the arrows move the list one story at a time', async ({ page }) => {
    const next = page.getByRole('button', { name: ui.carousel.next });
    const previous = page.getByRole('button', { name: ui.carousel.previous });
    const counter = page.getByRole('status');
    const list = page.locator('main ol').first();
    // Índice de la tarjeta que cabe entera, a lo ancho, dentro de la lista; -1 si ninguna.
    const shownCard = () =>
      list.evaluate((el) => {
        const box = el.getBoundingClientRect();
        return [...el.children].findIndex((card) => {
          const rect = card.getBoundingClientRect();
          return rect.left >= box.left - 1 && rect.right <= box.right + 1;
        });
      });
    await expect(counter).toHaveText(`01 / ${total}`);

    await next.focus();
    await page.keyboard.press('Enter');
    await expect(counter).toHaveText(`02 / ${total}`);
    // La lista se mueve de verdad: la segunda tarjeta queda a la vista, no solo cambia el número.
    await expect.poll(shownCard).toBe(1);
    await page.keyboard.press('Space');
    await expect(counter).toHaveText(`03 / ${total}`);
    await expect.poll(shownCard).toBe(2);
    // El foco se queda en la flecha: se puede seguir pulsando.
    await expect(next).toBeFocused();

    await previous.focus();
    await page.keyboard.press('Enter');
    await expect(counter).toHaveText(`02 / ${total}`);
    await page.keyboard.press('Space');
    await expect(counter).toHaveText(`01 / ${total}`);
    await expect.poll(shownCard).toBe(0);
  });

  test('the counter is one polite status region, announced once per story', async ({ page }) => {
    const counters = page.getByRole('status');
    await expect(counters).toHaveCount(1);
    const counter = counters.first();
    // Solo el contador, entero («01 / 10»): ni las flechas dentro ni un aviso que interrumpa.
    await expect(counter).toHaveText(`01 / ${total}`);
    await expect(counter.getByRole('button')).toHaveCount(0);
    const live = await counter.evaluate((el) => ({
      assertive: el.closest('[aria-live="assertive"]') !== null,
      atomic: el.getAttribute('aria-atomic') !== 'false',
    }));
    expect(live).toEqual({ assertive: false, atomic: true });

    // Cada cambio dentro de la región viva se anuncia: cuenta los que hay en un paso de relato,
    // desplazamiento suave incluido, hasta que la lista se queda quieta.
    await counter.evaluate((el) => {
      const w = window as unknown as { __writes: number };
      w.__writes = 0;
      new MutationObserver((records) => {
        w.__writes += records.length;
      }).observe(el, { childList: true, characterData: true, subtree: true });
    });

    await page.getByRole('button', { name: ui.carousel.next }).focus();
    await page.keyboard.press('Enter');
    await expect(counter).toHaveText(`02 / ${total}`);
    await page
      .locator('main ol')
      .first()
      .evaluate(async (list) => {
        let last = list.scrollLeft;
        let still = 0;
        const start = performance.now();
        while (still < 15 && performance.now() - start < 3000) {
          await new Promise((resolve) => requestAnimationFrame(resolve));
          still = list.scrollLeft === last ? still + 1 : 0;
          last = list.scrollLeft;
        }
      });
    expect(await page.evaluate(() => (window as unknown as { __writes: number }).__writes)).toBe(1);
  });
});

// Lo que se mueve en la página: elementos (y sus ::before y ::after) con transición o animación de
// duración distinta de 0, elementos con desplazamiento suave y animaciones en curso (CSS o Web
// Animations, también las lanzadas desde un script).
async function motion(page: Page) {
  return page.evaluate(() => {
    const seconds = (value: string) =>
      value
        .split(',')
        .map((part) => part.trim())
        .filter(Boolean)
        .map((part) => (part.endsWith('ms') ? parseFloat(part) / 1000 : parseFloat(part)));
    const timed: string[] = [];
    const smooth: string[] = [];
    for (const el of document.querySelectorAll('*')) {
      const name = `${el.tagName.toLowerCase()}.${String(el.getAttribute('class') ?? '').slice(0, 60)}`;
      for (const pseudo of [null, '::before', '::after']) {
        const style = getComputedStyle(el, pseudo);
        const durations = [
          ...seconds(style.transitionDuration),
          ...seconds(style.animationDuration),
        ].filter((value) => value !== 0);
        if (durations.length) timed.push(`${name}${pseudo ?? ''}: ${durations.join(', ')}s`);
      }
      if (getComputedStyle(el).scrollBehavior === 'smooth') smooth.push(name);
    }
    return { timed, smooth, running: document.getAnimations().length };
  });
}

test.describe('reduced motion', () => {
  const [book] = books;

  test('with reduced motion nothing animates or scrolls smoothly', async ({ page }) => {
    for (const path of ['/', `/${book.slug}/`]) {
      await test.step(path, async () => {
        // Sin la preferencia la página sí se mueve: así la prueba no pasa por estar vacía.
        await page.emulateMedia({ reducedMotion: 'no-preference' });
        await page.goto(path);
        await page.waitForLoadState('load');
        const allowed = await motion(page);
        expect(
          allowed.smooth.some((name) => name.startsWith('html.')),
          'desplazamiento suave en <html> sin la preferencia',
        ).toBe(true);
        expect(allowed.timed.length, 'transiciones sin la preferencia').toBeGreaterThan(0);

        await page.emulateMedia({ reducedMotion: 'reduce' });
        await page.reload();
        await page.waitForLoadState('load');
        expect(await motion(page)).toEqual({ timed: [], smooth: [], running: 0 });

        // Al bajar, la cabecera cambia de fondo (data-scrolled) sin transición.
        await page.evaluate(() => window.scrollTo(0, 600));
        await expect(page.locator('header[data-scrolled]')).toBeAttached();
        expect(await motion(page)).toEqual({ timed: [], smooth: [], running: 0 });
      });
    }
  });

  test('the carousel arrows jump to the next story without animation', async ({ page }, {
    project,
  }) => {
    test.skip(project.name !== 'mobile', 'El carrusel solo existe por debajo de 42rem');
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto(`/${book.slug}/`);
    const next = page.getByRole('button', { name: ui.carousel.next });
    await expect(next).toBeVisible();
    const button = await next.elementHandle();

    // La pulsación y la lectura van en el mismo turno: con animación, la lista seguiría en 0.
    const moved = await page
      .locator('main ol')
      .first()
      .evaluate((list, arrow) => {
        const [first, second] = [...list.children] as HTMLElement[];
        const step = second.offsetLeft - first.offsetLeft;
        const before = list.scrollLeft;
        (arrow as HTMLButtonElement).click();
        return { before, after: list.scrollLeft, step };
      }, button);
    expect(moved.before).toBe(0);
    expect(moved.step).toBeGreaterThan(0);
    // Un paso de tarjeta exacto (1 px de margen por los subpíxeles).
    expect(Math.abs(moved.after - moved.step)).toBeLessThanOrEqual(1);
    await expect(page.getByRole('status')).toHaveText(
      `02 / ${String(book.stories).padStart(2, '0')}`,
    );
  });
});
