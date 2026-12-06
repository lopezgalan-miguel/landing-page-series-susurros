# Landing page · serie Susurros de terror

Landing para vender la serie de Mic Llorente: *Susurros de terror* (libro 1, diez relatos) y *Lamentos de terror* (libro 2, siete relatos).

## Estado

El esqueleto existe: Astro 7 con Tailwind, layout base, cabecera, pie y página 404. El modelo de contenido también existe: colecciones `books`, `stories` y `series` con sus imágenes, validaciones y los relatos de un libro ordenados (`getStoriesByBook`). Ya están las páginas de los dos libros (`/susurros-de-terror/` y `/lamentos-de-terror/`): selector de libro, premisa, relatos (en móvil, carrusel solo con CSS y flechas como mejora con JavaScript), ficha, preguntas si las hay y cierre con el enlace a Amazon, el fragmento y el otro libro. Ya están también la portada real de la serie (hero, los dos libros, autor en dos líneas y preguntas si las hay; toda la tarjeta de cada libro lleva a su página, salvo Amazon y el fragmento), la página del autor (`/mic-llorente/`) y la navegación de cuatro entradas con la página actual marcada. Ya existen también el aviso legal (`/aviso-legal/`) y la privacidad (`/privacidad/`), enlazados desde el pie. Pendiente de la fase 0: los cuatro datos del titular (nombre o razón social, NIF, domicilio y correo) son marcadores «Pendiente: …» y hay que sustituirlos antes de publicar; los textos legales están por revisar por el titular; la frase fija de la serie y la del autor son provisionales (del mockup), faltan la biografía y el nombre de la serie, y el diseño del autor no está en el mockup. Cada página lleva ya su título, descripción, `canonical`, Open Graph y tarjeta de X, y un bloque JSON-LD (`WebSite` en todas y `BreadcrumbList` en todas salvo la portada y la 404, que solo lleva `WebSite`). Ninguna página muestra fecha de última actualización (ADR-019). Al hacer scroll, los bloques de la portada, los libros y el autor aparecen con un fundido, solo con CSS (sin animación con movimiento reducido ni en navegadores sin líneas de tiempo de vista, como Firefox). La compilación genera `sitemap.xml` (sin la 404, que lleva `noindex`) y `robots.txt` con el enlace al sitemap y los bots de IA y de búsqueda de `docs/architecture/web.md`. Pendiente de la fase 0 de este PR: el nombre de la serie, el ISBN, las páginas, la fecha de publicación y el enlace de Goodreads no existen y por eso no salen en el JSON-LD; los títulos, descripciones e imágenes de Open Graph son provisionales y los revisa Miguel; el ADR-008 sigue sin decidir y, mientras tanto, los bots de entrenamiento están permitidos; `site` de `astro.config.mjs` (único lugar del dominio) es provisional hasta el PR-09. La web mide sin cookies con Umami autoalojado, desde un script propio que solo envía datos cuando la página se sirve desde el host de `site` (en desarrollo, en `pnpm preview` y en otros hosts no sale ninguna petición): la visita, `amazon_click` (libro, formato y posición) y `excerpt_click` (libro). El enlace de Amazon añade la etiqueta de Attribution del libro según la posición (`card` o `closing`) y `pnpm build` avisa de las que faltan; la privacidad ya describe la herramienta, los datos y el plazo. Pendiente de la fase 0 de este PR: la instancia de Umami y sus dos variables (`PUBLIC_ANALYTICS_ENDPOINT` y `PUBLIC_ANALYTICS_WEBSITE_ID`, hoy provisionales), las cuatro etiquetas de Attribution (`card` y `closing` de cada libro), la decisión del ADR-009 (aplicado su defecto) y la revisión del texto de privacidad y de su plazo. Existen las 17 páginas de relato (`/relatos/<id>/`) con su vídeo (fachada con la imagen del relato y enlace al Short; con JavaScript, al pulsar, el reproductor de youtube-nocookie), su JSON-LD (`ShortStory` y `VideoObject`) y su entrada en el sitemap, y las tarjetas de relato enlazan a ellas. Pendiente de Miguel en el PR-10: la sinopsis de «El viaje» no coincide con su Short (`piB0B9pj_IY`, titulado en YouTube «La recepcionista cambió de rostro por un segundo | Lamentos de terror») y hay que revisarla; los `seo` de los relatos y el párrafo de privacidad sobre el reproductor de YouTube son provisionales; faltan los fragmentos de apertura, las etiquetas de Attribution de la posición `story` y la fecha de subida de los vídeos (el `VideoObject` sale sin `uploadDate`); y la línea de `CLAUDE.md` sobre JavaScript no nombra el vídeo. Rendimiento y accesibilidad: Lighthouse CI vigila en móvil los presupuestos de la portada, `/susurros-de-terror/`, `/mic-llorente/` y `/relatos/la-foto/` (LCP, CLS, rendimiento, SEO, accesibilidad, peso de la portada y JavaScript propio) y la CI falla si se rompe alguno; axe revisa todas las páginas con `Base`, también la 404, a 390 y 1440 px; el teclado (carrusel con flechas y contador anunciado, enlace de salto, foco visible) y el movimiento reducido tienen pruebas e2e. Pendiente: la medida real se repite tras desplegar (PR-09), porque `site` y el alojamiento son provisionales, y el INP se revisa con datos de campo (un laboratorio no lo mide). El desarrollo sigue el plan de [`docs/plan.md`](docs/plan.md), un PR por especificación.

```sh
pnpm install          # dependencias
pnpm dev              # servidor de desarrollo
pnpm build            # genera dist/
pnpm preview          # sirve dist/
pnpm lint             # ESLint y Prettier
pnpm format           # formatea con Prettier
pnpm typecheck        # astro check
pnpm test             # pruebas unitarias (Vitest)
pnpm test:e2e         # pruebas e2e (Playwright; antes, pnpm exec playwright install chromium)
pnpm lighthouse       # presupuestos de rendimiento con Lighthouse CI (antes, pnpm build)
```

La CI (`.github/workflows/ci.yml`) ejecuta lint, tipos, unidad, build, e2e y Lighthouse en cada PR y en cada push a `develop`.

| Dónde | Qué hay |
| --- | --- |
| [`docs/architecture/`](docs/architecture/) | Cómo es la web: piezas, decisiones, contenido, SEO y componentes |
| [`docs/plan.md`](docs/plan.md) | Fases, PRs y forma de trabajo |
| [`docs/specs/`](docs/specs/) | Especificación de cada PR, con sus criterios |
| [`docs/plans/`](docs/plans/) | Plan de tareas de cada PR |
| [`CLAUDE.md`](CLAUDE.md) | Reglas para los agentes |

Los mockups de diseño se guardan en `mockups/`, en local y fuera del control de versiones.
