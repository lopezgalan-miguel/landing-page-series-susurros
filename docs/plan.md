# Landing de la serie Susurros de terror — Plan de implementación

29 de noviembre de 2026

El plan son 11 PRs, una fase de preparación fuera del código y una fase final de menciones. La v0 son 9 PRs y deja la web publicada; la v1 añade las páginas de relato y las reseñas. Los tamaños (S, M, L) son esfuerzo relativo, no horas.

## Cómo se trabaja cada PR

Un PR implementa una especificación y nada más. Se trabaja en `feature/NNN-nombre` y todo entra en `develop` por PR.

1. **Especificación** en `docs/specs/NNN-nombre.md`: criterios Dado / Cuando / Entonces y lista de pruebas. Están escritas las once; la revisas tú antes de empezar cada PR y se ajusta si algo ha cambiado.
2. **Plan de tareas** en `docs/plans/NNN-nombre.md`: tareas pequeñas, cada una con su prueba. Se escribe al empezar el PR.
3. **Pruebas primero** (fallan), código mínimo, refactor.
4. **Revisión por un subagente** que no ha escrito el código: contra la especificación, la accesibilidad y el mockup.
5. **PR a `develop`** con la especificación enlazada, y `docs/architecture/` y `CLAUDE.md` actualizados si cambia la arquitectura. Merge cuando la CI está en verde.

**Fuente de verdad** (ADR-012):

- `docs/architecture/` es la verdad de toda la web y `docs/specs/` la de cada PR. Si el código no coincide, se corrige primero el documento, en el mismo PR.
- Los planes de cada PR y este plan se guardan para consultar. Un plan ya mergeado no se reescribe.
- `main` es producción: solo recibe merges de `develop` y cada uno despliega.

**Definición de hecho** (vale para todos los PRs):

- [ ] Los criterios de la especificación tienen prueba y pasan
- [ ] Lint, tipos, unidad, build y e2e en verde
- [ ] axe sin violaciones serias en las páginas tocadas
- [ ] Probado a 390 px y a 1440 px contra el mockup
- [ ] La página se lee completa con JavaScript desactivado
- [ ] Ningún texto de la web fuera de `src/content/`; ningún secreto en el repositorio
- [ ] Revisado por ti

## Fase 0: preparación

No es código. El desarrollo puede empezar en paralelo, pero cada tarea bloquea el PR que se indica.

- [ ] Confirmar el plan de Hostinger y dar de alta el dominio gratuito (PR-09)
- [ ] Reunir los datos de ficha de los dos libros: ISBN, ASIN por formato, páginas y fechas (PR-02)
- [ ] Escribir la frase fija de la serie y la del autor (PR-02)
- [ ] Revisar las 17 sinopsis del mockup (PR-02)
- [ ] Datos del titular para el aviso legal (PR-05)
- [ ] Decidir los bots de entrenamiento, ADR-008 (PR-06)
- [ ] Decidir la analítica, ADR-009, y confirmar Amazon Attribution en la consola de Amazon Ads (PR-07)
- [ ] Hacer la línea base: entre 15 y 20 preguntas a ChatGPT, Claude, Perplexity, Gemini y Copilot, anotando si aparece la serie, cómo la describen y qué fuentes citan
- [ ] Fijar el criterio de éxito: la cifra que justifica renovar el dominio
- [ ] En GitHub: proteger `develop` y `main` (PR obligatorio y CI en verde)

## v0 · Web publicada

La v0 se abre al público cuando la comprobación tras desplegar está en verde.

### Hito 1 · Cimientos

| PR | Qué | Tamaño |
| --- | --- | --- |
| PR-01 | Esqueleto: Astro 7 estático con TypeScript estricto y pnpm; estructura de carpetas; layout `Base` con cabecera y pie; estilos y tipografías del mockup; página 404; `site` como único sitio del dominio; CI con lint, tipos, unidad, build y e2e | M |
| PR-02 | Modelo de contenido: colecciones `libros`, `relatos` y `serie` con sus esquemas y validaciones; textos e imágenes del mockup trasladados tal cual | M |

### Hito 2 · Páginas

| PR | Qué | Tamaño |
| --- | --- | --- |
| PR-03 | Página de libro: `BloqueMedia` (premisa, relato y cierre), carrusel en móvil, `FichaLibro`, `Preguntas`, `BotonAmazon` y `SelectorLibro`; una plantilla para los dos libros | L |
| PR-04 | Portada de la serie y página del autor: `BloqueMedia` (portada y libro), navegación y frases fijas | M |
| PR-05 | Páginas legales: aviso legal y privacidad, enlazadas desde el pie | S |

### Hito 3 · SEO, medición y calidad

| PR | Qué | Tamaño |
| --- | --- | --- |
| PR-06 | SEO técnico y visibilidad en IA: `Seo` completo, sitemap, `robots.txt` con los bots, JSON-LD, imágenes de Open Graph y pruebas sobre `dist/` | M |
| PR-07 | Medición: analítica sin cookies, eventos de los botones y etiquetas de Amazon Attribution | S |
| PR-08 | Rendimiento y accesibilidad: presupuestos en Lighthouse CI y axe en todas las páginas | S |

### Hito 4 · Publicación

| PR | Qué | Tamaño |
| --- | --- | --- |
| PR-09 | Despliegue: workflow que compila y publica en Hostinger al llegar a `main`, configuración del servidor y comprobación tras desplegar | M |

Después del PR-09: alta en Google Search Console y Bing Webmaster Tools y envío del sitemap.

## v1 · Relatos y reseñas

| PR | Qué | Tamaño |
| --- | --- | --- |
| PR-10 | Páginas de relato: las 17, con sinopsis, fragmento de apertura, vídeo del Short y enlace al libro; JSON-LD y sitemap | M |
| PR-11 | Reseñas de lectores en las páginas de libro: solo reales, con nombre y procedencia | S |

Requisito del PR-10: el identificador del Short de 15 relatos (tabla en `docs/specs/010-relatos.md`); «La mujer» y «La hermana» no tienen y su página sale sin vídeo. El fragmento de apertura es opcional y no condiciona la página. La sinopsis de «El viaje» no coincide con su Short y la revisa Miguel.

## Fase final: menciones y revisión

No es código y pesa más que cualquier ajuste técnico para aparecer en las respuestas de IA.

- [ ] Goodreads y Amazon Author Central completos y con los mismos datos que la web
- [ ] La descripción de cada Short enlaza a su relato o a su libro
- [ ] Reseñas en blogs y canales de lectura de terror en español, pedidas con ejemplar de cortesía
- [ ] Auditoría de preguntas repetida cada mes
- [ ] Revisión a los 6 y a los 12 meses contra el criterio de éxito
