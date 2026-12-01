# Landing page · serie Susurros de terror

Landing para vender la serie de Mic Llorente: *Susurros de terror* (libro 1, diez relatos) y *Lamentos de terror* (libro 2, siete relatos).

## Estado

El esqueleto existe: Astro 7 con Tailwind, layout base, cabecera, pie y página 404. El modelo de contenido también existe: colecciones `books`, `stories` y `series` con sus imágenes, validaciones y los relatos de un libro ordenados (`getStoriesByBook`). Ya están las páginas de los dos libros (`/susurros-de-terror/` y `/lamentos-de-terror/`): selector de libro, premisa, relatos (en móvil, carrusel solo con CSS y flechas como mejora con JavaScript), ficha, preguntas si las hay y cierre con el enlace a Amazon, el fragmento y el otro libro. Ya están también la portada real de la serie (hero, los dos libros, autor en dos líneas y preguntas si las hay), la página del autor (`/mic-llorente/`) y la navegación de cuatro entradas con la página actual marcada. Ya existen también el aviso legal (`/aviso-legal/`) y la privacidad (`/privacidad/`), enlazados desde el pie. Pendiente de la fase 0: los cuatro datos del titular (nombre o razón social, NIF, domicilio y correo) son marcadores «Pendiente: …» y hay que sustituirlos antes de publicar; la privacidad es provisional hasta decidir la analítica (PR-07) y los textos legales están por revisar por el titular; la frase fija de la serie y la del autor son provisionales (del mockup), faltan la biografía y el nombre de la serie, y el diseño del autor no está en el mockup. El desarrollo sigue el plan de [`docs/plan.md`](docs/plan.md), un PR por especificación.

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
```

La CI (`.github/workflows/ci.yml`) ejecuta lint, tipos, unidad, build y e2e en cada PR y en cada push a `develop`.

| Dónde | Qué hay |
| --- | --- |
| [`docs/architecture/`](docs/architecture/) | Cómo es la web: piezas, decisiones, contenido, SEO y componentes |
| [`docs/plan.md`](docs/plan.md) | Fases, PRs y forma de trabajo |
| [`docs/specs/`](docs/specs/) | Especificación de cada PR, con sus criterios |
| [`docs/plans/`](docs/plans/) | Plan de tareas de cada PR |
| [`CLAUDE.md`](CLAUDE.md) | Reglas para los agentes |

Los mockups de diseño se guardan en `mockups/`, en local y fuera del control de versiones.
