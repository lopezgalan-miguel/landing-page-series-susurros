# Plan 010 · Páginas de relato

> **Para agentes:** sub-skill obligatoria: superpowers:subagent-driven-development (recomendada) o
> superpowers:executing-plans, tarea a tarea. Los pasos llevan casillas (`- [ ]`).

**Objetivo:** cada uno de los 17 relatos tiene su página, `/relatos/<id>/`, con título, imagen,
sinopsis, fragmento de apertura si lo tiene, vídeo del Short si lo tiene y enlace a su libro con
botón a Amazon. Las tarjetas de relato de la página de libro llevan a ella.

**Arquitectura:** una plantilla, `src/pages/relatos/[story].astro`, con `getStaticPaths` sobre la
colección `stories`. El vídeo es una fachada (`StoryVideo`): la imagen del relato con un enlace al
Short; con JavaScript, al pulsar se cambia por el reproductor de `youtube-nocookie.com`. JSON-LD
con dos generadores puros nuevos en `lib/schema.ts`. El sitemap sale de `lib/site-pages.ts`.

**Tecnología:** Astro 7 (consultar la documentación de la versión instalada: `render()` de
`astro:content`, `getStaticPaths`), Tailwind 4, Vitest, Playwright.

**Especificación:** `docs/specs/010-relatos.md`.

## Decisiones de hoy, que mandan sobre la especificación

1. **La página se genera aunque no haya fragmento.** El cuerpo del Markdown sigue siendo opcional:
   si falta, la página no lo pinta. Salen ya las 17 páginas y todas las tarjetas enlazan a la suya.
   Sustituye el criterio «Un relato no tiene fragmento → su página no se genera y su tarjeta no
   enlaza a ella» y el «Requisito» de la especificación.
2. **Identificadores de Short** (campo `short`), del canal de YouTube `@MicLlorenteEscritor`:

   | Relato | `short` |
   | --- | --- |
   | `la-foto` | `cACK2tbX4Bc` |
   | `el-restaurante` | `pfaHLOJvKlM` |
   | `la-habitacion-301` | `8bq4HzXDXGg` |
   | `el-tren` | `XnFx4Dx5ryE` |
   | `hasta-que-la-muerte-nos-reclame` | `n7o3pTF8kVE` |
   | `la-companera-de-piso` | `_rs5xxF-zYM` |
   | `el-amor` | `ogVf7pF3Uog` |
   | `el-cafe` | `Gx04FtwnJcA` |
   | `la-hora-de-comer` | `GT81Vt5PJes` |
   | `el-manuscrito-perfecto` | `vc5Wpa3bMPI` |
   | `carne-para-el-diablo` | `XOtcF8jUUVU` |
   | `el-precio-del-exito` | `icLlqsZDFIk` |
   | `el-peso-de-la-culpa` | `-Tk2PzQqxPA` |
   | `la-ultima-pasajera` | `YCZmdavnYrI` |
   | `la-mujer` | `piB0B9pj_IY` |

   «El viaje» y «La hermana» no tienen Short: sus páginas salen sin vídeo.
3. **«El viaje».** El Short `piB0B9pj_IY` (el de la recepcionista, de *Lamentos de terror*) es el
   de «La mujer», no el suyo, y se queda sin vídeo. No se cambian su sinopsis, su imagen ni su
   texto alternativo.

## Restricciones globales

- Documentación primero (tarea 1): la especificación y `docs/architecture/` antes que el código.
- Pruebas mínimas (ADR-018): dos o tres pruebas por tarea como mucho, solo comportamiento visible y
  reglas críticas. Primero la prueba, que tiene que fallar.
- Estilo del repositorio: arrow functions y sin punto y coma (Prettier, `semi: false`). Código,
  archivos de prueba y títulos de `describe` y `test` en inglés; textos y commits en castellano.
- Ningún texto ni ruta de imagen fuera de `src/content/`: los textos nuevos de interfaz van a
  `ui.json` (clave `story`) y a su esquema estricto (`ui-schema.ts`).
- Todo el contenido en el HTML de la compilación. El vídeo es una mejora: sin JavaScript queda la
  imagen con el enlace al Short.
- Antes de pulsar el vídeo no sale ninguna petición a otro dominio: la imagen de la fachada es la
  del relato (`astro:assets`), nunca una miniatura de YouTube.
- `MediaBlock` sigue con cinco variantes (ADR-005). Si la cabecera del relato necesitara otro HTML,
  sería otro componente, no una sexta variante.
- El JavaScript propio sigue por debajo de 10 KB comprimidos.
- No se toca `CLAUDE.md`. No se hace merge: solo el PR a `develop`.
- **Puerto 4321.** Miguel tiene un `astro dev` suyo en ese puerto y las e2e lo necesitan
  (`pnpm preview --port 4321`, sin reutilizar servidor). No se mata ni se toca: si el puerto sigue
  ocupado, se espera y se reintenta, o se deja dicho que las e2e quedan sin ejecutar.
- Commits con el formato `PR-10: …`.

## Lo que hay que vigilar en la revisión

- **Título y descripción.** Las 17 sinopsis pasan de 155 caracteres: cada relato lleva `seo`
  (título de 60 como máximo y descripción de 155), sin repetir el de ninguna otra página. Son
  provisionales, escritos por un agente a partir de la sinopsis, y los revisa Miguel. La
  descripción de «El viaje» sale de su sinopsis tal cual está.
- **Primera pantalla.** En la página de relato la imagen es el LCP: `loading="eager"`, con
  prioridad y sin `reveal`. En la lista del libro sigue como está (`lazy`, `mobile:reveal`).
- **Enlace estirado en el carrusel.** En móvil la tarjeta entera es un enlace: el carrusel se sigue
  deslizando con el dedo y con el teclado, y la lista conserva su parada de tabulación.
- **Ancla.** `/susurros-de-terror/#la-foto` sigue llevando a la tarjeta, sin que la cabecera la tape.
- **Short vertical.** El reproductor es 9:16: no se desborda a 390 px ni ocupa toda la pantalla a
  1440 px. No hay diseño en el mockup: se compone con los tokens y las medidas vecinas.
- **Privacidad.** Al reproducir se carga el reproductor de YouTube: lo dice la página de privacidad
  (texto provisional, lo revisa Miguel), que sigue diciendo que el sitio no usa cookies propias.
- **JSON-LD.** `VideoObject` sin `uploadDate`: el dato no está en la colección y no se inventa.
- **Fragmento.** Hoy ningún relato tiene cuerpo: ninguna prueba cubre el fragmento pintado (ADR-018,
  ninguna prueba compila el proyecto). Se revisa en QA cuando llegue el primero.

---

### Task 1: Documentación de las páginas de relato

**Ficheros:**
- Modificar: `docs/specs/010-relatos.md` (criterios y requisito, según las decisiones de hoy)
- Modificar: `docs/plan.md` (requisito del PR-10)
- Modificar: `docs/architecture/content-model.md`, `web.md`, `frontend.md`, `overview.md` y
  `decisions.md`

- [ ] **Paso 1: especificación.** El criterio del relato sin fragmento pasa a «Un relato | no tiene
  fragmento | su página se genera sin él y su tarjeta enlaza a ella». El primer criterio dice
  «fragmento de apertura y vídeo, si los tiene». «Requisito» pasa a ser la tabla de Shorts de este
  plan y la nota sobre el Short de la recepcionista.
- [ ] **Paso 2: `content-model.md`.** `stories`: `short` (11 caracteres de `A-Z`, `a-z`, `0-9`, `-`
  y `_`), cuerpo opcional que no condiciona la página y `seo` obligatorio desde el PR-10.
  `books.attribution`: posición `story`. `ui.json`: clave `story`.
- [ ] **Paso 3: `web.md`.** La URL de relato deja de ser «v1» pendiente; sitemap con las 17; fila de
  JSON-LD (`ShortStory` con `isPartOf` al libro, `VideoObject` si hay Short); migas de tres niveles;
  vídeo y dominios ajenos; Lighthouse mide también `/relatos/la-foto/`; tabla de pruebas.
- [ ] **Paso 4: `frontend.md`.** Sección «Página de relato», componente `StoryVideo`, `MediaBlock`
  (`story` admite `h1`, prioridad y `href`), posición `story` de `AmazonButton`, comportamiento del
  vídeo y `lib/video.ts`. `overview.md`: el vídeo entre las mejoras con JavaScript.
- [ ] **Paso 5: `decisions.md`.** ADR-020: página de relato sin fragmento y vídeo con fachada.
- [ ] **Paso 6: commit.** `PR-10: Documentación de las páginas de relato`.

### Task 2: Shorts y SEO de los 17 relatos

**Ficheros:**
- Modificar: `src/lib/story-schema.ts` (`short` con formato; `seo` obligatorio)
- Modificar: `src/content/stories/*.md` (15 con `short`; los 17 con `seo`)
- Prueba: `tests/unit/content.test.ts`

- [ ] **Paso 1: pruebas que fallan.** (a) El contenido real: 15 relatos con `short`, «El viaje» y
  «La hermana» sin él; la prueba de títulos y descripciones sin repetir incluye las 17 páginas de
  relato. (b) El esquema rechaza un `short` que no es un identificador (una URL entera) y un relato
  sin `seo`.
- [ ] **Paso 2: implementar** esquema y contenido. No se toca la sinopsis de ningún relato.
- [ ] **Paso 3: comprobar.** `pnpm test`, `pnpm typecheck`, `pnpm lint`.
- [ ] **Paso 4: commit.** `PR-10: Shorts y SEO de los 17 relatos`.

### Task 3: La página de relato

**Ficheros:**
- Crear: `src/pages/relatos/[story].astro`
- Modificar: `src/components/MediaBlock.astro` y `src/lib/media-block.ts` (`story` con `h1` y
  prioridad), `src/components/AmazonButton.astro`, `src/lib/links.ts`, `src/lib/book-schema.ts` y
  `src/lib/content-validation.ts` (posición `story`), `src/content/ui.json` y `src/lib/ui-schema.ts`
- Prueba: `tests/e2e/story.spec.ts`; `tests/e2e/support.ts` (`sitePages` con `/relatos/la-foto/`)

- [ ] **Paso 1: pruebas que fallan**, en `story.spec.ts`: (a) `/relatos/la-foto/` responde 200, con
  `h1` «La foto», imagen con `alt`, sinopsis, enlace a `/susurros-de-terror/` y botón a Amazon,
  `expectSoundPage` y sin peticiones a otros dominios (`@no-js`). (b) Las 17 rutas, leídas de
  `src/content/stories/`, responden 200 con el `h1` de su título.
- [ ] **Paso 2: implementar.** Orden: cabecera del relato (`MediaBlock` `story` con `h1`),
  fragmento (solo si hay cuerpo, con `render()`), hueco del vídeo (tarea 4) y enlace al libro con
  `AmazonButton` (`position="story"`). `title` y descripción, de `seo`.
- [ ] **Paso 3: comprobar.** `pnpm build && pnpm exec playwright test tests/e2e/story.spec.ts`.
- [ ] **Paso 4: commit.** `PR-10: Página de relato para los 17, con enlace al libro y a Amazon`.

### Task 4: Vídeo del Short con fachada

**Ficheros:**
- Crear: `src/components/StoryVideo.astro`, `src/lib/video.ts`
- Modificar: `src/pages/relatos/[story].astro`, `src/content/ui.json`, `src/lib/ui-schema.ts`,
  `src/content/legal/privacidad.md`
- Prueba: `tests/e2e/story.spec.ts`

- [ ] **Paso 1: pruebas que fallan.** (a) En `/relatos/la-foto/`, sin pulsar, no hay `iframe` ni
  peticiones a otros dominios; hay una imagen con un enlace al Short (`@no-js`). Al pulsar, con las
  peticiones a YouTube interceptadas, aparece el `iframe` de `youtube-nocookie.com` con su
  identificador. (b) `/relatos/el-viaje/` no tiene vídeo.
- [ ] **Paso 2: implementar.** `lib/video.ts`: URL del Short y del reproductor a partir del
  identificador. `StoryVideo`: figura 9:16 con la imagen del relato y el enlace (pestaña nueva,
  `rel="noopener"`, 44 px, nombre accesible de `ui.json`); el script cambia la fachada por el
  `iframe` con `title`. Privacidad: un párrafo sobre el reproductor de YouTube.
- [ ] **Paso 3: comprobar.** `story.spec.ts`, `analytics.spec.ts` (10 KB) y `legal.spec.ts`.
- [ ] **Paso 4: commit.** `PR-10: Vídeo del Short que no carga nada de YouTube hasta pulsarlo`.

### Task 5: Las tarjetas de relato llevan a su página

**Ficheros:**
- Modificar: `src/components/MediaBlock.astro` (`href` también en `story`), `src/pages/[book].astro`
- Prueba: `tests/e2e/book.spec.ts`

- [ ] **Paso 1: prueba que falla.** En `/susurros-de-terror/`, pulsar la tarjeta de «La foto» lleva
  a `/relatos/la-foto/` (`@no-js`); `/susurros-de-terror/#la-foto` deja la tarjeta en pantalla.
- [ ] **Paso 2: implementar** el enlace estirado, como en la tarjeta de libro (spec 013).
- [ ] **Paso 3: comprobar.** `book.spec.ts` y `keyboard.spec.ts`.
- [ ] **Paso 4: commit.** `PR-10: Las tarjetas de relato llevan a su página`.

### Task 6: JSON-LD de relato

**Ficheros:**
- Modificar: `src/lib/schema.ts` (`shortStory` y `videoObject`), `src/pages/relatos/[story].astro`
- Prueba: `tests/unit/schema.test.ts`, `tests/e2e/seo.spec.ts`

- [ ] **Paso 1: pruebas que fallan.** Unidad: `shortStory` con vídeo (enlazado a su libro, URL
  absolutas, texto sin marcas) y sin vídeo (ninguna clave vacía). e2e: `/relatos/la-foto/` sirve
  `ShortStory`, `VideoObject` y migas de tres niveles; `/relatos/el-viaje/`, sin `VideoObject`.
- [ ] **Paso 2: implementar.**
- [ ] **Paso 3: commit.** `PR-10: JSON-LD de relato: ShortStory y VideoObject`.

### Task 7: Sitemap y presupuestos

**Ficheros:**
- Modificar: `src/lib/site-pages.ts`, `src/pages/sitemap.xml.ts`, `lighthouserc.json`
- Prueba: `tests/e2e/seo.spec.ts` (sitemap), `tests/unit/rules.test.ts` si lee las URL de Lighthouse

- [ ] **Paso 1: prueba que falla.** El sitemap lista las 23 páginas indexables: las seis de antes
  y las 17 de relato. Las auditorías de `seo.spec.ts` recorren el sitemap: pasan a cubrirlas.
- [ ] **Paso 2: implementar.** `indexablePaths` recibe `storyIds`; `lighthouserc.json` mide
  también `/relatos/la-foto/`.
- [ ] **Paso 3: commit.** `PR-10: Las páginas de relato, en el sitemap y en Lighthouse`.

### Task 8: Cierre

- [ ] **Paso 1:** `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build`, `pnpm test:e2e` y
  `pnpm lighthouse`, en verde (las e2e, con el puerto 4321 libre).
- [ ] **Paso 2: QA en Chrome**, a 1440 y 390 px: un relato con vídeo, uno sin vídeo, la tarjeta
  del libro, el ancla y el vídeo al pulsar.
- [ ] **Paso 3:** el Estado del `README` lo recoge, con lo pendiente de Miguel (sinopsis de «El
  viaje», `seo` provisional de los relatos, texto de privacidad, fragmentos y etiquetas de
  Attribution de la posición `story`). Commit `PR-10: Cierre: verificación completa y Estado del README`.
