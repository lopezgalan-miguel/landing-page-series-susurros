# Instrucciones para agentes

Antes de tocar código, lee `docs/architecture/` y la especificación del PR en `docs/specs/`.

- `docs/architecture/` es la verdad de toda la web; `docs/specs/NNN-*.md`, la de cada PR.
- Si el código y la documentación no coinciden, es un error: se corrige primero el documento, en el
  mismo PR, y después el código. Si cambia algo de arquitectura, actualiza `docs/architecture/`.
- Un plan ya mergeado en `docs/plans/` no se reescribe.
- Se trabaja en `feature/NNN-nombre`. Todo entra en `develop` por PR. `main` es producción: solo
  recibe merges de `develop` y cada uno despliega.
- Pruebas primero, e2e y unitarias. Tienen que fallar antes de escribir el código.
- Pruebas mínimas (ADR-018): solo comportamiento visible y reglas críticas, pocas por tarea. Nada
  de comparar CSS con el mockup ni de probar cada caso de un esquema.
- Astro 7: consulta la documentación de la versión instalada antes de usar una API. No te fíes de
  la memoria.
- Ningún texto ni ruta de imagen de la web fuera de `src/content/`. El dominio solo aparece en
  `site` de `astro.config`.
- Todo el contenido tiene que estar en el HTML que genera la compilación. JavaScript solo para
  mejoras: navegación, carrusel y analítica.
- El diseño de referencia es `mockups/index.html`. Está solo en local, fuera de git: si no lo
  tienes, pídelo.
- El repositorio es público: ningún secreto ni credencial en el código.
- Antes de dar algo por hecho: `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build`,
  `pnpm test:e2e`.
