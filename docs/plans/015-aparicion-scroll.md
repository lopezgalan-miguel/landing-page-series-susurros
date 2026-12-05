# Plan 015 · Aparición al hacer scroll

> **Para agentes:** sub-skill obligatoria: superpowers:subagent-driven-development (recomendada) o
> superpowers:executing-plans, tarea a tarea. Los pasos llevan casillas (`- [ ]`).

**Objetivo:** al bajar por la portada, un libro o el autor, cada bloque aparece con un fundido y
sube a su sitio al entrar en pantalla.

**Arquitectura:** una utilidad de Tailwind, `reveal`, en `global.css`: animación `reveal` ligada a
la vista (`animation-timeline: view()`), dentro de `prefers-reduced-motion: no-preference` y de
`@supports (animation-timeline: view())`. Se añade a la raíz de cada bloque. Sin JavaScript.

**Tecnología:** Astro 7, Tailwind 4 (`@utility`), Playwright.

**Especificación:** `docs/specs/015-aparicion-scroll.md`.

## Restricciones globales

- Ningún script nuevo: el JavaScript propio no cambia.
- Con movimiento reducido o sin soporte, nada se anima ni queda oculto.
- Valores: de `opacity: 0` y `translate: 0 1.25rem` a su estado normal; `animation-range: entry 0% entry 10rem`; `linear both`.
- Pruebas mínimas (ADR-018): una e2e nueva; la de movimiento reducido del PR-08 sigue en verde.
- Commits con el formato `PR-15: …`.

## Lo que hay que vigilar en la revisión

- axe y Lighthouse leen la página sin hacer scroll: un bloque que asoma por abajo está a media
  opacidad y su contraste puede salir como violación seria. Si `pnpm test:e2e` o
  `pnpm lighthouse` fallan por `color-contrast` en un bloque `reveal`, `expectNoSeriousViolations`
  emula `reducedMotion: 'reduce'` antes de pasar axe (comentado: lo que mide es el contraste del
  diseño, no un fotograma de la animación); para Lighthouse, se avisa y se decide con Miguel.
- El LCP no puede empeorar: el hero y la premisa del libro no llevan `reveal`.
- En móvil los relatos están en un carrusel horizontal: `reveal` solo desde 42rem (`mobile:reveal`).
- El enlace estirado de la tarjeta (PR-13) sigue funcionando: `translate` crea un contexto de
  apilamiento en la raíz de la tarjeta, pero el enlace y las acciones están dentro.
- Los anclajes a un relato (`/susurros-de-terror/#la-foto`): el relato al que se salta queda ya
  en pantalla y se ve entero.

---

### Tarea 1: La utilidad `reveal` y los bloques que la llevan

**Ficheros:**
- Modificar: `docs/architecture/frontend.md` (comportamiento: nuevo punto «Aparición al hacer
  scroll», con qué bloques la llevan y cuáles no), `docs/architecture/web.md` (en movimiento
  reducido, que la aparición tampoco se anima)
- Modificar: `src/styles/global.css` (`@keyframes reveal` y `@utility reveal`)
- Modificar: `src/components/MediaBlock.astro`, sus composiciones (`book.root` y `closing.root` + `reveal`; `story.root` + `mobile:reveal`)
- Modificar: `src/components/BookDetails.astro` y `src/components/Faq.astro` (su `<section>` +
  `reveal`)
- Modificar: `src/pages/index.astro` (contenedor del bloque del autor + `reveal`),
  `src/pages/mic-llorente.astro` (la constante `section` + `reveal`)
- Prueba: `tests/e2e/keyboard.spec.ts`

**Interfaces:**
- Produce: clase de utilidad `reveal` (y su variante `mobile:reveal`).

- [ ] **Paso 1: documentación** en `frontend.md` y `web.md`, como arriba.

- [ ] **Paso 2: prueba que falla**, en `keyboard.spec.ts`, junto a la de movimiento reducido:

```ts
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
  const desktop = (page.viewportSize()?.width ?? 0) >= 672; // 42rem
  const story = page.locator('ol li h2').first();
  expect(await viewTimeline(story)).toBe(desktop ? 'view()' : '');
  expect(await viewTimeline(page.getByRole('heading', { level: 2, name: ui.bookDetails.heading }))).toContain('view');
});
```

  `Locator` y `ui` importados de Playwright y de `support.ts`. Si el selector `ol li h2` no
  coincide con el marcado de los relatos, se usa el titular del primer relato por su nombre.

- [ ] **Paso 3: comprobar que falla.** `pnpm build && pnpm exec playwright test tests/e2e/keyboard.spec.ts -g "appear on scroll"`.
  Esperado: FALLA en la tarjeta (`''` en vez de `view()`).

- [ ] **Paso 4: implementar.** En `global.css`, fuera de `@theme`:

```css
@keyframes reveal {
  from {
    opacity: 0;
    translate: 0 1.25rem;
  }
}

/* Aparición al hacer scroll (spec 015): solo con movimiento y donde hay líneas de tiempo de vista. */
@utility reveal {
  @media (prefers-reduced-motion: no-preference) {
    @supports (animation-timeline: view()) {
      animation: reveal linear both;
      animation-timeline: view();
      animation-range: entry 0% entry 10rem;
    }
  }
}
```

  `animation-timeline` va después del atajo `animation`, que lo reinicia. Después, la clase en los
  bloques de la lista de ficheros.

- [ ] **Paso 5: comprobar.** `pnpm exec playwright test tests/e2e/keyboard.spec.ts tests/e2e/series.spec.ts tests/e2e/book.spec.ts`:
  en verde a 390 y 1440 px, también la de movimiento reducido.

- [ ] **Paso 6: commit.** `PR-15: Los bloques aparecen al hacer scroll, solo con CSS`.

### Tarea 2: Cierre

- [ ] **Paso 1:** `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build`, `pnpm test:e2e` y
  `pnpm lighthouse`: todo en verde (si axe o Lighthouse se quejan de contraste, ver «Lo que hay que
  vigilar»).
- [ ] **Paso 2: QA en Chrome** con `pnpm dev`, a 1440 y 390 px: la aparición al bajar por la
  portada, un libro y el autor; la primera pantalla, quieta; con movimiento reducido emulado, nada
  se mueve; el carrusel de móvil, sin animación.
- [ ] **Paso 3:** el Estado del `README` lo recoge. Commit
  `PR-15: Cierre: verificación completa y Estado del README`.
