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

// Espera a que la lista deje de desplazarse (15 fotogramas seguidos sin moverse, 3 s como mucho):
// la flecha del extremo se desactiva al sincronizar, cuando el desplazamiento ya ha llegado.
async function settle(page: Page) {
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
}

// Dónde está el foco respecto al carrusel y cómo se pinta: 'previous', 'next', 'list' o 'body'.
async function carouselFocus(page: Page) {
  return page.evaluate(
    ({ previous, next }) => {
      const active = document.activeElement;
      const list = document.querySelector('main ol');
      const pager = document.querySelector('[data-story-pager]');
      const arrow = (label: string) =>
        pager?.querySelector(`button[aria-label="${CSS.escape(label)}"]`) ?? null;
      const target =
        !active || active === document.body || active === document.documentElement
          ? 'body'
          : active === arrow(previous)
            ? 'previous'
            : active === arrow(next)
              ? 'next'
              : active === list
                ? 'list'
                : `${active.tagName.toLowerCase()} ${active.getAttribute('aria-label') ?? ''}`.trim();
      if (!(active instanceof HTMLElement) || target === 'body') {
        return { target, disabled: null, outlineVisible: false, inView: false };
      }
      const style = getComputedStyle(active);
      // A la vista: un trozo dentro de la ventana y, en su centro, el propio elemento (no la
      // cabecera fija ni otra capa encima).
      const rect = active.getBoundingClientRect();
      const left = Math.max(0, rect.left);
      const right = Math.min(window.innerWidth, rect.right);
      const top = Math.max(0, rect.top);
      const bottom = Math.min(window.innerHeight, rect.bottom);
      const hit =
        right > left && bottom > top
          ? document.elementFromPoint((left + right) / 2, (top + bottom) / 2)
          : null;
      return {
        target,
        disabled: active.matches(':disabled') || active.getAttribute('aria-disabled') === 'true',
        outlineVisible:
          style.outlineStyle !== 'none' &&
          (parseFloat(style.outlineWidth) || 0) > 0 &&
          !/(^transparent$)|[,/]\s*0(\.0*)?\s*\)$/.test(style.outlineColor.trim()),
        inView:
          active.checkVisibility({ visibilityProperty: true, opacityProperty: true }) &&
          !!hit &&
          active.contains(hit),
      };
    },
    { previous: ui.carousel.previous, next: ui.carousel.next },
  );
}

const twoDigits = (value: number) => String(value).padStart(2, '0');

test.describe('story carousel extremes with the keyboard', () => {
  test.beforeEach(() => {
    test.skip(test.info().project.name !== 'mobile', 'El carrusel solo existe por debajo de 42rem');
  });

  // Al desactivarse la flecha pulsada, el foco pasa a algo del propio carrusel que se ve y sigue
  // funcionando: la flecha contraria o la lista. Nunca al <body> (sin contorno y el lector de
  // pantalla pierde la posición) ni se queda en la flecha desactivada.
  async function expectFocusKept(page: Page, pressed: 'previous' | 'next') {
    await settle(page);
    const focus = await carouselFocus(page);
    expect(['previous', 'next', 'list'], 'el foco sigue en el carrusel').toContain(focus.target);
    expect(focus.target, 'no se queda en la flecha desactivada').not.toBe(pressed);
    expect(focus).toEqual({
      target: focus.target,
      disabled: false,
      outlineVisible: true,
      inView: true,
    });
    return focus.target as 'previous' | 'next' | 'list';
  }

  // Desde donde quedó el foco, el teclado vuelve a mover el carrusel un relato desde el extremo:
  // Intro en la flecha contraria o la flecha del teclado en la lista.
  async function stepAway(page: Page, target: 'previous' | 'next' | 'list', listKey: string) {
    await page.keyboard.press(target === 'list' ? listKey : 'Enter');
  }

  test('reaching the first story with «previous» keeps a visible focus that still works', async ({
    page,
  }) => {
    const [book] = books;
    const total = twoDigits(book.stories);
    await page.goto(`/${book.slug}/`);
    const counter = page.getByRole('status');
    const next = page.getByRole('button', { name: ui.carousel.next });
    const previous = page.getByRole('button', { name: ui.carousel.previous });

    await next.focus();
    await page.keyboard.press('Enter');
    await expect(counter).toHaveText(`02 / ${total}`);
    await page.keyboard.press('Enter');
    await expect(counter).toHaveText(`03 / ${total}`);
    await settle(page);

    // A mitad de la lista la flecha anterior sigue activa y conserva el foco: no vale mover el
    // foco en cada pulsación.
    await previous.focus();
    await page.keyboard.press('Enter');
    await expect(counter).toHaveText(`02 / ${total}`);
    await settle(page);
    expect(await carouselFocus(page)).toEqual({
      target: 'previous',
      disabled: false,
      outlineVisible: true,
      inView: true,
    });

    // En el extremo la flecha anterior se desactiva y el foco no se pierde…
    await page.keyboard.press('Enter');
    await expect(counter).toHaveText(`01 / ${total}`);
    await expect(previous).toBeDisabled();
    const target = await expectFocusKept(page, 'previous');

    // …y desde ahí el teclado sigue moviendo el carrusel: vuelve al 02 y la flecha anterior se
    // reactiva.
    await stepAway(page, target, 'ArrowRight');
    await expect(counter).toHaveText(`02 / ${total}`);
    await expect(previous).toBeEnabled();
  });

  test('reaching the last story with «next» keeps a visible focus, with or without reduced motion', async ({
    page,
  }) => {
    // Los dos libros (totales distintos), Intro con animación y Espacio sin ella: sin animación la
    // flecha se desactiva en cuanto llega el desplazamiento.
    const runs = [
      { book: books[0], reducedMotion: 'no-preference', key: 'Enter' },
      { book: books[1], reducedMotion: 'reduce', key: 'Space' },
    ] as const;
    for (const { book, reducedMotion, key } of runs) {
      await test.step(`${book.slug}, ${reducedMotion}, ${key}`, async () => {
        const total = twoDigits(book.stories);
        await page.emulateMedia({ reducedMotion });
        await page.goto(`/${book.slug}/`);
        const counter = page.getByRole('status');
        const next = page.getByRole('button', { name: ui.carousel.next });
        const list = page.locator('main ol').first();

        // Deslizar con el dedo hasta el final no mueve el foco: el arreglo solo actúa cuando el
        // foco estaba en la flecha que se desactiva (si no, la página saltaría a las flechas).
        const scrollY = await page.evaluate(() => window.scrollY);
        await list.evaluate((el) => {
          el.scrollLeft = el.scrollWidth;
        });
        await expect(counter).toHaveText(`${total} / ${total}`);
        await expect(next).toBeDisabled();
        await settle(page);
        expect((await carouselFocus(page)).target, 'deslizar no roba el foco').toBe('body');
        expect(await page.evaluate(() => window.scrollY)).toBe(scrollY);
        await list.evaluate((el) => {
          el.scrollLeft = 0;
        });
        await expect(counter).toHaveText(`01 / ${total}`);
        await expect(next).toBeEnabled();

        // Con el teclado hasta el último relato.
        await next.focus();
        for (let story = 2; story <= book.stories; story++) {
          await page.keyboard.press(key);
          await expect(counter).toHaveText(`${twoDigits(story)} / ${total}`);
        }
        await expect(next).toBeDisabled();
        const target = await expectFocusKept(page, 'next');

        // Desde ahí el teclado vuelve al penúltimo y la flecha siguiente se reactiva.
        await stepAway(page, target, 'ArrowLeft');
        await expect(counter).toHaveText(`${twoDigits(book.stories - 1)} / ${total}`);
        await expect(next).toBeEnabled();
      });
    }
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
