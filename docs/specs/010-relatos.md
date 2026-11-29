# 010 · Páginas de relato

Implementa el PR-10 de `docs/plan.md`. Es de la v1.

## Criterios

| Dado | Cuando | Entonces |
| --- | --- | --- |
| Un visitante | abre `/relatos/la-foto/` | 200, un `h1` con el título, imagen, sinopsis, fragmento de apertura, vídeo y enlace a su libro con botón a Amazon |
| Las 17 páginas | se generan | salen de una sola plantilla |
| Un relato | no tiene fragmento | su página no se genera y su tarjeta no enlaza a ella |
| Un relato | no tiene Short | la página se genera sin vídeo |
| El vídeo | no se ha pulsado | no se carga nada de YouTube; solo una imagen con botón |
| Una tarjeta de relato en la página de libro | se pulsa | lleva a la página del relato; el ancla `#la-foto` sigue funcionando |
| Una página de relato | se inspecciona | JSON-LD con `ShortStory` enlazado a su libro y, si hay vídeo, `VideoObject` |
| El sitemap | se pide | incluye las páginas de relato generadas |
| Una página de relato | se analiza | cumple los criterios de la especificación 006 y los presupuestos de la 008 |

## Requisito

Fragmento de apertura de cada relato e identificador de su Short.

## Pruebas

- e2e: `tests/e2e/relato.spec.ts`, a 390 y 1440 px, con y sin JavaScript.
- Unidad: generador de JSON-LD de relato.
