# 012 · Pruebas mínimas

Sustituye la batería de pruebas de los PR-01 a PR-03 por una suite mínima (ADR-018). No cambia la web.

## Criterios

| Dado | Cuando | Entonces |
| --- | --- | --- |
| La suite | se ejecuta | cubre lo de web.md, «Pruebas», y nada más |
| `pnpm test` | se ejecuta | termina en segundos y ninguna prueba compila el proyecto |
| `pnpm test:e2e` | se ejecuta | corre a 390 y 1440 px, y sin JavaScript solo las pruebas `@no-js` |
| Playwright | arranca el servidor | lo hace en primer plano y no deja ningún `astro preview` encendido |
| Un selector sin `aria-current`, un relato que falta o una imagen que no existe | llegan a la rama | alguna prueba falla |
| La CI | recibe un PR | termina en pocos minutos |

## Pruebas

- Unidad: `tests/unit/content.test.ts`, `lib.test.ts` y `rules.test.ts`.
- e2e: `tests/e2e/site.spec.ts` y `book.spec.ts`, con `support.ts`.
