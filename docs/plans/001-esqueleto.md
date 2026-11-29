# Plan 001 · Esqueleto

1. Proyecto Astro 7 con TypeScript estricto y pnpm; scripts `dev`, `build`, `preview`, `lint`, `typecheck`, `test` y `test:e2e`. Consultar antes la documentación de la versión instalada.
2. Herramientas: ESLint, Prettier, Vitest y Playwright apuntando al sitio compilado con `preview`.
3. Pruebas e2e de `esqueleto.spec.ts` y unidad de URL absolutas; verificadas en rojo contra el proyecto vacío.
4. `site` en la configuración y utilidad de URL absolutas.
5. `styles/global.css` con las variables de `:root` del mockup; tipografías autoalojadas en `src/assets/`.
6. `Cabecera`, `Pie` y layout `Base` con `title`, descripción y `canonical`.
7. Portada provisional y página 404.
8. CI en `.github/workflows/ci.yml` para `develop` y los PRs.
