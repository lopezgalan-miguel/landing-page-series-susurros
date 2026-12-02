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
