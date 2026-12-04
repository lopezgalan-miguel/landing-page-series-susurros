# Plan 013 · Tarjeta de libro pulsable

> **Para agentes:** sub-skill obligatoria: superpowers:subagent-driven-development (recomendada) o
> superpowers:executing-plans, tarea a tarea. Los pasos llevan casillas (`- [ ]`).

**Objetivo:** pulsar en cualquier parte de una tarjeta de libro de la portada lleva a la página del
libro; «Ver en Amazon» y «Leer un fragmento» siguen yendo a su destino.

**Arquitectura:** enlace estirado solo con HTML y CSS. `MediaBlock` recibe `href` (solo `book`) y
envuelve el título en un `<a>` cuyo `::after` cubre la tarjeta; los hijos del slot de acciones
quedan por encima con `relative` y un `z-index` mayor. Reborde rojo con `hover:` y con `has-[…]`
sobre el foco del enlace.

**Tecnología:** Astro 7, Tailwind 4, Playwright.

**Especificación:** `docs/specs/013-tarjeta-libro.md` (y `frontend.md`, «Tarjeta de libro», ya
actualizado).

## Restricciones globales

- Ningún texto ni ruta de imagen fuera de `src/content/`: el enlace usa el título del libro, sin
  texto nuevo en `ui.json`.
- Sin JavaScript: todo funciona con la página sin scripts (prueba `@no-js`).
- Transiciones solo con `motion-safe:` (PR-08).
- Rojo del reborde: `#a83947`. Reborde de reposo, el actual `#cea29c38`.
- Pruebas mínimas (ADR-018): una e2e; color y cursor se revisan en QA.
- Commits con el formato `PR-13: …`.

## Lo que hay que vigilar en la revisión

- Los huecos entre las acciones (no solo los botones) deben llevar a la página del libro: por eso
  la capa va en cada hijo del slot (`[&>*]:relative [&>*]:z-2`) y no en el contenedor.
- A 390 px el botón de Amazon ocupa la fila entera: sigue por encima del enlace estirado (la
  prueba corre en los dos anchos).
- axe: el enlace dentro del `h3` no puede duplicar nombres ni dejar enlaces vacíos
  (`expectSoundPage` ya pasa axe en la portada).
- El recorrido con teclado de `keyboard.spec.ts` sigue en verde: aparece un enlace más por tarjeta
  y debe pintar su contorno de foco.
- Las demás variantes de `MediaBlock` (`hero`, `premise`, `story`, `closing`) no cambian de HTML.

---

### Tarea 1: Enlace estirado en la tarjeta

**Ficheros:**
- Modificar: `src/components/MediaBlock.astro` (Props, composición `book`, titular)
- Modificar: `src/pages/index.astro` (pasar `href` a cada tarjeta)
- Prueba: `tests/e2e/series.spec.ts`

**Interfaces:**
- Produce: prop opcional `href?: string` en `MediaBlock`; con ella, el titular pinta
  `<Heading><a href={href} data-card-link>…título…</a></Heading>`.

- [ ] **Paso 1: prueba que falla**, en el `describe` de `series.spec.ts`:

```ts
test('each book card leads to its book page, except Amazon and the excerpt @no-js', async ({
  page,
}) => {
  for (const book of books) {
    await page.goto('/');
    const titleLink = page
      .getByRole('heading', { level: 3, name: book.title })
      .getByRole('link', { name: book.title });
    await expect(titleLink).toHaveAttribute('href', `/${book.slug}/`);

    // Lo que hay en el centro de Amazon y del fragmento es ese enlace, no el del título.
    for (const action of [
      page.getByRole('link', { name: `${ui.amazon.label} ${book.title}` }),
      page.locator(`a[data-analytics-event="excerpt_click"][data-analytics-book="${book.slug}"]`),
    ]) {
      await action.scrollIntoViewIfNeeded();
      expect(
        await action.evaluate((el) => {
          const r = el.getBoundingClientRect();
          return document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)?.closest('a') === el;
        }),
      ).toBe(true);
    }

    // Pulsar en el centro de la cubierta lleva al libro. Con el ratón: el enlace estirado tapa la
    // imagen y click() sobre ella no se daría por bueno.
    const cover = page.getByRole('img', { name: `Portada de ${book.title}` });
    await cover.scrollIntoViewIfNeeded();
    const box = await cover.boundingBox();
    await page.mouse.click(box!.x + box!.width / 2, box!.y + box!.height / 2);
    await expect(page).toHaveURL(`/${book.slug}/`);
  }
});
```

- [ ] **Paso 2: comprobar que falla.** `pnpm build && pnpm exec playwright test tests/e2e/series.spec.ts -g "each book card"`.
  Esperado: FALLA al no encontrar el enlace dentro del `h3`.

- [ ] **Paso 3: implementar.**
  - `MediaBlock.astro`: `href?: string` en `Props` con su comentario («Solo la usa book: el título
    enlaza ahí y su ::after cubre la tarjeta»). Si llega `href`, el `RichText` del titular va
    dentro de `<a href={href} data-card-link class="after:absolute after:inset-0 after:z-1 after:content-['']">`.
  - Composición `book`: `root` añade `relative`, `hover:border-[#a83947]`,
    `has-[[data-card-link]:focus-visible]:border-[#a83947]` y
    `motion-safe:transition-[border-color] motion-safe:duration-[.25s]`; `actions` añade
    `[&>*]:relative [&>*]:z-2`. Actualizar el comentario de la composición.
  - `index.astro`: cada `MediaBlock` de libro recibe `href={`/${book.id}/`}`.

- [ ] **Paso 4: comprobar que pasa.** El mismo comando del paso 2. Esperado: PASA a 390 y 1440 px.
  Después, `pnpm exec playwright test tests/e2e/series.spec.ts tests/e2e/keyboard.spec.ts`: en verde.

- [ ] **Paso 5: commit.**

```bash
git add src/components/MediaBlock.astro src/pages/index.astro tests/e2e/series.spec.ts
git commit -m "PR-13: Toda la tarjeta de libro lleva a su página; Amazon y el fragmento, por encima"
```

### Tarea 2: Cierre

- [ ] **Paso 1:** `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build`, `pnpm test:e2e` y
  `pnpm lighthouse`: todo en verde.
- [ ] **Paso 2: QA en Chrome** con `pnpm dev`, a 1440 y 390 px: cursor de mano y reborde
  `#a83947` al pasar por la tarjeta, reborde rojo con el foco de teclado en el título, Amazon y
  fragmento abren su pestaña, «Ver los relatos» y los huecos entre acciones llevan al libro.
- [ ] **Paso 3:** el Estado del `README` menciona la tarjeta pulsable. Commit
  `PR-13: Cierre: verificación completa y Estado del README`.
