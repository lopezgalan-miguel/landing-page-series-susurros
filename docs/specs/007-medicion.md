# 007 · Medición

Implementa el PR-07 de `docs/plan.md`.

## Criterios

| Dado | Cuando | Entonces |
| --- | --- | --- |
| Un visitante | abre cualquier página | se registra una visita y no se escribe ninguna cookie |
| Un visitante | pulsa «Ver en Amazon» | se envía `amazon_click` con libro, formato y posición del botón |
| Un visitante | pulsa «Leer un fragmento» | se envía `excerpt_click` con el libro |
| Un botón de Amazon | se inspecciona | su URL lleva la etiqueta de Attribution de su libro y su posición |
| Dos botones del mismo libro en posiciones distintas | se comparan | llevan etiquetas distintas |
| Una etiqueta | falta en la colección | el botón enlaza a la ficha sin etiqueta y la compilación avisa |
| El script de analítica | no carga o está bloqueado | la página funciona igual y los botones siguen llevando a Amazon |
| La analítica | se mide | el JavaScript propio sigue por debajo de 10 KB comprimidos |
| La página de privacidad | se lee | describe la herramienta, los datos y el plazo reales |
| Un entorno que no es producción | se abre | no envía visitas ni eventos |

## Pendiente de la fase 0

ADR-009: si no hay decisión, Umami autoalojado. Etiquetas de Attribution creadas en la consola de Amazon Ads: una por libro y posición (tarjeta de la portada, cierre del libro).

## Pruebas

- Unidad: enlace a Amazon con y sin etiqueta.
- e2e: `tests/e2e/analytics.spec.ts`, interceptando las peticiones de analítica.
