# Plan 014 · Sin fecha de última actualización

> **Para agentes:** sub-skill obligatoria: superpowers:subagent-driven-development (recomendada) o
> superpowers:executing-plans, tarea a tarea. Los pasos llevan casillas (`- [ ]`).

**Objetivo:** ninguna página muestra «Última actualización …», y desaparece todo lo que solo
servía para pintarla.

**Arquitectura:** se borran el componente `UpdatedDate`, sus cinco usos, la clave `updated` de
`ui.json` y los campos `updated` del contenido y de sus esquemas (estrictos: un `updated` olvidado
rompe la compilación).

**Tecnología:** Astro 7, Zod (esquemas de `src/lib/*-schema.ts`), Vitest, Playwright.

**Especificación:** `docs/specs/014-sin-fecha.md` y ADR-019 (ya en `decisions.md`).

## Restricciones globales

- Documentación primero: `docs/architecture/` deja de pedir la fecha antes de tocar el código.
- No se reescriben `docs/specs/006-seo-ia.md` ni `docs/plans/006-*`: el ADR-019 los sustituye.
- Nada sustituye a la fecha: ni `dateModified` en el JSON-LD ni `lastmod` en el sitemap.
- Pruebas mínimas (ADR-018): una e2e nueva; se borran las de la fecha.
- Commits con el formato `PR-14: …`.

## Lo que hay que vigilar en la revisión

- El autor y las legales colocaban la fecha bajo el `h1`: al quitarla no debe quedar un hueco o
  un margen huérfano (QA a 390 y 1440 px).
- La portada la ponía al final del bloque del autor: el bloque sigue cerrando bien sin ella.
- `ui-schema.ts` es estricto: la clave `updated` sale a la vez de `ui.json` y del esquema.
- Ningún `import` ni comentario apunta ya a `UpdatedDate` (`grep -rn UpdatedDate src tests docs/architecture`
  vacío).

---

### Tarea 1: Quitar la fecha

**Ficheros:**
- Modificar: `docs/architecture/web.md` (línea de «Contenido de cada página» sobre la fecha),
  `docs/architecture/frontend.md` (lista de componentes, filas de `UpdatedDate` y `LegalPage`,
  «Título y descripción» de la portada, «Página del autor», «Páginas legales»),
  `docs/architecture/content-model.md` (campo `updated` de `books`, `series`, `series.author` y
  `legal`; fila `updated` de `ui.json`)
- Borrar: `src/components/UpdatedDate.astro`
- Modificar: `src/pages/index.astro`, `src/pages/[book].astro`, `src/pages/mic-llorente.astro`,
  `src/components/LegalPage.astro`
- Modificar: `src/lib/book-schema.ts`, `src/lib/series-schema.ts` (portada y autor),
  `src/lib/legal-schema.ts`, `src/lib/ui-schema.ts`, `src/content/ui.json`
- Modificar: `src/content/books/*.yaml`, `src/content/series/serie.yaml` (dos), `src/content/legal/*.md`
- Prueba: `tests/e2e/site.spec.ts`; borrar lo de la fecha en `tests/e2e/seo.spec.ts`
  (`describe('last update date')` y sus ayudas, líneas ~571-760), `tests/e2e/legal.spec.ts`
  (prueba de la fecha y `legalUpdated`/`longDate`) y `tests/unit/content.test.ts` (bucle de
  `updated` y las comprobaciones de `updated` en «rejects … without an update date», que pasa a
  llamarse «rejects a book or a series entry without seo»)

- [ ] **Paso 1: documentación.** Quitar la fecha de los tres documentos de arquitectura y citar el
  ADR-019 en `web.md`, en el lugar de la línea borrada.

- [ ] **Paso 2: prueba que falla**, en `site.spec.ts`:

```ts
test.describe('last update date', () => {
  test('no page shows a last update date (ADR-019) @no-js', async ({ page }) => {
    for (const path of sitePages) {
      await page.goto(path);
      await expect(page.getByText('Última actualización'), path).toHaveCount(0);
    }
  });
});
```

  Con `sitePages` de `support.ts`. El texto va literal: la clave de `ui.json` desaparece.

- [ ] **Paso 3: comprobar que falla.** `pnpm build && pnpm exec playwright test tests/e2e/site.spec.ts -g "last update"`.
  Esperado: FALLA en `/`.

- [ ] **Paso 4: implementar.** Borrar `UpdatedDate.astro` y sus usos (con los comentarios que lo
  citan), la clave `updated` de `ui.json` y `ui-schema.ts`, y `updated` de los cuatro esquemas y de
  las seis entradas. Borrar las pruebas de la fecha listadas arriba.

- [ ] **Paso 5: comprobar.** `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build`,
  `pnpm exec playwright test tests/e2e/site.spec.ts tests/e2e/seo.spec.ts tests/e2e/legal.spec.ts`:
  en verde. `grep -rn 'UpdatedDate\|Última actualización' src tests docs/architecture`: vacío salvo
  la prueba nueva y el ADR-019.

- [ ] **Paso 6: commit.** `PR-14: Fuera la fecha de última actualización de todas las páginas (ADR-019)`.

### Tarea 2: Cierre

- [ ] **Paso 1:** `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build`, `pnpm test:e2e` y
  `pnpm lighthouse`: todo en verde.
- [ ] **Paso 2: QA en Chrome** con `pnpm dev`, a 1440 y 390 px: portada, un libro, autor, aviso
  legal y privacidad sin la línea y sin huecos donde estaba.
- [ ] **Paso 3:** el Estado del `README` lo recoge. Commit
  `PR-14: Cierre: verificación completa y Estado del README`.
