# 005 · Páginas legales

Implementa el PR-05 de `docs/plan.md`.

## Criterios

| Dado | Cuando | Entonces |
| --- | --- | --- |
| Un visitante | abre `/aviso-legal/` o `/privacidad/` | 200 y un `h1` |
| El pie | se inspecciona en cualquier página | enlaza a las dos |
| El aviso legal | se lee | identifica al titular con los datos de la colección `series` |
| La privacidad | se lee | dice qué se mide, con qué herramienta, durante cuánto tiempo y que no hay cookies de terceros |
| Los datos del titular | faltan | la compilación falla |

## Pendiente de la fase 0

Datos del titular. Entran como marcadores «Pendiente: …» en `series.owner` (nombre o razón social, NIF, domicilio y correo), sin inventar ningún dato, hasta que la fase 0 dé los reales.

El texto de privacidad es provisional: dice que hoy no se mide nada, sin herramienta de analítica, sin datos de navegación conservados y sin cookies. Se cierra en el PR-07, cuando esté decidida la analítica (ADR-009).

## Pruebas

- e2e: `tests/e2e/legal.spec.ts`.
