# 005 · Páginas legales

Implementa el PR-05 de `docs/plan.md`.

## Criterios

| Dado | Cuando | Entonces |
| --- | --- | --- |
| Un visitante | abre `/aviso-legal/` o `/privacidad/` | 200 y un `h1` |
| El pie | se inspecciona en cualquier página | enlaza a las dos |
| El aviso legal | se lee | identifica al titular con los datos de la colección `serie` |
| La privacidad | se lee | dice qué se mide, con qué herramienta, durante cuánto tiempo y que no hay cookies de terceros |
| Los datos del titular | faltan | la compilación falla |

## Pendiente de la fase 0

Datos del titular. El texto de privacidad se cierra en el PR-07, cuando esté decidida la analítica.

## Pruebas

- e2e: `tests/e2e/legales.spec.ts`.
